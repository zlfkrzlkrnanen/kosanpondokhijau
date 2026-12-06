import { BookingStatus, prisma } from "@pondok-hijau/database";
import { assertOwnerOrAdmin } from "../../lib/access.ts";
import { badRequest, conflict, notFound } from "../../lib/errors.ts";
import { notify } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import { userRefSelect } from "../../lib/selects.ts";
import type { AuthUser } from "../../types/express.ts";
import { getRatingSummaries } from "../kosts/kosts.service.ts";
import type { CreateReviewInput } from "./reviews.schemas.ts";

const REVIEWABLE: BookingStatus[] = [BookingStatus.ACTIVE, BookingStatus.COMPLETED];

/** Customer hanya bisa mengulas booking miliknya yang sudah/ sedang dihuni; satu booking satu ulasan. */
export async function createReview(customer: AuthUser, input: CreateReviewInput) {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    include: { kost: { select: { name: true, ownerId: true } }, review: { select: { id: true } } },
  });
  if (!booking || booking.customerId !== customer.id) throw notFound("Pemesanan tidak ditemukan");
  if (!REVIEWABLE.includes(booking.status)) {
    throw badRequest("Ulasan hanya dapat diberikan untuk pemesanan yang sedang atau sudah selesai dihuni");
  }
  if (booking.review) throw conflict("Pemesanan ini sudah memiliki ulasan");

  return prisma.$transaction(async (tx) => {
    const review = await tx.review.create({
      data: {
        bookingId: booking.id,
        kostId: booking.kostId,
        customerId: customer.id,
        rating: input.rating,
        comment: input.comment,
      },
    });
    await notify(
      {
        userId: booking.kost.ownerId,
        type: "REVIEW",
        title: "Ulasan baru",
        message: `${customer.name} memberi ${input.rating}/5 untuk ${booking.kost.name}.`,
        data: { reviewId: review.id, kostId: booking.kostId },
      },
      tx,
    );
    return review;
  });
}

export async function listKostReviews(kostId: string, query: { page: number; limit: number }) {
  const kost = await prisma.kost.findFirst({ where: { id: kostId, deletedAt: null }, select: { id: true } });
  if (!kost) throw notFound("Kost tidak ditemukan");

  const pagination = toPagination(query);
  const where = { kostId, isVisible: true };
  const [items, total, ratings] = await Promise.all([
    prisma.review.findMany({
      where,
      include: { customer: { select: userRefSelect } },
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.review.count({ where }),
    getRatingSummaries([kostId]),
  ]);
  return {
    items,
    meta: buildMeta(pagination, total),
    summary: ratings.get(kostId) ?? { average: 0, count: 0 },
  };
}

async function getReviewWithKost(id: string) {
  const review = await prisma.review.findUnique({
    where: { id },
    include: { kost: { select: { name: true, ownerId: true } } },
  });
  if (!review) throw notFound("Ulasan tidak ditemukan");
  return review;
}

export async function replyToReview(user: AuthUser, id: string, reply: string) {
  const review = await getReviewWithKost(id);
  assertOwnerOrAdmin(user, review.kost.ownerId);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.review.update({ where: { id }, data: { ownerReply: reply, repliedAt: new Date() } });
    await notify(
      {
        userId: review.customerId,
        type: "REVIEW",
        title: "Pemilik membalas ulasan Anda",
        message: `${review.kost.name} membalas ulasan Anda.`,
        data: { reviewId: id },
      },
      tx,
    );
    return updated;
  });
}

/** Admin menyembunyikan / menampilkan ulasan (moderasi). */
export const setReviewVisibility = (id: string, isVisible: boolean) =>
  prisma.review.update({ where: { id }, data: { isVisible } });
