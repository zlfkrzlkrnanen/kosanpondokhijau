import { Router } from "express";
import { Role } from "@pondok-hijau/database";
import type { MidtransNotification } from "../../integrations/midtrans.ts";
import { audit } from "../../lib/audit.ts";
import { ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { adminOnly, authenticate, authorize, currentUser, customerOnly } from "../../middleware/auth.ts";
import {
  midtransNotificationSchema,
  paymentsListQuery,
  submitProofSchema,
  verifyPaymentSchema,
} from "./payments.schemas.ts";
import * as paymentsService from "./payments.service.ts";

export const paymentsRouter = Router();

paymentsRouter.use(authenticate);

paymentsRouter.get("/", adminOnly, async (req, res) => {
  const { items, meta } = await paymentsService.listPayments(paymentsListQuery.parse(req.query));
  ok(res, items, { meta });
});

paymentsRouter.get("/:id", authorize(Role.CUSTOMER, Role.ADMIN), async (req, res) => {
  ok(res, await paymentsService.getPayment(currentUser(req), idParam.parse(req.params).id));
});

// Customer mengunggah bukti transfer manual
paymentsRouter.post("/:id/proof", customerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { proofUrl } = submitProofSchema.parse(req.body);
  const payment = await paymentsService.submitProof(currentUser(req), id, proofUrl);
  audit(req, { action: "PAYMENT_PROOF_SUBMITTED", entity: "Payment", entityId: id });
  ok(res, payment, { message: "Bukti transfer dikirim, menunggu verifikasi admin" });
});

// Admin memverifikasi transfer manual
paymentsRouter.post("/:id/verify", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const input = verifyPaymentSchema.parse(req.body);
  const payment = await paymentsService.verifyManualPayment(currentUser(req), id, input);
  audit(req, {
    action: input.approve ? "PAYMENT_VERIFIED" : "PAYMENT_REJECTED",
    entity: "Payment",
    entityId: id,
  });
  ok(res, payment, { message: input.approve ? "Pembayaran diverifikasi" : "Pembayaran ditolak" });
});

/** Endpoint publik untuk notifikasi gateway; keamanan lewat verifikasi signature. */
export const webhooksRouter = Router();

webhooksRouter.post("/midtrans", async (req, res) => {
  const payload = midtransNotificationSchema.parse(req.body) as MidtransNotification;
  await paymentsService.handleMidtransNotification(payload);
  ok(res, undefined, { message: "OK" });
});
