import { Router } from "express";
import { Role } from "@pondok-hijau/database";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import {
  adminOnly,
  authenticate,
  authorize,
  currentUser,
  optionalAuth,
  ownerOnly,
} from "../../middleware/auth.ts";
import {
  createKostSchema,
  imageParams,
  imageSchema,
  kostListQuery,
  manageKostListQuery,
  rejectKostSchema,
  setFacilitiesSchema,
  updateKostSchema,
} from "./kosts.schemas.ts";
import * as kostsService from "./kosts.service.ts";

export const kostsRouter = Router();

// --- Publik ---
kostsRouter.get("/", async (req, res) => {
  const { items, meta } = await kostsService.listPublicKosts(kostListQuery.parse(req.query));
  ok(res, items, { meta });
});

// --- Pengelolaan (harus sebelum "/:id") ---
kostsRouter.get("/manage", authenticate, ownerOnly, async (req, res) => {
  const { items, meta } = await kostsService.listManagedKosts(
    currentUser(req),
    manageKostListQuery.parse(req.query),
  );
  ok(res, items, { meta });
});

kostsRouter.post("/", authenticate, authorize(Role.OWNER), async (req, res) => {
  const kost = await kostsService.createKost(currentUser(req), createKostSchema.parse(req.body));
  audit(req, { action: "KOST_CREATED", entity: "Kost", entityId: kost.id });
  created(res, kost, "Kost berhasil dibuat sebagai draft");
});

// Detail publik (id atau slug); pemilik/admin dapat melihat kost non-aktif
kostsRouter.get("/:id", optionalAuth, async (req, res) => {
  ok(res, await kostsService.getKostDetail(idParam.parse(req.params).id, req.user));
});

kostsRouter.patch("/:id", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const kost = await kostsService.updateKost(currentUser(req), id, updateKostSchema.parse(req.body));
  audit(req, { action: "KOST_UPDATED", entity: "Kost", entityId: id });
  ok(res, kost, { message: "Kost berhasil diperbarui" });
});

kostsRouter.delete("/:id", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  await kostsService.deleteKost(currentUser(req), id);
  audit(req, { action: "KOST_DELETED", entity: "Kost", entityId: id });
  ok(res, undefined, { message: "Kost berhasil dihapus" });
});

kostsRouter.post("/:id/submit", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const kost = await kostsService.submitForReview(currentUser(req), id);
  audit(req, { action: "KOST_SUBMITTED", entity: "Kost", entityId: id });
  ok(res, kost, { message: "Kost diajukan untuk ditinjau" });
});

// --- Foto & fasilitas ---
kostsRouter.post("/:id/images", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  created(res, await kostsService.addImage(currentUser(req), id, imageSchema.parse(req.body)));
});

kostsRouter.delete("/:id/images/:imageId", authenticate, ownerOnly, async (req, res) => {
  const { id, imageId } = imageParams.parse(req.params);
  await kostsService.deleteImage(currentUser(req), id, imageId);
  ok(res, undefined, { message: "Foto berhasil dihapus" });
});

kostsRouter.put("/:id/facilities", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { facilityIds } = setFacilitiesSchema.parse(req.body);
  ok(res, await kostsService.setFacilities(currentUser(req), id, facilityIds));
});

// --- Review admin ---
kostsRouter.post("/:id/approve", authenticate, adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const kost = await kostsService.transitionKost("approve", id);
  audit(req, { action: "KOST_APPROVED", entity: "Kost", entityId: id });
  ok(res, kost, { message: "Kost disetujui" });
});

kostsRouter.post("/:id/reject", authenticate, adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = rejectKostSchema.parse(req.body);
  const kost = await kostsService.transitionKost("reject", id, reason);
  audit(req, { action: "KOST_REJECTED", entity: "Kost", entityId: id, metadata: { reason } });
  ok(res, kost, { message: "Kost ditolak" });
});

kostsRouter.post("/:id/suspend", authenticate, adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = rejectKostSchema.parse(req.body);
  const kost = await kostsService.transitionKost("suspend", id, reason);
  audit(req, { action: "KOST_SUSPENDED", entity: "Kost", entityId: id, metadata: { reason } });
  ok(res, kost, { message: "Kost ditangguhkan" });
});

kostsRouter.post("/:id/reactivate", authenticate, adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const kost = await kostsService.transitionKost("reactivate", id);
  audit(req, { action: "KOST_REACTIVATED", entity: "Kost", entityId: id });
  ok(res, kost, { message: "Kost diaktifkan kembali" });
});
