import {
  BookingStatus,
  InvoiceStatus,
  InvoiceType,
  PaymentGateway,
  PaymentMethod,
  PaymentStatus,
  prisma,
  type Payment,
  type Prisma,
  type Tx,
} from "@pondok-hijau/database";
import { getGatewayClient } from "../../integrations/payment-gateway.ts";
import {
  extractPaymentDetails,
  isValidSignature,
  mapTransactionStatus,
  type MidtransNotification,
} from "../../integrations/midtrans.ts";
import { isAdmin } from "../../lib/access.ts";
import { randomToken } from "../../lib/security.ts";
import { badRequest, conflict, forbidden, notFound, unprocessable } from "../../lib/errors.ts";
import { money } from "../../lib/money.ts";
import { notify, notifyAdmins } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import type { AuthUser } from "../../types/express.ts";
import type { CreatePaymentInput } from "../invoices/invoices.schemas.ts";
import type { PaymentsListQuery, VerifyPaymentInput } from "./payments.schemas.ts";

const OPEN_STATUSES: PaymentStatus[] = [PaymentStatus.PENDING, PaymentStatus.CHALLENGE];

// ---------------------------------------------------------------------------
// Penyelesaian pembayaran (dipakai webhook & verifikasi manual)
// ---------------------------------------------------------------------------

/**
 * Tandai pembayaran sukses: invoice → PAID, booking → PAID (perpanjangan langsung CONFIRMED).
 * Idempotent. Bila invoice sudah tidak UNPAID (kedaluwarsa/dibatalkan) dana tetap tercatat
 * dan otomatis diajukan refund agar admin menindaklanjuti.
 */
export async function settlePayment(
  tx: Tx,
  paymentId: string,
  extra: Prisma.PaymentUncheckedUpdateInput = {},
): Promise<void> {
  const payment = await tx.payment.findUniqueOrThrow({
    where: { id: paymentId },
    include: {
      invoice: {
        include: { booking: { include: { kost: { select: { name: true, ownerId: true } } } } },
      },
    },
  });
  if (payment.status === PaymentStatus.SUCCESS) return;

  const { invoice } = payment;
  const { booking } = invoice;
  const paidAt = new Date();

  // updateMany sebagai guard agar dua notifikasi bersamaan tidak melunasi invoice dua kali
  const claimed = await tx.invoice.updateMany({
    where: { id: invoice.id, status: InvoiceStatus.UNPAID },
    data: { status: InvoiceStatus.PAID, paidAt },
  });
  await tx.payment.update({
    where: { id: paymentId },
    data: { ...extra, status: PaymentStatus.SUCCESS, paidAt },
  });

  if (claimed.count === 0) {
    await tx.refund.create({
      data: {
        paymentId,
        bookingId: booking.id,
        amount: payment.amount,
        reason: "Pembayaran diterima setelah invoice tidak aktif",
      },
    });
    await notifyAdmins(
      {
        type: "PAYMENT",
        title: "Pembayaran terlambat diterima",
        message: `Invoice ${invoice.invoiceNumber} sudah ${invoice.status} namun dana masuk. Refund otomatis diajukan.`,
        data: { invoiceId: invoice.id, paymentId },
      },
      tx,
    );
    return;
  }

  await tx.payment.updateMany({
    where: { invoiceId: invoice.id, id: { not: paymentId }, status: { in: OPEN_STATUSES } },
    data: { status: PaymentStatus.CANCELLED },
  });

  if (booking.status === BookingStatus.PENDING_PAYMENT) {
    await tx.booking.update({
      where: { id: booking.id },
      data:
        invoice.type === InvoiceType.RENEWAL
          ? { status: BookingStatus.CONFIRMED, confirmedAt: paidAt }
          : { status: BookingStatus.PAID },
    });
  }

  const data = { bookingId: booking.id, invoiceId: invoice.id };
  await notify(
    {
      userId: booking.customerId,
      type: "PAYMENT",
      title: "Pembayaran berhasil",
      message: `Pembayaran invoice ${invoice.invoiceNumber} telah diterima.`,
      data,
    },
    tx,
  );
  await notify(
    {
      userId: booking.kost.ownerId,
      type: "BOOKING",
      title: invoice.type === InvoiceType.RENEWAL ? "Perpanjangan sewa dibayar" : "Pemesanan baru dibayar",
      message: `Booking ${booking.code} di ${booking.kost.name} telah dibayar${
        invoice.type === InvoiceType.RENEWAL ? "." : " dan menunggu konfirmasi Anda."
      }`,
      data,
    },
    tx,
  );
}

