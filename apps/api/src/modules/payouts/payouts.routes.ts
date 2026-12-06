import { Router } from "express";
import { Role } from "@pondok-hijau/database";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { adminOnly, authenticate, authorize, currentUser } from "../../middleware/auth.ts";
import {
  generatePayoutSchema,
  markFailedSchema,
  markPaidSchema,
  payoutsListQuery,
} from "./payouts.schemas.ts";
import * as payoutsService from "./payouts.service.ts";

export const payoutsRouter = Router();

payoutsRouter.use(authenticate);

// Pemilik melihat payout miliknya, admin melihat semua
payoutsRouter.get("/", authorize(Role.OWNER, Role.ADMIN), async (req, res) => {
  const { items, meta } = await payoutsService.listPayouts(currentUser(req), payoutsListQuery.parse(req.query));
  ok(res, items, { meta });
});

payoutsRouter.get("/:id", authorize(Role.OWNER, Role.ADMIN), async (req, res) => {
  ok(res, await payoutsService.getPayout(currentUser(req), idParam.parse(req.params).id));
});

payoutsRouter.post("/", adminOnly, async (req, res) => {
  const payout = await payoutsService.generatePayout(currentUser(req), generatePayoutSchema.parse(req.body));
  audit(req, { action: "PAYOUT_CREATED", entity: "Payout", entityId: payout.id });
  created(res, payout, "Payout berhasil dibuat");
});

payoutsRouter.post("/:id/process", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const payout = await payoutsService.startPayoutProcessing(currentUser(req), id);
  audit(req, { action: "PAYOUT_PROCESSING", entity: "Payout", entityId: id });
  ok(res, payout, { message: "Payout sedang diproses" });
});

payoutsRouter.post("/:id/pay", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const payout = await payoutsService.markPayoutPaid(currentUser(req), id, markPaidSchema.parse(req.body));
  audit(req, { action: "PAYOUT_PAID", entity: "Payout", entityId: id });
  ok(res, payout, { message: "Payout ditandai sudah dibayar" });
});

payoutsRouter.post("/:id/fail", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { notes } = markFailedSchema.parse(req.body);
  const payout = await payoutsService.markPayoutFailed(currentUser(req), id, notes);
  audit(req, { action: "PAYOUT_FAILED", entity: "Payout", entityId: id, metadata: { notes } });
  ok(res, payout, { message: "Payout ditandai gagal" });
});
