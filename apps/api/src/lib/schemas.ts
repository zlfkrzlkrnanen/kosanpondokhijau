import { z } from "zod";

export const idParam = z.object({ id: z.string().trim().min(1) });

/** "true" / "false" dari query string -> boolean | undefined */
export const boolQuery = z
  .enum(["true", "false"])
  .transform((value) => value === "true")
  .optional();

/** Nominal uang (rupiah) non-negatif. */
export const amountSchema = z.number().nonnegative().max(1_000_000_000_000);

export const urlSchema = z.url().max(2048);

export const dateRangeQuery = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

/** Ubah rentang tanggal query menjadi filter Prisma `{ gte, lte }`. */
export function toDateFilter(range: z.infer<typeof dateRangeQuery>) {
  if (!range.from && !range.to) return undefined;
  return {
    ...(range.from ? { gte: range.from } : {}),
    ...(range.to ? { lte: range.to } : {}),
  };
}
