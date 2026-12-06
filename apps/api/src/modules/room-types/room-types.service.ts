import { KostStatus, prisma, type Prisma } from "@pondok-hijau/database";
import { getManagedKost, getManagedRoomType, isAdmin } from "../../lib/access.ts";
import { availableRoomWhere } from "../../lib/availability.ts";
import { addPeriod } from "../../lib/dates.ts";
import { badRequest, conflict, notFound } from "../../lib/errors.ts";
import type { AuthUser } from "../../types/express.ts";
import type { ImageInput } from "../kosts/kosts.schemas.ts";
import type {
  AvailableRoomsQuery,
  CreateRoomTypeInput,
  PriceInput,
  UpdateRoomTypeInput,
} from "./room-types.schemas.ts";

const roomTypeInclude = {
  prices: true,
  images: { orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }] },
  facilities: { include: { facility: true } },
  _count: { select: { rooms: true } },
} satisfies Prisma.RoomTypeInclude;

type RoomTypeWithRelations = Prisma.RoomTypeGetPayload<{ include: typeof roomTypeInclude }>;

const present = ({ facilities, ...roomType }: RoomTypeWithRelations) => ({
  ...roomType,
  facilities: facilities.map((item) => item.facility),
});

const canManage = (viewer: AuthUser | undefined, ownerId: string) =>
  viewer !== undefined && (isAdmin(viewer) || viewer.id === ownerId);

/** Pastikan kost terlihat oleh viewer: aktif untuk publik, atau milik viewer / admin. */
async function getVisibleKost(kostId: string, viewer?: AuthUser) {
  const kost = await prisma.kost.findFirst({ where: { id: kostId, deletedAt: null } });
  const manager = kost && canManage(viewer, kost.ownerId);
  if (!kost || (kost.status !== KostStatus.ACTIVE && !manager)) throw notFound("Kost tidak ditemukan");
  return { kost, manager: Boolean(manager) };
}

export async function listRoomTypes(kostId: string, viewer?: AuthUser) {
  const { manager } = await getVisibleKost(kostId, viewer);
  const roomTypes = await prisma.roomType.findMany({
    where: { kostId, ...(manager ? {} : { isActive: true }) },
    include: roomTypeInclude,
    orderBy: { createdAt: "asc" },
  });
  return roomTypes.map(present);
}

export async function getRoomType(id: string, viewer?: AuthUser) {
  const roomType = await prisma.roomType.findUnique({ where: { id }, include: roomTypeInclude });
  if (!roomType) throw notFound("Tipe kamar tidak ditemukan");
  const { manager } = await getVisibleKost(roomType.kostId, viewer);
  if (!roomType.isActive && !manager) throw notFound("Tipe kamar tidak ditemukan");
  return present(roomType);
}

export async function createRoomType(user: AuthUser, kostId: string, input: CreateRoomTypeInput) {
  await getManagedKost(user, kostId);
  const { prices, ...data } = input;
  const roomType = await prisma.roomType.create({
    data: { ...data, kostId, prices: { create: prices } },
    include: roomTypeInclude,
  });
  return present(roomType);
}

export async function updateRoomType(user: AuthUser, id: string, input: UpdateRoomTypeInput) {
  await getManagedRoomType(user, id);
  const roomType = await prisma.roomType.update({ where: { id }, data: input, include: roomTypeInclude });
  return present(roomType);
}

export async function deleteRoomType(user: AuthUser, id: string): Promise<void> {
  await getManagedRoomType(user, id);
  const rooms = await prisma.room.count({ where: { roomTypeId: id } });
  if (rooms > 0) throw conflict("Tipe kamar masih memiliki kamar, hapus kamarnya terlebih dahulu");
  await prisma.roomType.delete({ where: { id } });
}

/** Ganti seluruh daftar harga tipe kamar (periode yang tidak dikirim dihapus). */
export async function setPrices(user: AuthUser, id: string, prices: PriceInput[]) {
  await getManagedRoomType(user, id);
  return prisma.$transaction(async (tx) => {
    await tx.roomPrice.deleteMany({
      where: { roomTypeId: id, period: { notIn: prices.map((p) => p.period) } },
    });
    for (const price of prices) {
      await tx.roomPrice.upsert({
        where: { roomTypeId_period: { roomTypeId: id, period: price.period } },
        create: { ...price, roomTypeId: id },
        update: { price: price.price, isActive: price.isActive },
      });
    }
    return tx.roomPrice.findMany({ where: { roomTypeId: id }, orderBy: { price: "asc" } });
  });
}

export async function addImage(user: AuthUser, roomTypeId: string, input: ImageInput) {
  await getManagedRoomType(user, roomTypeId);
  return prisma.$transaction(async (tx) => {
    const hasImages = (await tx.roomTypeImage.count({ where: { roomTypeId } })) > 0;
    const isCover = input.isCover || !hasImages;
    if (isCover) await tx.roomTypeImage.updateMany({ where: { roomTypeId }, data: { isCover: false } });
    return tx.roomTypeImage.create({ data: { ...input, isCover, roomTypeId } });
  });
}

export async function deleteImage(user: AuthUser, roomTypeId: string, imageId: string): Promise<void> {
  await getManagedRoomType(user, roomTypeId);
  const result = await prisma.roomTypeImage.deleteMany({ where: { id: imageId, roomTypeId } });
  if (result.count === 0) throw notFound("Foto tidak ditemukan");
}

export async function setFacilities(user: AuthUser, roomTypeId: string, facilityIds: string[]) {
  await getManagedRoomType(user, roomTypeId);
  const unique = [...new Set(facilityIds)];
  const found = await prisma.facility.count({ where: { id: { in: unique } } });
  if (found !== unique.length) throw badRequest("Ada fasilitas yang tidak valid");

  await prisma.$transaction([
    prisma.roomTypeFacility.deleteMany({ where: { roomTypeId } }),
    prisma.roomTypeFacility.createMany({ data: unique.map((facilityId) => ({ roomTypeId, facilityId })) }),
  ]);
  const rows = await prisma.roomTypeFacility.findMany({ where: { roomTypeId }, include: { facility: true } });
  return rows.map((row) => row.facility);
}

/** Kamar kosong pada rentang sewa tertentu (publik, hanya kost aktif). */
export async function listAvailableRooms(roomTypeId: string, query: AvailableRoomsQuery) {
  const roomType = await prisma.roomType.findFirst({
    where: { id: roomTypeId, isActive: true, kost: { status: KostStatus.ACTIVE, deletedAt: null } },
  });
  if (!roomType) throw notFound("Tipe kamar tidak ditemukan");

  const checkOutDate = addPeriod(query.checkInDate, query.period, query.durationCount);
  const rooms = await prisma.room.findMany({
    where: { roomTypeId, ...availableRoomWhere(query.checkInDate, checkOutDate) },
    select: { id: true, number: true, floor: true, status: true },
    orderBy: [{ floor: "asc" }, { number: "asc" }],
  });
  return { checkInDate: query.checkInDate, checkOutDate, rooms };
}
