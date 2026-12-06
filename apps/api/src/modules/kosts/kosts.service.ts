import { KostStatus, RoomStatus, prisma, type Prisma } from "@pondok-hijau/database";
import { HOLDING_STATUSES } from "../../lib/availability.ts";
import { badRequest, conflict, notFound } from "../../lib/errors.ts";
import { notify, notifyAdmins } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import { userContactSelect } from "../../lib/selects.ts";
import { uniqueSlug } from "../../lib/slug.ts";
import { getManagedKost, isAdmin } from "../../lib/access.ts";
import type { AuthUser } from "../../types/express.ts";
import type {
  CreateKostInput,
  ImageInput,
  KostListQuery,
  ManageKostListQuery,
  UpdateKostInput,
} from "./kosts.schemas.ts";

const coverImageArgs = {
  take: 1,
  orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }],
} satisfies Prisma.Kost$imagesArgs;

const activePricesArgs = { where: { isActive: true } } satisfies Prisma.RoomType$pricesArgs;

// ---------------------------------------------------------------------------
// Helper tampilan: harga mulai dari & ringkasan rating
// ---------------------------------------------------------------------------

interface PricedRoomType {
  prices: Array<{ period: string; price: Prisma.Decimal }>;
}

/** Harga terendah per bulan; jika tidak ada harga bulanan, harga terendah periode apa pun. */
function startingPrice(roomTypes: PricedRoomType[]) {
  const prices = roomTypes.flatMap((roomType) => roomType.prices);
  const cheapest = (list: typeof prices) =>
    list.reduce<(typeof prices)[number] | null>(
      (min, item) => (min === null || item.price.lessThan(min.price) ? item : min),
      null,
    );
  return cheapest(prices.filter((p) => p.period === "MONTHLY")) ?? cheapest(prices);
}

export async function getRatingSummaries(kostIds: string[]) {
  if (kostIds.length === 0) return new Map<string, { average: number; count: number }>();
  const rows = await prisma.review.groupBy({
    by: ["kostId"],
    where: { kostId: { in: kostIds }, isVisible: true },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return new Map(
    rows.map((row) => [row.kostId, { average: Number((row._avg.rating ?? 0).toFixed(2)), count: row._count._all }]),
  );
}

const ratingOrEmpty = (map: Map<string, { average: number; count: number }>, id: string) =>
  map.get(id) ?? { average: 0, count: 0 };

// ---------------------------------------------------------------------------
// Publik
// ---------------------------------------------------------------------------

function buildPublicWhere(query: KostListQuery): Prisma.KostWhereInput {
  const hasPriceFilter = query.minPrice !== undefined || query.maxPrice !== undefined;
  return {
    status: KostStatus.ACTIVE,
    deletedAt: null,
    city: query.city ? { equals: query.city, mode: "insensitive" } : undefined,
    type: query.type,
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { address: { contains: query.q, mode: "insensitive" } },
            { district: { contains: query.q, mode: "insensitive" } },
            { city: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
    AND: [
      ...(query.facilityIds ?? []).map((facilityId) => ({ facilities: { some: { facilityId } } })),
      ...(hasPriceFilter
        ? [
            {
              roomTypes: {
                some: {
                  isActive: true,
                  prices: {
                    some: {
                      isActive: true,
                      period: query.period,
                      price: { gte: query.minPrice, lte: query.maxPrice },
                    },
                  },
                },
              },
            },
          ]
        : []),
    ],
  };
}

export async function listPublicKosts(query: KostListQuery) {
  const pagination = toPagination(query);
  const where = buildPublicWhere(query);

  const [kosts, total] = await prisma.$transaction([
    prisma.kost.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
      include: {
        images: coverImageArgs,
        roomTypes: { where: { isActive: true }, select: { prices: activePricesArgs } },
        _count: { select: { rooms: { where: { status: RoomStatus.AVAILABLE } } } },
      },
    }),
    prisma.kost.count({ where }),
  ]);

  const ratings = await getRatingSummaries(kosts.map((kost) => kost.id));
  const items = kosts.map(({ images, roomTypes, _count, rules: _rules, ...kost }) => ({
    ...kost,
    coverImage: images[0] ?? null,
    startingPrice: startingPrice(roomTypes),
    availableRooms: _count.rooms,
    rating: ratingOrEmpty(ratings, kost.id),
  }));
  return { items, meta: buildMeta(pagination, total) };
}

/** Detail kost berdasarkan id atau slug. Kost non-aktif hanya terlihat oleh pemilik/admin. */
export async function getKostDetail(idOrSlug: string, viewer?: AuthUser) {
  const kost = await prisma.kost.findFirst({
    where: { deletedAt: null, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    include: {
      owner: { select: { id: true, name: true, avatarUrl: true } },
      images: { orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }] },
      facilities: { include: { facility: true } },
      roomTypes: {
        where: { isActive: true },
        include: {
          prices: activePricesArgs,
          images: { orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }] },
          facilities: { include: { facility: true } },
          _count: { select: { rooms: { where: { status: RoomStatus.AVAILABLE } } } },
        },
      },
    },
  });

  const canSeeInactive = viewer && (isAdmin(viewer) || viewer.id === kost?.ownerId);
  if (!kost || (kost.status !== KostStatus.ACTIVE && !canSeeInactive)) {
    throw notFound("Kost tidak ditemukan");
  }

  const ratings = await getRatingSummaries([kost.id]);
  return {
    ...kost,
    facilities: kost.facilities.map((item) => item.facility),
    roomTypes: kost.roomTypes.map(({ _count, facilities, ...roomType }) => ({
      ...roomType,
      facilities: facilities.map((item) => item.facility),
      availableRooms: _count.rooms,
    })),
    startingPrice: startingPrice(kost.roomTypes),
    rating: ratingOrEmpty(ratings, kost.id),
  };
}

