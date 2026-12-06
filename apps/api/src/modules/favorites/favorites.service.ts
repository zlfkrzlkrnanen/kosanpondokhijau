import { KostStatus, prisma } from "@pondok-hijau/database";
import { notFound } from "../../lib/errors.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import type { AuthUser } from "../../types/express.ts";

export async function listFavorites(user: AuthUser, query: { page: number; limit: number }) {
  const pagination = toPagination(query);
  const where = { userId: user.id, kost: { deletedAt: null } };
  const [rows, total] = await prisma.$transaction([
    prisma.favorite.findMany({
      where,
      include: {
        kost: {
          select: {
            id: true,
            name: true,
            slug: true,
            city: true,
            type: true,
            status: true,
            images: { take: 1, orderBy: [{ isCover: "desc" }, { sortOrder: "asc" }] },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.favorite.count({ where }),
  ]);
  const items = rows.map(({ kost: { images, ...kost }, createdAt }) => ({
    ...kost,
    coverImage: images[0] ?? null,
    favoritedAt: createdAt,
  }));
  return { items, meta: buildMeta(pagination, total) };
}

/** Idempotent: menambah favorit yang sudah ada tidak menimbulkan error. */
export async function addFavorite(user: AuthUser, kostId: string): Promise<void> {
  const kost = await prisma.kost.findFirst({
    where: { id: kostId, status: KostStatus.ACTIVE, deletedAt: null },
    select: { id: true },
  });
  if (!kost) throw notFound("Kost tidak ditemukan");
  await prisma.favorite.upsert({
    where: { userId_kostId: { userId: user.id, kostId } },
    create: { userId: user.id, kostId },
    update: {},
  });
}

export async function removeFavorite(user: AuthUser, kostId: string): Promise<void> {
  await prisma.favorite.deleteMany({ where: { userId: user.id, kostId } });
}
