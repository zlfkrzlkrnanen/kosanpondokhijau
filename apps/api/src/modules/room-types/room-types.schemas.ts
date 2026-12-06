import { z } from "zod";
import { amountSchema } from "../../lib/schemas.ts";

const rentPeriod = z.enum(["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "SEMIANNUAL", "YEARLY"]);

export const priceSchema = z.object({
  period: rentPeriod,
  price: amountSchema.positive(),
  isActive: z.boolean().default(true),
});

export const setPricesSchema = z.object({
  prices: z
    .array(priceSchema)
    .min(1)
    .refine((prices) => new Set(prices.map((p) => p.period)).size === prices.length, {
      message: "Periode harga tidak boleh duplikat",
    }),
});

export const createRoomTypeSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).nullish(),
  sizeM2: z.number().positive().max(9999).nullish(),
  capacity: z.number().int().min(1).max(10).default(1),
  depositAmount: amountSchema.default(0),
  isActive: z.boolean().default(true),
  prices: z.array(priceSchema).default([]),
});

export const updateRoomTypeSchema = createRoomTypeSchema.omit({ prices: true }).partial();

export const availableRoomsQuery = z.object({
  checkInDate: z.coerce.date(),
  period: rentPeriod.default("MONTHLY"),
  durationCount: z.coerce.number().int().min(1).max(60).default(1),
});

export type CreateRoomTypeInput = z.infer<typeof createRoomTypeSchema>;
export type UpdateRoomTypeInput = z.infer<typeof updateRoomTypeSchema>;
export type PriceInput = z.infer<typeof priceSchema>;
export type AvailableRoomsQuery = z.infer<typeof availableRoomsQuery>;
