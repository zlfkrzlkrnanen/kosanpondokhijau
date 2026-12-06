import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";

const complaintStatus = z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]);

export const createComplaintSchema = z.object({
  bookingId: z.string().min(1),
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(3000),
});

export const respondComplaintSchema = z
  .object({
    status: complaintStatus.exclude(["OPEN", "CLOSED"]).optional(),
    response: z.string().trim().min(2).max(3000).optional(),
  })
  .refine((body) => body.status || body.response, { message: "Isi status atau tanggapan" });

export const complaintsListQuery = paginationQuery.extend({
  status: complaintStatus.optional(),
  kostId: z.string().min(1).optional(),
});

export type CreateComplaintInput = z.infer<typeof createComplaintSchema>;
export type RespondComplaintInput = z.infer<typeof respondComplaintSchema>;
export type ComplaintsListQuery = z.infer<typeof complaintsListQuery>;
