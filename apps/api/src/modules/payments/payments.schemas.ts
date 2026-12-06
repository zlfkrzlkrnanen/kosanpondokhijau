import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";
import { urlSchema } from "../../lib/schemas.ts";

export const submitProofSchema = z.object({ proofUrl: urlSchema });

export const verifyPaymentSchema = z
  .object({
    approve: z.boolean(),
    reason: z.string().trim().min(5).max(500).optional(),
  })
  .refine((body) => body.approve || body.reason, {
    message: "Alasan wajib diisi saat menolak pembayaran",
    path: ["reason"],
  });

export const paymentsListQuery = paginationQuery.extend({
  status: z.enum(["PENDING", "CHALLENGE", "SUCCESS", "FAILED", "EXPIRED", "CANCELLED", "REFUNDED"]).optional(),
  gateway: z.enum(["MIDTRANS", "XENDIT", "DOKU", "MANUAL_TRANSFER"]).optional(),
  /** Hanya transfer manual yang sudah mengunggah bukti dan menunggu verifikasi. */
  awaitingVerification: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

/** Payload notifikasi Midtrans; field lain dibiarkan lewat (disimpan sebagai log). */
export const midtransNotificationSchema = z.looseObject({
  order_id: z.string().min(1),
  status_code: z.string().min(1),
  gross_amount: z.string().min(1),
  signature_key: z.string().min(1),
  transaction_status: z.string().min(1),
});

export type PaymentsListQuery = z.infer<typeof paymentsListQuery>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
