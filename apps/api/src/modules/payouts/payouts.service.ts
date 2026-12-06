import { BookingStatus, InvoiceStatus, PayoutStatus, Role, prisma, type Prisma } from "@pondok-hijau/database";
import { isAdmin } from "../../lib/access.ts";
import { payoutCode } from "../../lib/codes.ts";
import { badRequest, forbidden, notFound, unprocessable } from "../../lib/errors.ts";
import { percentOf, ZERO } from "../../lib/money.ts";
import { notify } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import { getPlatformSettings } from "../../lib/settings.ts";
import type { AuthUser } from "../../types/express.ts";
import type {
  GeneratePayoutInput,
  MarkPaidInput,
  PayoutsListQuery,
} from "./payouts.schemas.ts";

/**
 * Dana baru boleh dicairkan setelah pemilik menjalankan layanannya:
 * booking sudah ACTIVE atau COMPLETED (bukan sekadar dibayar).
 */
const PAYOUT_ELIGIBLE_BOOKING: BookingStatus[] = [BookingStatus.ACTIVE, BookingStatus.COMPLETED];

export async function generatePayout(admin: AuthUser, input: GeneratePayoutInput) {
  const owner = await prisma.user.findFirst({
    where: { id: input.ownerId, role: Role.OWNER },
    include: { ownerProfile: true },
  });
  if (!owner) throw notFound("Pemilik tidak ditemukan");

  const profile = owner.ownerProfile;
  if (!profile?.bankName || !profile.accountNumber || !profile.accountHolder) {
    throw unprocessable("Pemilik belum melengkapi data rekening bank");
  }

  const invoices = await prisma.invoice.findMany({
    where: {
      status: InvoiceStatus.PAID,
      paidAt: { gte: input.periodStart, lt: input.periodEnd },
      payoutItem: null,
      booking: { status: { in: PAYOUT_ELIGIBLE_BOOKING }, kost: { ownerId: input.ownerId } },
    },
    select: { id: true, amount: true },
  });
  if (invoices.length === 0) throw unprocessable("Tidak ada invoice yang dapat dicairkan pada periode ini");

  const { platformFeePercent } = await getPlatformSettings();

  // Hak pemilik = sewa + deposit (`amount`). Biaya admin & diskon promo ditanggung platform.
  const items = invoices.map((invoice) => {
    const platformFee = percentOf(invoice.amount, platformFeePercent);
    return {
      invoiceId: invoice.id,
      amount: invoice.amount,
      platformFee,
      netAmount: invoice.amount.minus(platformFee),
    };
  });
  const sum = (pick: (item: (typeof items)[number]) => Prisma.Decimal) =>
    items.reduce((total, item) => total.plus(pick(item)), ZERO);

  // `PayoutItem.invoiceId` unik: jika dua payout dibuat bersamaan, salah satu gagal (409)
  return prisma.payout.create({
    data: {
      code: payoutCode(),
      ownerId: input.ownerId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      grossAmount: sum((item) => item.amount),
      platformFee: sum((item) => item.platformFee),
      netAmount: sum((item) => item.netAmount),
      bankName: profile.bankName,
      accountNumber: profile.accountNumber,
      accountHolder: profile.accountHolder,
      processedById: admin.id,
      items: { create: items },
    },
    include: { items: true },
  });
}

export async function listPayouts(user: AuthUser, query: PayoutsListQuery) {
  const pagination = toPagination(query);
  const where: Prisma.PayoutWhereInput = {
    status: query.status,
    ownerId: isAdmin(user) ? query.ownerId : user.id,
  };
  const [items, total] = await prisma.$transaction([
    prisma.payout.findMany({
      where,
      include: { owner: { select: { id: true, name: true } }, _count: { select: { items: true } } },
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.payout.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function getPayout(user: AuthUser, id: string) {
  const payout = await prisma.payout.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      items: { include: { invoice: { select: { invoiceNumber: true, bookingId: true, paidAt: true } } } },
    },
  });
  if (!payout) throw notFound("Payout tidak ditemukan");
  if (!isAdmin(user) && payout.ownerId !== user.id) throw forbidden();
  return payout;
}

// ---------------------------------------------------------------------------
// Alur status (admin): PENDING -> PROCESSING -> PAID, atau FAILED
// ---------------------------------------------------------------------------

async function loadPayout(id: string, allowed: PayoutStatus[]) {
  const payout = await prisma.payout.findUnique({ where: { id } });
  if (!payout) throw notFound("Payout tidak ditemukan");
  if (!allowed.includes(payout.status)) {
    throw badRequest(`Payout berstatus ${payout.status} tidak dapat diproses untuk aksi ini`);
  }
  return payout;
}

export async function startPayoutProcessing(admin: AuthUser, id: string) {
  await loadPayout(id, [PayoutStatus.PENDING]);
  return prisma.payout.update({
    where: { id },
    data: { status: PayoutStatus.PROCESSING, processedById: admin.id },
  });
}

export async function markPayoutPaid(admin: AuthUser, id: string, input: MarkPaidInput) {
  const payout = await loadPayout(id, [PayoutStatus.PENDING, PayoutStatus.PROCESSING]);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.payout.update({
      where: { id },
      data: {
        status: PayoutStatus.PAID,
        proofUrl: input.proofUrl,
        notes: input.notes,
        processedById: admin.id,
        transferredAt: new Date(),
      },
    });
    await notify(
      {
        userId: payout.ownerId,
        type: "PAYOUT",
        title: "Pencairan dana berhasil",
        message: `Payout ${payout.code} sebesar Rp${payout.netAmount.toString()} telah ditransfer ke ${payout.bankName} ${payout.accountNumber}.`,
        data: { payoutId: id },
      },
      tx,
    );
    return updated;
  });
}

/** Payout gagal: item dilepas agar invoice bisa masuk payout berikutnya. */
export async function markPayoutFailed(admin: AuthUser, id: string, notes: string) {
  const payout = await loadPayout(id, [PayoutStatus.PENDING, PayoutStatus.PROCESSING]);
  return prisma.$transaction(async (tx) => {
    await tx.payoutItem.deleteMany({ where: { payoutId: id } });
    const updated = await tx.payout.update({
      where: { id },
      data: { status: PayoutStatus.FAILED, notes, processedById: admin.id },
    });
    await notify(
      {
        userId: payout.ownerId,
        type: "PAYOUT",
        title: "Pencairan dana gagal",
        message: `Payout ${payout.code} gagal: ${notes}. Dana akan diproses ulang pada payout berikutnya.`,
        data: { payoutId: id },
      },
      tx,
    );
    return updated;
  });
}
