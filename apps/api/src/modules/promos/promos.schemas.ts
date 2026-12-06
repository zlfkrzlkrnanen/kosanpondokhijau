import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";
import { amountSchema, boolQuery } from "../../lib/schemas.ts";

const promoBase = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,30}$/, "Kode promo 3-30 karakter (huruf, angka, - atau _)"),
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().max(1000).nullish(),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: amountSchema.positive(),
  maxDiscount: amountSchema.positive().nullish(),
  minAmount: amountSchema.nullish(),
  quota: z.number().int().positive().nullish(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  isActive: z.boolean().default(true),
});

export const createPromoSchema = promoBase
  .refine((p) => p.endsAt > p.startsAt, { message: "endsAt harus setelah startsAt", path: ["endsAt"] })
  .refine((p) => p.discountType !== "PERCENTAGE" || p.discountValue <= 100, {
    message: "Diskon persen maksimal 100",
    path: ["discountValue"],
  });

export const updatePromoSchema = promoBase.omit({ code: true }).partial();

export const validatePromoSchema = z.object({
  code: z.string().trim().toUpperCase().min(1),
  amount: amountSchema.positive(),
});

export const promosListQuery = paginationQuery.extend({
  q: z.string().trim().min(1).optional(),
  isActive: boolQuery,
});

export type CreatePromoInput = z.infer<typeof createPromoSchema>;
export type UpdatePromoInput = z.infer<typeof updatePromoSchema>;
export type PromosListQuery = z.infer<typeof promosListQuery>;
