import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { adminOnly, authenticate } from "../../middleware/auth.ts";
import {
  createFacilitySchema,
  facilitiesListQuery,
  updateFacilitySchema,
} from "./facilities.schemas.ts";
import * as facilitiesService from "./facilities.service.ts";

export const facilitiesRouter = Router();

facilitiesRouter.get("/", async (req, res) => {
  ok(res, await facilitiesService.listFacilities(facilitiesListQuery.parse(req.query)));
});

facilitiesRouter.post("/", authenticate, adminOnly, async (req, res) => {
  const facility = await facilitiesService.createFacility(createFacilitySchema.parse(req.body));
  audit(req, { action: "FACILITY_CREATED", entity: "Facility", entityId: facility.id });
  created(res, facility, "Fasilitas berhasil dibuat");
});

facilitiesRouter.patch("/:id", authenticate, adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const facility = await facilitiesService.updateFacility(id, updateFacilitySchema.parse(req.body));
  audit(req, { action: "FACILITY_UPDATED", entity: "Facility", entityId: id });
  ok(res, facility, { message: "Fasilitas berhasil diperbarui" });
});

facilitiesRouter.delete("/:id", authenticate, adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  await facilitiesService.deleteFacility(id);
  audit(req, { action: "FACILITY_DELETED", entity: "Facility", entityId: id });
  ok(res, undefined, { message: "Fasilitas berhasil dihapus" });
});
