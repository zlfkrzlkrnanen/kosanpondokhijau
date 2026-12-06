import {
  BookingStatus,
  Gender,
  InvoiceStatus,
  InvoiceType,
  KostStatus,
  KostType,
  PaymentStatus,
  Prisma,
  RoomStatus,
  prisma,
  type Tx,
} from "@pondok-hijau/database";
import { assertOwnerOrAdmin, isAdmin } from "../../lib/access.ts";
import { overlappingBookingWhere, syncRoomStatus } from "../../lib/availability.ts";
import { bookingCode, invoiceNumber } from "../../lib/codes.ts";
import { addMinutes, addPeriod, startOfDay } from "../../lib/dates.ts";
import { badRequest, conflict, forbidden, notFound } from "../../lib/errors.ts";
import { money } from "../../lib/money.ts";
import { notify } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import { userContactSelect } from "../../lib/selects.ts";
import { getPlatformSettings } from "../../lib/settings.ts";
import type { AuthUser } from "../../types/express.ts";
import { findUsablePromo, redeemPromo, releasePromo } from "../promos/promos.service.ts";
import { requestRefundsForBooking } from "../refunds/refunds.service.ts";
import { calculateAmounts } from "./booking-pricing.ts";
import type {
  BookingsListQuery,
  CreateBookingInput,
  ExtendBookingInput,
} from "./bookings.schemas.ts";

const detailInclude = {
  kost: { select: { id: true, name: true, slug: true, address: true, city: true, ownerId: true } },
  room: { select: { id: true, number: true, floor: true, roomType: { select: { id: true, name: true } } } },
  customer: { select: userContactSelect },
  promo: { select: { code: true, title: true } },
  invoices: { orderBy: { createdAt: "asc" } },
  refunds: true,
} satisfies Prisma.BookingInclude;

// ---------------------------------------------------------------------------
// Pembuatan booking & perpanjangan
// ---------------------------------------------------------------------------

/** Kost putra hanya untuk laki-laki, kost putri hanya untuk perempuan (jika gender customer diketahui). */
function assertGenderAllowed(kostType: KostType, gender: Gender | null | undefined): void {
  const blocked =
    (kostType === KostType.PUTRA && gender === Gender.FEMALE) ||
    (kostType === KostType.PUTRI && gender === Gender.MALE);
  if (blocked) throw forbidden(`Kost ini khusus ${kostType === KostType.PUTRA ? "putra" : "putri"}`);
}

/** Pastikan tidak ada booking lain yang bentrok pada kamar & rentang tanggal yang sama. */
async function assertRoomFree(tx: Tx, roomId: string, checkIn: Date, checkOut: Date): Promise<void> {
  const room = await tx.room.findUnique({ where: { id: roomId }, select: { status: true } });
  if (!room || room.status === RoomStatus.MAINTENANCE) throw conflict("Kamar sedang tidak dapat dipesan");
  const clash = await tx.booking.findFirst({
    where: { roomId, ...overlappingBookingWhere(checkIn, checkOut) },
    select: { id: true },
  });
  if (clash) throw conflict("Kamar sudah dipesan pada rentang tanggal tersebut");
}

