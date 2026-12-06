import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";

export const createReviewSchema = z.object({
  bookingId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).nullish(),
});

export const replyReviewSchema = z.object({ reply: z.string().trim().min(2).max(1000) });
export const visibilitySchema = z.object({ isVisible: z.boolean() });

export const reviewsListQuery = paginationQuery;

export type CreateReviewInput = z.infer<typeof createReviewSchema>;
