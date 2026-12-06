import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";

const visitStatus = z.enum(["REQUESTED", "APPROVED", "RESCHEDULED", "COMPLETED", "CANCELLED"]);

export const createVisitSchema = z.object({
  kostId: z.string().min(1),
  scheduledAt: z.coerce.date().refine((date) => date > new Date(), "Jadwal harus di masa depan"),
  notes: z.string().trim().max(500).nullish(),
});

export const updateVisitSchema = z.object({
  status: visitStatus.exclude(["REQUESTED"]),
  /** Wajib saat status RESCHEDULED. */
  scheduledAt: z.coerce.date().optional(),
  ownerNotes: z.string().trim().max(500).optional(),
});

export const visitsListQuery = paginationQuery.extend({
  status: visitStatus.optional(),
  kostId: z.string().min(1).optional(),
});

export type CreateVisitInput = z.infer<typeof createVisitSchema>;
export type UpdateVisitInput = z.infer<typeof updateVisitSchema>;
export type VisitsListQuery = z.infer<typeof visitsListQuery>;