// ---------------------------------------------------------------------------
// Pengelolaan (pemilik & admin)
// ---------------------------------------------------------------------------

export async function listManagedKosts(user: AuthUser, query: ManageKostListQuery) {
  const pagination = toPagination(query);
  const where: Prisma.KostWhereInput = {
    deletedAt: null,
    ownerId: isAdmin(user) ? undefined : user.id,
    status: query.status,
    ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.kost.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
      include: {
        images: coverImageArgs,
        owner: { select: userContactSelect },
        _count: { select: { rooms: true, roomTypes: true } },
      },
    }),
    prisma.kost.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export const createKost = (owner: AuthUser, input: CreateKostInput) =>
  prisma.kost.create({
    data: { ...input, ownerId: owner.id, slug: uniqueSlug(input.name), status: KostStatus.DRAFT },
  });

export async function updateKost(user: AuthUser, id: string, input: UpdateKostInput) {
  await getManagedKost(user, id);
  return prisma.kost.update({ where: { id }, data: input });
}

export async function deleteKost(user: AuthUser, id: string): Promise<void> {
  await getManagedKost(user, id);
  const activeBookings = await prisma.booking.count({
    where: { kostId: id, status: { in: HOLDING_STATUSES } },
  });
  if (activeBookings > 0) throw conflict("Kost masih memiliki pemesanan aktif");
  await prisma.kost.update({ where: { id }, data: { deletedAt: new Date(), status: KostStatus.SUSPENDED } });
}

/** Pemilik mengajukan kost untuk ditinjau admin. Kelengkapan data diperiksa dulu. */
export async function submitForReview(user: AuthUser, id: string) {
  const kost = await getManagedKost(user, id);
  if (kost.status !== KostStatus.DRAFT && kost.status !== KostStatus.REJECTED) {
    throw badRequest("Hanya kost berstatus DRAFT atau REJECTED yang dapat diajukan");
  }

  const [images, pricedRoomTypes, rooms] = await Promise.all([
    prisma.kostImage.count({ where: { kostId: id } }),
    prisma.roomType.count({
      where: { kostId: id, isActive: true, prices: { some: { isActive: true } } },
    }),
    prisma.room.count({ where: { kostId: id } }),
  ]);
  const missing = [
    images === 0 && "minimal 1 foto kost",
    pricedRoomTypes === 0 && "minimal 1 tipe kamar aktif dengan harga",
    rooms === 0 && "minimal 1 kamar",
  ].filter(Boolean);
  if (missing.length > 0) throw badRequest(`Data kost belum lengkap: ${missing.join(", ")}`);

  const updated = await prisma.kost.update({
    where: { id },
    data: { status: KostStatus.PENDING_REVIEW, rejectionReason: null },
  });
  await notifyAdmins({
    type: "SYSTEM",
    title: "Kost menunggu review",
    message: `Kost "${kost.name}" diajukan untuk ditinjau.`,
    data: { kostId: id },
  });
  return updated;
}