export async function createBooking(customer: AuthUser, input: CreateBookingInput) {
  const room = await prisma.room.findFirst({
    where: {
      id: input.roomId,
      kost: { status: KostStatus.ACTIVE, deletedAt: null },
      roomType: { isActive: true },
    },
    include: {
      kost: { select: { id: true, name: true, ownerId: true, type: true } },
      roomType: { include: { prices: { where: { isActive: true } } } },
    },
  });
  if (!room) throw notFound("Kamar tidak ditemukan atau tidak tersedia");

  const profile = await prisma.customerProfile.findUnique({
    where: { userId: customer.id },
    select: { gender: true },
  });
  assertGenderAllowed(room.kost.type, profile?.gender);

  const price = room.roomType.prices.find((item) => item.period === input.period);
  if (!price) throw badRequest("Periode sewa ini tidak tersedia untuk tipe kamar tersebut");
  if (input.occupantCount > room.roomType.capacity) {
    throw badRequest(`Kapasitas kamar maksimal ${room.roomType.capacity} orang`);
  }
  if (input.checkInDate < startOfDay(new Date())) throw badRequest("Tanggal check-in tidak boleh di masa lalu");

  const checkOutDate = addPeriod(input.checkInDate, input.period, input.durationCount);
  const settings = await getPlatformSettings();
  const now = new Date();
  const expiresAt = addMinutes(now, settings.paymentExpiryMinutes);

  const booking = await prisma.$transaction(
    async (tx) => {
      await assertRoomFree(tx, room.id, input.checkInDate, checkOutDate);

      const base = calculateAmounts({
        unitPrice: price.price,
        durationCount: input.durationCount,
        depositAmount: room.roomType.depositAmount,
        adminFee: money(settings.adminFeeAmount),
      });

      let promoId: string | undefined;
      let discount = money(0);
      if (input.promoCode) {
        const usable = await findUsablePromo(input.promoCode, base.subtotal, tx);
        await redeemPromo(tx, usable.promo);
        promoId = usable.promo.id;
        discount = usable.discount;
      }
      const amounts = calculateAmounts(
        {
          unitPrice: price.price,
          durationCount: input.durationCount,
          depositAmount: room.roomType.depositAmount,
          adminFee: money(settings.adminFeeAmount),
        },
        discount,
      );

      const created = await tx.booking.create({
        data: {
          code: bookingCode(),
          customerId: customer.id,
          kostId: room.kostId,
          roomId: room.id,
          promoId,
          period: input.period,
          durationCount: input.durationCount,
          checkInDate: input.checkInDate,
          checkOutDate,
          unitPrice: amounts.unitPrice,
          subtotal: amounts.subtotal,
          depositAmount: amounts.depositAmount,
          adminFee: amounts.adminFee,
          discountAmount: amounts.discountAmount,
          totalAmount: amounts.totalAmount,
          occupantCount: input.occupantCount,
          notes: input.notes,
          expiresAt,
          invoices: {
            create: {
              invoiceNumber: invoiceNumber(),
              type: InvoiceType.BOOKING,
              description: `Sewa ${room.kost.name} kamar ${room.number} (${input.durationCount} ${input.period})`,
              amount: amounts.invoiceAmount,
              adminFee: amounts.adminFee,
              discountAmount: amounts.discountAmount,
              totalAmount: amounts.totalAmount,
              dueDate: expiresAt,
            },
          },
        },
        include: { invoices: true },
      });
      await syncRoomStatus(tx, room.id);
      return created;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  return booking;
}

/** Perpanjang sewa dari booking yang sedang ACTIVE: membuat booking lanjutan + invoice RENEWAL. */
export async function extendBooking(customer: AuthUser, parentId: string, input: ExtendBookingInput) {
  const parent = await prisma.booking.findUnique({
    where: { id: parentId },
    include: {
      room: { include: { roomType: { include: { prices: { where: { isActive: true } } } } } },
      kost: { select: { name: true, status: true } },
    },
  });
  if (!parent || parent.customerId !== customer.id) throw notFound("Pemesanan tidak ditemukan");
  if (parent.status !== BookingStatus.ACTIVE) {
    throw badRequest("Hanya pemesanan yang sedang aktif yang dapat diperpanjang");
  }
  if (parent.kost.status !== KostStatus.ACTIVE) throw badRequest("Kost tidak sedang aktif");

  const period = input.period ?? parent.period;
  const price = parent.room.roomType.prices.find((item) => item.period === period);
  if (!price) throw badRequest("Periode sewa ini tidak tersedia untuk tipe kamar tersebut");

  const checkInDate = parent.checkOutDate;
  const checkOutDate = addPeriod(checkInDate, period, input.durationCount);
  const settings = await getPlatformSettings();
  const expiresAt = addMinutes(new Date(), settings.paymentExpiryMinutes);
  // Perpanjangan tidak dikenai deposit maupun biaya admin lagi
  const amounts = calculateAmounts({
    unitPrice: price.price,
    durationCount: input.durationCount,
    depositAmount: money(0),
    adminFee: money(0),
  });

  return prisma.$transaction(
    async (tx) => {
      await assertRoomFree(tx, parent.roomId, checkInDate, checkOutDate);
      const created = await tx.booking.create({
        data: {
          code: bookingCode(),
          customerId: customer.id,
          kostId: parent.kostId,
          roomId: parent.roomId,
          parentBookingId: parent.id,
          period,
          durationCount: input.durationCount,
          checkInDate,
          checkOutDate,
          unitPrice: amounts.unitPrice,
          subtotal: amounts.subtotal,
          totalAmount: amounts.totalAmount,
          occupantCount: parent.occupantCount,
          expiresAt,
          invoices: {
            create: {
              invoiceNumber: invoiceNumber(),
              type: InvoiceType.RENEWAL,
              description: `Perpanjangan sewa ${parent.kost.name} kamar ${parent.room.number} (${input.durationCount} ${period})`,
              amount: amounts.invoiceAmount,
              totalAmount: amounts.totalAmount,
              dueDate: expiresAt,
            },
          },
        },
        include: { invoices: true },
      });
      await syncRoomStatus(tx, parent.roomId);
      return created;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

// ---------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------

export async function listBookings(user: AuthUser, query: BookingsListQuery) {
  const pagination = toPagination(query);
  const scope: Prisma.BookingWhereInput = isAdmin(user)
    ? {}
    : user.role === "OWNER"
      ? { kost: { ownerId: user.id } }
      : { customerId: user.id };

  const where: Prisma.BookingWhereInput = {
    ...scope,
    status: query.status,
    kostId: query.kostId,
    ...(query.q ? { code: { contains: query.q, mode: "insensitive" } } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.booking.findMany({
      where,
      include: {
        kost: { select: { id: true, name: true, slug: true } },
        room: { select: { id: true, number: true } },
        customer: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.booking.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

/** Customer pemilik booking, pemilik kost, atau admin. */
function assertCanView(user: AuthUser, booking: { customerId: string; kost: { ownerId: string } }): void {
  if (isAdmin(user) || booking.customerId === user.id || booking.kost.ownerId === user.id) return;
  throw forbidden();
}

export async function getBooking(user: AuthUser, id: string) {
  const booking = await prisma.booking.findUnique({ where: { id }, include: detailInclude });
  if (!booking) throw notFound("Pemesanan tidak ditemukan");
  assertCanView(user, booking);
  return booking;
}

// ---------------------------------------------------------------------------
// Perubahan status
// ---------------------------------------------------------------------------

async function loadForTransition(id: string, allowed: BookingStatus[]) {
  const booking = await prisma.booking.findUnique({
    where: { id },
    include: { kost: { select: { name: true, ownerId: true } } },
  });
  if (!booking) throw notFound("Pemesanan tidak ditemukan");
  if (!allowed.includes(booking.status)) {
    throw badRequest(`Pemesanan berstatus ${booking.status} tidak dapat diproses untuk aksi ini`);
  }
  return booking;
}

/** Batalkan invoice & pembayaran yang belum lunas milik booking. */
async function closeOpenInvoices(tx: Tx, bookingId: string, status: "CANCELLED" | "EXPIRED"): Promise<void> {
  const paymentStatus = status === "CANCELLED" ? PaymentStatus.CANCELLED : PaymentStatus.EXPIRED;
  await tx.payment.updateMany({
    where: {
      invoice: { bookingId, status: InvoiceStatus.UNPAID },
      status: { in: [PaymentStatus.PENDING, PaymentStatus.CHALLENGE] },
    },
    data: { status: paymentStatus },
  });
  await tx.invoice.updateMany({
    where: { bookingId, status: InvoiceStatus.UNPAID },
    data: { status },
  });
}

/** Customer (pemilik booking) atau admin membatalkan. Booking yang sudah dibayar otomatis membuat permintaan refund. */
export async function cancelBooking(user: AuthUser, id: string, reason: string) {
  const booking = await loadForTransition(id, [
    BookingStatus.PENDING_PAYMENT,
    BookingStatus.PAID,
    BookingStatus.CONFIRMED,
  ]);
  if (!isAdmin(user) && booking.customerId !== user.id) throw forbidden();

  const wasPaid = booking.status !== BookingStatus.PENDING_PAYMENT;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.update({
      where: { id },
      data: { status: BookingStatus.CANCELLED, cancelledAt: new Date(), cancelReason: reason },
    });
    await closeOpenInvoices(tx, id, "CANCELLED");
    if (wasPaid) await requestRefundsForBooking(tx, id, `Pembatalan: ${reason}`);
    else if (booking.promoId) await releasePromo(tx, booking.promoId);
    await syncRoomStatus(tx, booking.roomId);
    await notify(
      {
        userId: booking.kost.ownerId,
        type: "BOOKING",
        title: "Pemesanan dibatalkan",
        message: `Pemesanan ${booking.code} di ${booking.kost.name} dibatalkan.`,
        data: { bookingId: id },
      },
      tx,
    );
    return updated;
  });
}

export async function confirmBooking(user: AuthUser, id: string) {
  const booking = await loadForTransition(id, [BookingStatus.PAID]);
  assertOwnerOrAdmin(user, booking.kost.ownerId);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.update({
      where: { id },
      data: { status: BookingStatus.CONFIRMED, confirmedAt: new Date() },
    });
    await notify(
      {
        userId: booking.customerId,
        type: "BOOKING",
        title: "Pemesanan dikonfirmasi",
        message: `Pemesanan ${booking.code} di ${booking.kost.name} telah dikonfirmasi pemilik.`,
        data: { bookingId: id },
      },
      tx,
    );
    return updated;
  });
}

/** Pemilik menolak booking yang sudah dibayar; dana otomatis diajukan untuk refund. */
export async function rejectBooking(user: AuthUser, id: string, reason: string) {
  const booking = await loadForTransition(id, [BookingStatus.PAID]);
  assertOwnerOrAdmin(user, booking.kost.ownerId);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.update({
      where: { id },
      data: { status: BookingStatus.REJECTED, rejectReason: reason },
    });
    await requestRefundsForBooking(tx, id, `Ditolak pemilik: ${reason}`);
    await syncRoomStatus(tx, booking.roomId);
    await notify(
      {
        userId: booking.customerId,
        type: "BOOKING",
        title: "Pemesanan ditolak",
        message: `Pemesanan ${booking.code} ditolak: ${reason}. Dana Anda akan dikembalikan.`,
        data: { bookingId: id },
      },
      tx,
    );
    return updated;
  });
}

export async function checkIn(user: AuthUser, id: string) {
  const booking = await loadForTransition(id, [BookingStatus.CONFIRMED]);
  assertOwnerOrAdmin(user, booking.kost.ownerId);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.update({
      where: { id },
      data: { status: BookingStatus.ACTIVE, checkedInAt: new Date() },
    });
    await syncRoomStatus(tx, booking.roomId);
    await notify(
      {
        userId: booking.customerId,
        type: "BOOKING",
        title: "Check-in berhasil",
        message: `Selamat menempati ${booking.kost.name}.`,
        data: { bookingId: id },
      },
      tx,
    );
    return updated;
  });
}

export async function checkOut(user: AuthUser, id: string) {
  const booking = await loadForTransition(id, [BookingStatus.ACTIVE]);
  assertOwnerOrAdmin(user, booking.kost.ownerId);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.booking.update({
      where: { id },
      data: { status: BookingStatus.COMPLETED, checkedOutAt: new Date() },
    });
    await syncRoomStatus(tx, booking.roomId);
    await notify(
      {
        userId: booking.customerId,
        type: "BOOKING",
        title: "Masa sewa selesai",
        message: `Terima kasih telah menyewa di ${booking.kost.name}. Bagikan pengalaman Anda lewat ulasan.`,
        data: { bookingId: id },
      },
      tx,
    );
    return updated;
  });
}

// ---------------------------------------------------------------------------
// Kedaluwarsa otomatis (dipanggil oleh job terjadwal)
// ---------------------------------------------------------------------------

/** Tandai booking yang melewati batas waktu bayar sebagai EXPIRED. Mengembalikan jumlah yang diproses. */
export async function expireOverdueBookings(now = new Date()): Promise<number> {
  const overdue = await prisma.booking.findMany({
    where: { status: BookingStatus.PENDING_PAYMENT, expiresAt: { lt: now } },
    select: { id: true, code: true, roomId: true, promoId: true, customerId: true },
  });

  let expired = 0;
  for (const booking of overdue) {
    await prisma.$transaction(async (tx) => {
      // updateMany sebagai guard: lewati jika status berubah (mis. baru saja dibayar)
      const result = await tx.booking.updateMany({
        where: { id: booking.id, status: BookingStatus.PENDING_PAYMENT },
        data: { status: BookingStatus.EXPIRED },
      });
      if (result.count === 0) return;
      await closeOpenInvoices(tx, booking.id, "EXPIRED");
      if (booking.promoId) await releasePromo(tx, booking.promoId);
      await syncRoomStatus(tx, booking.roomId);
      await notify(
        {
          userId: booking.customerId,
          type: "BOOKING",
          title: "Pemesanan kedaluwarsa",
          message: `Pemesanan ${booking.code} dibatalkan karena pembayaran tidak diterima sebelum batas waktu.`,
          data: { bookingId: booking.id },
        },
        tx,
      );
      expired += 1;
    });
  }
  return expired;
}
