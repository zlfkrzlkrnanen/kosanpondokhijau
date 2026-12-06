import { BookingStatus, RoomStatus, type Prisma, type Tx } from "@pondok-hijau/database";

/** Status booking yang masih "memegang" kamar sehingga tidak boleh dipesan ulang. */
export const HOLDING_STATUSES: BookingStatus[] = [
  BookingStatus.PENDING_PAYMENT,
  BookingStatus.PAID,
  BookingStatus.CONFIRMED,
  BookingStatus.ACTIVE,
];

/** Booking yang bentrok dengan rentang [checkIn, checkOut). */
export const overlappingBookingWhere = (checkIn: Date, checkOut: Date): Prisma.BookingWhereInput => ({
  status: { in: HOLDING_STATUSES },
  checkInDate: { lt: checkOut },
  checkOutDate: { gt: checkIn },
});

/** Kamar yang bisa dipesan pada rentang tanggal tertentu. */
export const availableRoomWhere = (checkIn: Date, checkOut: Date): Prisma.RoomWhereInput => ({
  status: { not: RoomStatus.MAINTENANCE },
  bookings: { none: overlappingBookingWhere(checkIn, checkOut) },
});

/**
 * Sinkronkan `Room.status` dengan booking yang ada (sumber kebenaran tunggal):
 * ada yang ACTIVE -> OCCUPIED; ada yang menahan kamar -> BOOKED; selain itu AVAILABLE.
 * Kamar MAINTENANCE tidak diubah.
 */
export async function syncRoomStatus(tx: Tx, roomId: string): Promise<void> {
  const room = await tx.room.findUnique({ where: { id: roomId }, select: { status: true } });
  if (!room || room.status === RoomStatus.MAINTENANCE) return;

  const holding = await tx.booking.findMany({
    where: {
      roomId,
      status: { in: HOLDING_STATUSES },
      // Penghuni yang melewati masa sewa (ACTIVE) tetap dianggap menempati kamar
      OR: [{ status: BookingStatus.ACTIVE }, { checkOutDate: { gt: new Date() } }],
    },
    select: { status: true },
  });

  let status: RoomStatus = RoomStatus.AVAILABLE;
  if (holding.some((booking) => booking.status === BookingStatus.ACTIVE)) status = RoomStatus.OCCUPIED;
  else if (holding.length > 0) status = RoomStatus.BOOKED;

  if (status !== room.status) await tx.room.update({ where: { id: roomId }, data: { status } });
}