// ---------------------------------------------------------------------------
// Review admin: alur status kost
// ---------------------------------------------------------------------------

interface Transition {
  from: KostStatus[];
  to: KostStatus;
  title: string;
}

const TRANSITIONS = {
  approve: { from: [KostStatus.PENDING_REVIEW], to: KostStatus.ACTIVE, title: "Kost disetujui" },
  reject: { from: [KostStatus.PENDING_REVIEW], to: KostStatus.REJECTED, title: "Kost ditolak" },
  suspend: { from: [KostStatus.ACTIVE], to: KostStatus.SUSPENDED, title: "Kost ditangguhkan" },
  reactivate: { from: [KostStatus.SUSPENDED], to: KostStatus.ACTIVE, title: "Kost diaktifkan kembali" },
} satisfies Record<string, Transition>;

export type KostTransition = keyof typeof TRANSITIONS;

export async function transitionKost(action: KostTransition, id: string, reason?: string) {
  const transition: Transition = TRANSITIONS[action];
  const kost = await prisma.kost.findFirst({ where: { id, deletedAt: null } });
  if (!kost) throw notFound("Kost tidak ditemukan");
  if (!transition.from.includes(kost.status)) {
    throw badRequest(`Kost berstatus ${kost.status} tidak dapat diubah ke ${transition.to}`);
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.kost.update({
      where: { id },
      data: {
        status: transition.to,
        rejectionReason: transition.to === KostStatus.ACTIVE ? null : (reason ?? kost.rejectionReason),
      },
    });
    await notify(
      {
        userId: kost.ownerId,
        type: "SYSTEM",
        title: transition.title,
        message: reason ? `${kost.name}: ${reason}` : `Status kost "${kost.name}" kini ${transition.to}.`,
        data: { kostId: id },
      },
      tx,
    );
    return updated;
  });
}

// ---------------------------------------------------------------------------
// Foto & fasilitas
// ---------------------------------------------------------------------------

export async function addImage(user: AuthUser, kostId: string, input: ImageInput) {
  await getManagedKost(user, kostId);
  return prisma.$transaction(async (tx) => {
    const hasImages = (await tx.kostImage.count({ where: { kostId } })) > 0;
    const isCover = input.isCover || !hasImages;
    if (isCover) await tx.kostImage.updateMany({ where: { kostId }, data: { isCover: false } });
    return tx.kostImage.create({ data: { ...input, isCover, kostId } });
  });
}

export async function deleteImage(user: AuthUser, kostId: string, imageId: string): Promise<void> {
  await getManagedKost(user, kostId);
  const result = await prisma.kostImage.deleteMany({ where: { id: imageId, kostId } });
  if (result.count === 0) throw notFound("Foto tidak ditemukan");
}

export async function setFacilities(user: AuthUser, kostId: string, facilityIds: string[]) {
  await getManagedKost(user, kostId);
  const unique = [...new Set(facilityIds)];
  const found = await prisma.facility.count({ where: { id: { in: unique } } });
  if (found !== unique.length) throw badRequest("Ada fasilitas yang tidak valid");

  await prisma.$transaction([
    prisma.kostFacility.deleteMany({ where: { kostId } }),
    prisma.kostFacility.createMany({ data: unique.map((facilityId) => ({ kostId, facilityId })) }),
  ]);
  return prisma.kostFacility
    .findMany({ where: { kostId }, include: { facility: true } })
    .then((rows) => rows.map((row) => row.facility));
}