// ---------------------------------------------------------------------------
// Membuat pembayaran untuk invoice
// ---------------------------------------------------------------------------

export async function createPayment(customer: AuthUser, invoiceId: string, input: CreatePaymentInput) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      booking: { select: { customerId: true, code: true } },
      payments: { where: { status: { in: OPEN_STATUSES } } },
    },
  });
  if (!invoice || invoice.booking.customerId !== customer.id) throw notFound("Invoice tidak ditemukan");
  if (invoice.status !== InvoiceStatus.UNPAID) throw conflict(`Invoice sudah ${invoice.status}`);

  const now = new Date();
  if (invoice.dueDate <= now) throw unprocessable("Invoice sudah melewati batas waktu pembayaran");

  // Idempotent: pakai ulang percobaan pembayaran yang masih terbuka di gateway yang sama
  const reusable = invoice.payments.find((payment) => payment.gateway === input.gateway);
  if (reusable) return reusable;

  const gatewayClient = getGatewayClient(input.gateway);
  const orderId = `${invoice.invoiceNumber}-${randomToken(3).toUpperCase()}`;
  const transaction = gatewayClient
    ? await gatewayClient.createTransaction({
        orderId,
        amount: invoice.totalAmount.toNumber(),
        description: invoice.description ?? `Invoice ${invoice.invoiceNumber}`,
        customer: { name: customer.name, email: customer.email },
        expiresInMinutes: Math.max(1, Math.ceil((invoice.dueDate.getTime() - now.getTime()) / 60_000)),
      })
    : undefined;

  return prisma.$transaction(async (tx) => {
    // Percobaan lain di gateway berbeda dibatalkan; hanya satu yang aktif
    await tx.payment.updateMany({
      where: { invoiceId, status: { in: OPEN_STATUSES } },
      data: { status: PaymentStatus.CANCELLED },
    });
    return tx.payment.create({
      data: {
        invoiceId,
        orderId,
        gateway: input.gateway,
        method: input.gateway === PaymentGateway.MANUAL_TRANSFER ? PaymentMethod.BANK_TRANSFER : undefined,
        amount: invoice.totalAmount,
        snapToken: transaction?.snapToken,
        paymentUrl: transaction?.paymentUrl,
        rawResponse: transaction?.raw,
        expiresAt: invoice.dueDate,
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Transfer manual
// ---------------------------------------------------------------------------

async function getManualPayment(id: string) {
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { invoice: { include: { booking: { select: { customerId: true, code: true } } } } },
  });
  if (!payment || payment.gateway !== PaymentGateway.MANUAL_TRANSFER) {
    throw notFound("Pembayaran transfer manual tidak ditemukan");
  }
  return payment;
}

export async function submitProof(customer: AuthUser, id: string, proofUrl: string) {
  const payment = await getManualPayment(id);
  if (payment.invoice.booking.customerId !== customer.id) throw notFound("Pembayaran tidak ditemukan");
  if (payment.status !== PaymentStatus.PENDING || payment.invoice.status !== InvoiceStatus.UNPAID) {
    throw conflict("Pembayaran ini tidak dapat menerima bukti transfer");
  }

  const updated = await prisma.payment.update({ where: { id }, data: { proofUrl } });
  await notifyAdmins({
    type: "PAYMENT",
    title: "Bukti transfer menunggu verifikasi",
    message: `Booking ${payment.invoice.booking.code} mengunggah bukti transfer untuk invoice ${payment.invoice.invoiceNumber}.`,
    data: { paymentId: id, invoiceId: payment.invoiceId },
  });
  return updated;
}

export async function verifyManualPayment(admin: AuthUser, id: string, input: VerifyPaymentInput) {
  const payment = await getManualPayment(id);
  if (payment.status !== PaymentStatus.PENDING || !payment.proofUrl) {
    throw badRequest("Pembayaran belum memiliki bukti transfer atau sudah diproses");
  }

  return prisma.$transaction(async (tx) => {
    if (input.approve) {
      await settlePayment(tx, id, { verifiedAt: new Date(), gatewayStatus: `verified:${admin.id}` });
    } else {
      await tx.payment.update({
        where: { id },
        data: { status: PaymentStatus.FAILED, gatewayStatus: `rejected: ${input.reason}` },
      });
      await notify(
        {
          userId: payment.invoice.booking.customerId,
          type: "PAYMENT",
          title: "Bukti transfer ditolak",
          message: `Bukti transfer invoice ${payment.invoice.invoiceNumber} ditolak: ${input.reason}. Silakan kirim ulang.`,
          data: { paymentId: id, invoiceId: payment.invoiceId },
        },
        tx,
      );
    }
    return tx.payment.findUniqueOrThrow({ where: { id } });
  });
}

// ---------------------------------------------------------------------------
// Webhook Midtrans
// ---------------------------------------------------------------------------

async function applyGatewayStatus(tx: Tx, payment: Payment, payload: MidtransNotification): Promise<void> {
  const status = mapTransactionStatus(payload);
  const details = extractPaymentDetails(payload);
  const common = {
    gatewayStatus: payload.transaction_status,
    fraudStatus: payload.fraud_status,
    gatewayTransactionId: payload.transaction_id,
    method: details.method,
    channel: details.channel,
    vaNumber: details.vaNumber,
    rawResponse: payload as Prisma.InputJsonObject,
  };

  if (status === PaymentStatus.SUCCESS) {
    await settlePayment(tx, payment.id, common);
    return;
  }

  // Notifikasi yang datang terlambat tidak boleh menurunkan pembayaran yang sudah final
  if (payment.status === PaymentStatus.SUCCESS || payment.status === PaymentStatus.REFUNDED) {
    if (status === PaymentStatus.REFUNDED && payment.status === PaymentStatus.SUCCESS) {
      await tx.payment.update({ where: { id: payment.id }, data: { ...common, status } });
      await tx.invoice.update({ where: { id: payment.invoiceId }, data: { status: InvoiceStatus.REFUNDED } });
      await notifyAdmins(
        {
          type: "PAYMENT",
          title: "Refund dari gateway",
          message: `Pembayaran ${payment.orderId} ditandai ${payload.transaction_status} oleh gateway.`,
          data: { paymentId: payment.id },
        },
        tx,
      );
    }
    return;
  }
  await tx.payment.update({ where: { id: payment.id }, data: { ...common, status } });
}

/**
 * Proses notifikasi Midtrans. Selalu dicatat ke `PaymentWebhookLog`.
 * Signature tidak valid → 403; order tidak dikenal → dicatat saja (balas 200 agar tidak di-retry).
 */
export async function handleMidtransNotification(payload: MidtransNotification): Promise<void> {
  const signatureValid = isValidSignature(payload);
  const log = await prisma.paymentWebhookLog.create({
    data: {
      gateway: PaymentGateway.MIDTRANS,
      eventType: payload.transaction_status,
      orderId: payload.order_id,
      payload: payload as Prisma.InputJsonObject,
      signatureValid,
    },
  });
  const fail = (errorMessage: string) =>
    prisma.paymentWebhookLog.update({ where: { id: log.id }, data: { errorMessage } });

  if (!signatureValid) {
    await fail("Signature tidak valid");
    throw forbidden("Signature tidak valid");
  }

  const payment = await prisma.payment.findUnique({ where: { orderId: payload.order_id } });
  if (!payment) {
    await fail("Payment dengan order_id tersebut tidak ditemukan");
    return;
  }
  if (!money(payload.gross_amount).equals(payment.amount)) {
    await fail("Nominal notifikasi tidak sama dengan nominal pembayaran");
    throw badRequest("Nominal tidak sesuai");
  }

  try {
    await prisma.$transaction((tx) => applyGatewayStatus(tx, payment, payload));
    await prisma.paymentWebhookLog.update({
      where: { id: log.id },
      data: { processed: true, paymentId: payment.id },
    });
  } catch (err) {
    await fail(err instanceof Error ? err.message : "Gagal memproses notifikasi");
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------

export async function listPayments(query: PaymentsListQuery) {
  const pagination = toPagination(query);
  const where: Prisma.PaymentWhereInput = {
    status: query.status,
    gateway: query.gateway,
    ...(query.awaitingVerification
      ? { gateway: PaymentGateway.MANUAL_TRANSFER, status: PaymentStatus.PENDING, proofUrl: { not: null } }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.payment.findMany({
      where,
      omit: { rawResponse: true },
      include: { invoice: { select: { invoiceNumber: true, bookingId: true } } },
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.payment.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function getPayment(user: AuthUser, id: string) {
  const payment = await prisma.payment.findUnique({
    where: { id },
    omit: { rawResponse: true },
    include: { invoice: { include: { booking: { select: { customerId: true, code: true } } } } },
  });
  if (!payment) throw notFound("Pembayaran tidak ditemukan");
  if (!isAdmin(user) && payment.invoice.booking.customerId !== user.id) throw forbidden();
  return payment;
}
