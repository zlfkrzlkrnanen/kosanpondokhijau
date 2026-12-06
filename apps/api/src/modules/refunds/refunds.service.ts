import {
  InvoiceStatus,
  PayoutStatus,
  PaymentStatus,
  RefundStatus,
  prisma,
  type Prisma,
  type Tx,
} from "@pondok-hijau/database";
import { isAdmin } from "../../lib/access.ts";
import { badRequest, forbidden, notFound, unprocessable } from "../../lib/errors.ts";
import { money } from "../../lib/money.ts";
import { notify } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import type { AuthUser } from "../../types/express.ts";
import type { RefundsListQuery } from "./refunds.schemas.ts";

const refundInclude = {
  payment: { select: { id: true, orderId: true, gateway: true, method: true, amount: true } },
  booking: { select: { id: true, code: true, customerId: true, status: true, kost: { select: { name: true } } } },
} satisfies Prisma.RefundInclude;

// ---------------------------------------------------------------------------
// Dipanggil dari modul lain (dalam transaksi)
// ---------------------------------------------------------------------------

/**
 * Buat permintaan refund penuh untuk setiap pembayaran sukses pada booking
 * (mis. booking dibatalkan/ditolak setelah dibayar). Tidak membuat duplikat.
 */
export async function requestRefundsForBooking(tx: Tx, bookingId: string, reason: string): Promise<number> {
  const payments = await tx.payment.findMany({
    where: { status: PaymentStatus.SUCCESS, invoice: { bookingId, status: InvoiceStatus.PAID } },
    include: { refunds: { where: { status: { not: RefundStatus.REJECTED } } } },
  });

  const refundable = payments.filter((payment) => payment.refunds.length === 0);
  for (const payment of refundable) {
    await tx.refund.create({ data: { paymentId: payment.id, bookingId, amount: payment.amount, reason } });
  }
  return refundable.length;
}

// ---------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------

export async function listRefunds(user: AuthUser, query: RefundsListQuery) {
  const pagination = toPagination(query);
  const where: Prisma.RefundWhereInput = {
    status: query.status,
    bookingId: query.bookingId,
    ...(isAdmin(user) ? {} : { booking: { customerId: user.id } }),
  };
  const [items, total] = await prisma.$transaction([
    prisma.refund.findMany({
      where,
      include: refundInclude,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.refund.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function getRefund(user: AuthUser, id: string) {
  const refund = await prisma.refund.findUnique({ where: { id }, include: refundInclude });
  if (!refund) throw notFound("Refund tidak ditemukan");
  if (!isAdmin(user) && refund.booking.customerId !== user.id) throw forbidden();
  return refund;
}

// ---------------------------------------------------------------------------
// Alur status (admin): REQUESTED -> APPROVED -> PROCESSING -> COMPLETED, atau REJECTED
// ---------------------------------------------------------------------------

async function loadRefund(id: string, allowed: RefundStatus[]) {
  const refund = await prisma.refund.findUnique({ where: { id }, include: { payment: true, booking: true } });
  if (!refund) throw notFound("Refund tidak ditemukan");
  if (!allowed.includes(refund.status)) {
    throw badRequest(`Refund berstatus ${refund.status} tidak dapat diproses untuk aksi ini`);
  }
  return refund;
}

export async function approveRefund(admin: AuthUser, id: string, amount?: number) {
  const refund = await loadRefund(id, [RefundStatus.REQUESTED]);
  const approved = amount === undefined ? refund.amount : money(amount);
  if (approved.greaterThan(refund.payment.amount)) {
    throw unprocessable("Nominal refund melebihi nominal pembayaran");
  }
  return prisma.refund.update({
    where: { id },
    data: { status: RefundStatus.APPROVED, amount: approved, processedById: admin.id },
  });
}

export async function rejectRefund(admin: AuthUser, id: string, reason: string) {
  const refund = await loadRefund(id, [RefundStatus.REQUESTED]);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.refund.update({
      where: { id },
      data: { status: RefundStatus.REJECTED, rejectReason: reason, processedById: admin.id, processedAt: new Date() },
    });
    await notify(
      {
        userId: refund.booking.customerId,
        type: "PAYMENT",
        title: "Refund ditolak",
        message: `Permintaan refund booking ${refund.booking.code} ditolak: ${reason}`,
        data: { refundId: id, bookingId: refund.bookingId },
      },
      tx,
    );
    return updated;
  });
}

export async function startRefundProcessing(admin: AuthUser, id: string) {
  await loadRefund(id, [RefundStatus.APPROVED]);
  return prisma.refund.update({
    where: { id },
    data: { status: RefundStatus.PROCESSING, processedById: admin.id },
  });
}

/**
 * Tandai refund selesai (dana sudah dikembalikan ke customer).
 * Refund penuh mengubah payment & invoice menjadi REFUNDED dan melepas invoice dari payout yang belum dibayar.
 */
export async function completeRefund(admin: AuthUser, id: string, gatewayRefundId?: string) {
  const refund = await loadRefund(id, [RefundStatus.APPROVED, RefundStatus.PROCESSING]);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.refund.update({
      where: { id },
      data: {
        status: RefundStatus.COMPLETED,
        gatewayRefundId,
        processedById: admin.id,
        processedAt: new Date(),
      },
    });

    if (refund.amount.greaterThanOrEqualTo(refund.payment.amount)) {
      await tx.payment.update({ where: { id: refund.paymentId }, data: { status: PaymentStatus.REFUNDED } });
      await tx.invoice.update({ where: { id: refund.payment.invoiceId }, data: { status: InvoiceStatus.REFUNDED } });
      // Invoice yang di-refund tidak boleh ikut dicairkan ke pemilik
      await tx.payoutItem.deleteMany({
        where: { invoiceId: refund.payment.invoiceId, payout: { status: PayoutStatus.PENDING } },
      });
    }

    await notify(
      {
        userId: refund.booking.customerId,
        type: "PAYMENT",
        title: "Refund selesai",
        message: `Refund Rp${refund.amount.toString()} untuk booking ${refund.booking.code} telah diproses.`,
        data: { refundId: id, bookingId: refund.bookingId },
      },
      tx,
    );
    return updated;
  });
}
