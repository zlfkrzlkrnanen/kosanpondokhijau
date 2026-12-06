import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";

export const invoicesListQuery = paginationQuery.extend({
  status: z.enum(["UNPAID", "PAID", "EXPIRED", "CANCELLED", "REFUNDED"]).optional(),
  type: z.enum(["BOOKING", "RENEWAL", "DEPOSIT", "PENALTY", "OTHER"]).optional(),
  bookingId: z.string().min(1).optional(),
});

export const createPaymentSchema = z.object({
  gateway: z.enum(["MIDTRANS", "XENDIT", "DOKU", "MANUAL_TRANSFER"]),
});

export type InvoicesListQuery = z.infer<typeof invoicesListQuery>;
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
