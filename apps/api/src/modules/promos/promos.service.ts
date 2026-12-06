import { DiscountType, prisma, type Prisma, type Promo, type Tx } from "@pondok-hijau/database";
import { notFound, unprocessable } from "../../lib/errors.ts";
import { money, minMoney, percentOf, type Money } from "../../lib/money.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import type { AuthUser } from "../../types/express.ts";
import type { CreatePromoInput, PromosListQuery, UpdatePromoInput } from "./promos.schemas.ts";

// ---------------------------------------------------------------------------
// Aturan promo (dipakai juga oleh modul booking)
// ---------------------------------------------------------------------------

/** Lempar error 422 bila promo tidak dapat dipakai untuk nominal `subtotal`. */
export function assertPromoUsable(promo: Promo, subtotal: Money, now = new Date()): void {
  if (!promo.isActive) throw unprocessable("Promo tidak aktif");
  if (now < promo.startsAt) throw unprocessable("Promo belum berlaku");
  if (now > promo.endsAt) throw unprocessable("Promo sudah berakhir");
  if (promo.quota !== null && promo.usedCount >= promo.quota) {
    throw unprocessable("Kuota promo sudah habis");
  }
  if (promo.minAmount && subtotal.lessThan(promo.minAmount)) {
    throw unprocessable(`Minimal transaksi untuk promo ini Rp${promo.minAmount.toString()}`);
  }
}

/** Nominal diskon: persen/tetap, dibatasi `maxDiscount` dan tidak melebihi subtotal. */
export function calculateDiscount(promo: Promo, subtotal: Money): Money {
  let discount =
    promo.discountType === DiscountType.PERCENTAGE
      ? percentOf(subtotal, promo.discountValue)
      : money(promo.discountValue);
  if (promo.maxDiscount) discount = minMoney(discount, promo.maxDiscount);
  return minMoney(discount, subtotal);
}

export async function findUsablePromo(code: string, subtotal: Money, db: Tx | typeof prisma = prisma) {
  const promo = await db.promo.findUnique({ where: { code } });
  if (!promo) throw notFound("Kode promo tidak ditemukan");
  assertPromoUsable(promo, subtotal);
  return { promo, discount: calculateDiscount(promo, subtotal) };
}

/** Tambah pemakaian promo secara atomik; gagal bila kuota habis di antara pengecekan dan pemakaian. */
export async function redeemPromo(tx: Tx, promo: Promo): Promise<void> {
  const result = await tx.promo.updateMany({
    where: {
      id: promo.id,
      ...(promo.quota !== null ? { usedCount: { lt: promo.quota } } : {}),
    },
    data: { usedCount: { increment: 1 } },
  });
  if (result.count === 0) throw unprocessable("Kuota promo sudah habis");
}

/** Kembalikan kuota promo (booking dibatalkan / kedaluwarsa). */
export async function releasePromo(tx: Tx, promoId: string): Promise<void> {
  await tx.promo.updateMany({ where: { id: promoId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
}

export async function previewPromo(code: string, amount: number) {
  const { promo, discount } = await findUsablePromo(code, money(amount));
  return {
    code: promo.code,
    title: promo.title,
    discountAmount: discount,
    totalAfterDiscount: money(amount).minus(discount),
  };
}

// ---------------------------------------------------------------------------
// CRUD (admin)
// ---------------------------------------------------------------------------

export async function listPromos(query: PromosListQuery) {
  const pagination = toPagination(query);
  const where: Prisma.PromoWhereInput = {
    isActive: query.isActive,
    ...(query.q
      ? {
          OR: [
            { code: { contains: query.q, mode: "insensitive" } },
            { title: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.promo.findMany({ where, orderBy: { createdAt: "desc" }, skip: pagination.skip, take: pagination.take }),
    prisma.promo.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function getPromo(id: string) {
  const promo = await prisma.promo.findUnique({ where: { id } });
  if (!promo) throw notFound("Promo tidak ditemukan");
  return promo;
}

export const createPromo = (admin: AuthUser, input: CreatePromoInput) =>
  prisma.promo.create({ data: { ...input, createdById: admin.id } });

export const updatePromo = (id: string, input: UpdatePromoInput) =>
  prisma.promo.update({ where: { id }, data: input });

/** Promo yang sudah dipakai tidak dihapus, hanya dinonaktifkan. */
export async function deletePromo(id: string): Promise<void> {
  const promo = await getPromo(id);
  if (promo.usedCount > 0) {
    await prisma.promo.update({ where: { id }, data: { isActive: false } });
    return;
  }
  await prisma.promo.delete({ where: { id } });
}
