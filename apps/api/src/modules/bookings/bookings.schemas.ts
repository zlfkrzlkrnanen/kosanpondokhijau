import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";

const rentPeriod = z.enum(["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "SEMIANNUAL", "YEARLY"]);
const bookingStatus = z.enum([
  "PENDING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
  "EXPIRED",
]);

export const createBookingSchema = z.object({
  roomId: z.string().min(1),
  period: rentPeriod.default("MONTHLY"),
  durationCount: z.number().int().min(1).max(60).default(1),
  checkInDate: z.coerce.date(),
  occupantCount: z.number().int().min(1).max(10).default(1),
  promoCode: z.string().trim().toUpperCase().min(1).optional(),
  notes: z.string().trim().max(1000).nullish(),
});

export const extendBookingSchema = z.object({
  period: rentPeriod.optional(),
  durationCount: z.number().int().min(1).max(60).default(1),
});

export const reasonSchema = z.object({ reason: z.string().trim().min(5).max(1000) });

export const bookingsListQuery = paginationQuery.extend({
  status: bookingStatus.optional(),
  kostId: z.string().min(1).optional(),
  q: z.string().trim().min(1).optional(),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type ExtendBookingInput = z.infer<typeof extendBookingSchema>;
export type BookingsListQuery = z.infer<typeof bookingsListQuery>;
