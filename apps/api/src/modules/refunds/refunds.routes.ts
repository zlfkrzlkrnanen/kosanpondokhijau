import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { adminOnly, authenticate, authorize, currentUser } from "../../middleware/auth.ts";
import { Role } from "@pondok-hijau/database";
import {
  approveRefundSchema,
  completeRefundSchema,
  refundsListQuery,
  rejectRefundSchema,
} from "./refunds.schemas.ts";
import * as refundsService from "./refunds.service.ts";

export const refundsRouter = Router();

refundsRouter.use(authenticate);

// Customer melihat refund miliknya, admin melihat semua
refundsRouter.get("/", authorize(Role.CUSTOMER, Role.ADMIN), async (req, res) => {
  const { items, meta } = await refundsService.listRefunds(currentUser(req), refundsListQuery.parse(req.query));
  ok(res, items, { meta });
});

refundsRouter.get("/:id", authorize(Role.CUSTOMER, Role.ADMIN), async (req, res) => {
  ok(res, await refundsService.getRefund(currentUser(req), idParam.parse(req.params).id));
});

refundsRouter.post("/:id/approve", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { amount } = approveRefundSchema.parse(req.body);
  const refund = await refundsService.approveRefund(currentUser(req), id, amount);
  audit(req, { action: "REFUND_APPROVED", entity: "Refund", entityId: id });
  ok(res, refund, { message: "Refund disetujui" });
});

refundsRouter.post("/:id/reject", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = rejectRefundSchema.parse(req.body);
  const refund = await refundsService.rejectRefund(currentUser(req), id, reason);
  audit(req, { action: "REFUND_REJECTED", entity: "Refund", entityId: id, metadata: { reason } });
  ok(res, refund, { message: "Refund ditolak" });
});

refundsRouter.post("/:id/process", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const refund = await refundsService.startRefundProcessing(currentUser(req), id);
  audit(req, { action: "REFUND_PROCESSING", entity: "Refund", entityId: id });
  ok(res, refund, { message: "Refund sedang diproses" });
});

refundsRouter.post("/:id/complete", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { gatewayRefundId } = completeRefundSchema.parse(req.body);
  const refund = await refundsService.completeRefund(currentUser(req), id, gatewayRefundId);
  audit(req, { action: "REFUND_COMPLETED", entity: "Refund", entityId: id });
  ok(res, refund, { message: "Refund selesai" });
});
