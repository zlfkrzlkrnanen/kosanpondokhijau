import { z } from "zod";
import { amountSchema } from "../../lib/schemas.ts";
import { paginationQuery } from "../../lib/pagination.ts";

export const refundsListQuery = paginationQuery.extend({
  status: z.enum(["REQUESTED", "APPROVED", "PROCESSING", "COMPLETED", "REJECTED"]).optional(),
  bookingId: z.string().min(1).optional(),
});

export const approveRefundSchema = z.object({
  /** Kosongkan untuk refund penuh; isi untuk refund sebagian. */
  amount: amountSchema.positive().optional(),
});

export const rejectRefundSchema = z.object({ reason: z.string().trim().min(5).max(1000) });

export const completeRefundSchema = z.object({
  gatewayRefundId: z.string().trim().max(100).optional(),
});

export type RefundsListQuery = z.infer<typeof refundsListQuery>;
