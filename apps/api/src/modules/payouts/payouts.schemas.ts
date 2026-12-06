import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";
import { urlSchema } from "../../lib/schemas.ts";

export const generatePayoutSchema = z
  .object({
    ownerId: z.string().min(1),
    periodStart: z.coerce.date(),
    periodEnd: z.coerce.date(),
  })
  .refine((body) => body.periodEnd > body.periodStart, {
    message: "periodEnd harus setelah periodStart",
    path: ["periodEnd"],
  });

export const markPaidSchema = z.object({
  proofUrl: urlSchema.optional(),
  notes: z.string().trim().max(500).optional(),
});

export const markFailedSchema = z.object({ notes: z.string().trim().min(5).max(500) });

export const payoutsListQuery = paginationQuery.extend({
  status: z.enum(["PENDING", "PROCESSING", "PAID", "FAILED"]).optional(),
  ownerId: z.string().min(1).optional(),
});

export type GeneratePayoutInput = z.infer<typeof generatePayoutSchema>;
export type MarkPaidInput = z.infer<typeof markPaidSchema>;
export type PayoutsListQuery = z.infer<typeof payoutsListQuery>;
