import { Role, prisma } from "@pondok-hijau/database";
import type { AuthUser } from "../types/express.ts";
import { forbidden, notFound } from "./errors.ts";

export const isAdmin = (user: Pick<AuthUser, "role">): boolean => user.role === Role.ADMIN;

/** Admin boleh mengakses semua; selain itu hanya pemilik resource. */
export function assertOwnerOrAdmin(user: AuthUser, ownerId: string): void {
  if (!isAdmin(user) && user.id !== ownerId) throw forbidden();
}

/** Ambil kost (belum dihapus) dan pastikan user adalah pemiliknya atau admin. */
export async function getManagedKost(user: AuthUser, kostId: string) {
  const kost = await prisma.kost.findFirst({ where: { id: kostId, deletedAt: null } });
  if (!kost) throw notFound("Kost tidak ditemukan");
  assertOwnerOrAdmin(user, kost.ownerId);
  return kost;
}

/** Ambil tipe kamar beserta kost-nya dan pastikan user berhak mengelolanya. */
export async function getManagedRoomType(user: AuthUser, roomTypeId: string) {
  const roomType = await prisma.roomType.findFirst({
    where: { id: roomTypeId, kost: { deletedAt: null } },
    include: { kost: { select: { id: true, ownerId: true } } },
  });
  if (!roomType) throw notFound("Tipe kamar tidak ditemukan");
  assertOwnerOrAdmin(user, roomType.kost.ownerId);
  return roomType;
}
