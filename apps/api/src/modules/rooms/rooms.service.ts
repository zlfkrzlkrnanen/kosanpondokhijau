import { BookingStatus, RoomStatus, prisma, type Prisma } from "@pondok-hijau/database";
import { assertOwnerOrAdmin, getManagedKost } from "../../lib/access.ts";
import { syncRoomStatus } from "../../lib/availability.ts";
import { badRequest, conflict, notFound } from "../../lib/errors.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import type { AuthUser } from "../../types/express.ts";
import type { CreateRoomInput, RoomsListQuery, UpdateRoomInput } from "./rooms.schemas.ts";

async function assertRoomTypeInKost(roomTypeId: string, kostId: string): Promise<void> {
  const roomType = await prisma.roomType.findFirst({ where: { id: roomTypeId, kostId } });
  if (!roomType) throw badRequest("Tipe kamar tidak ditemukan pada kost ini");
}

async function getManagedRoom(user: AuthUser, id: string) {
  const room = await prisma.room.findFirst({
    where: { id, kost: { deletedAt: null } },
    include: { kost: { select: { ownerId: true } } },
  });
  if (!room) throw notFound("Kamar tidak ditemukan");
  assertOwnerOrAdmin(user, room.kost.ownerId);
  return room;
}

export async function listRooms(user: AuthUser, kostId: string, query: RoomsListQuery) {
  await getManagedKost(user, kostId);
  const pagination = toPagination(query);
  const where: Prisma.RoomWhereInput = {
    kostId,
    roomTypeId: query.roomTypeId,
    status: query.status,
  };
  const [items, total] = await prisma.$transaction([
    prisma.room.findMany({
      where,
      include: { roomType: { select: { id: true, name: true } } },
      orderBy: [{ floor: "asc" }, { number: "asc" }],
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.room.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function createRoom(user: AuthUser, kostId: string, input: CreateRoomInput) {
  await getManagedKost(user, kostId);
  await assertRoomTypeInKost(input.roomTypeId, kostId);
  return prisma.room.create({ data: { ...input, kostId } });
}

export async function updateRoom(user: AuthUser, id: string, input: UpdateRoomInput) {
  const room = await getManagedRoom(user, id);
  if (input.roomTypeId) await assertRoomTypeInKost(input.roomTypeId, room.kostId);

  if (input.status === RoomStatus.MAINTENANCE) {
    const occupied = await prisma.booking.count({
      where: { roomId: id, status: BookingStatus.ACTIVE },
    });
    if (occupied > 0) throw conflict("Kamar sedang dihuni, tidak dapat diubah ke MAINTENANCE");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.room.update({ where: { id }, data: input });
    // Keluar dari MAINTENANCE: hitung ulang status dari booking yang ada
    if (input.status === RoomStatus.AVAILABLE) await syncRoomStatus(tx, id);
    return tx.room.findUniqueOrThrow({ where: { id: updated.id } });
  });
}

export async function deleteRoom(user: AuthUser, id: string): Promise<void> {
  await getManagedRoom(user, id);
  const bookings = await prisma.booking.count({ where: { roomId: id } });
  if (bookings > 0) {
    throw conflict("Kamar memiliki riwayat pemesanan, ubah status ke MAINTENANCE sebagai gantinya");
  }
  await prisma.room.delete({ where: { id } });
}
