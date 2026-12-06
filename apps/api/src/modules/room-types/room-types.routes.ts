import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { authenticate, currentUser, optionalAuth, ownerOnly } from "../../middleware/auth.ts";
import { imageParams, imageSchema, setFacilitiesSchema } from "../kosts/kosts.schemas.ts";
import {
  availableRoomsQuery,
  createRoomTypeSchema,
  setPricesSchema,
  updateRoomTypeSchema,
} from "./room-types.schemas.ts";
import * as roomTypesService from "./room-types.service.ts";

/** Dipasang di `/kosts/:kostId/room-types`. */
export const kostRoomTypesRouter = Router({ mergeParams: true });

const kostIdParam = (params: unknown) => {
  const { kostId } = params as { kostId: string };
  return kostId;
};

kostRoomTypesRouter.get("/", optionalAuth, async (req, res) => {
  ok(res, await roomTypesService.listRoomTypes(kostIdParam(req.params), req.user));
});

kostRoomTypesRouter.post("/", authenticate, ownerOnly, async (req, res) => {
  const kostId = kostIdParam(req.params);
  const roomType = await roomTypesService.createRoomType(
    currentUser(req),
    kostId,
    createRoomTypeSchema.parse(req.body),
  );
  audit(req, { action: "ROOM_TYPE_CREATED", entity: "RoomType", entityId: roomType.id });
  created(res, roomType, "Tipe kamar berhasil dibuat");
});

/** Dipasang di `/room-types`. */
export const roomTypesRouter = Router();

roomTypesRouter.get("/:id", optionalAuth, async (req, res) => {
  ok(res, await roomTypesService.getRoomType(idParam.parse(req.params).id, req.user));
});

roomTypesRouter.get("/:id/available-rooms", async (req, res) => {
  const { id } = idParam.parse(req.params);
  ok(res, await roomTypesService.listAvailableRooms(id, availableRoomsQuery.parse(req.query)));
});

roomTypesRouter.patch("/:id", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const roomType = await roomTypesService.updateRoomType(
    currentUser(req),
    id,
    updateRoomTypeSchema.parse(req.body),
  );
  audit(req, { action: "ROOM_TYPE_UPDATED", entity: "RoomType", entityId: id });
  ok(res, roomType, { message: "Tipe kamar berhasil diperbarui" });
});

roomTypesRouter.delete("/:id", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  await roomTypesService.deleteRoomType(currentUser(req), id);
  audit(req, { action: "ROOM_TYPE_DELETED", entity: "RoomType", entityId: id });
  ok(res, undefined, { message: "Tipe kamar berhasil dihapus" });
});

roomTypesRouter.put("/:id/prices", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { prices } = setPricesSchema.parse(req.body);
  ok(res, await roomTypesService.setPrices(currentUser(req), id, prices));
});

roomTypesRouter.put("/:id/facilities", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { facilityIds } = setFacilitiesSchema.parse(req.body);
  ok(res, await roomTypesService.setFacilities(currentUser(req), id, facilityIds));
});

roomTypesRouter.post("/:id/images", authenticate, ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  created(res, await roomTypesService.addImage(currentUser(req), id, imageSchema.parse(req.body)));
});

roomTypesRouter.delete("/:id/images/:imageId", authenticate, ownerOnly, async (req, res) => {
  const { id, imageId } = imageParams.parse(req.params);
  await roomTypesService.deleteImage(currentUser(req), id, imageId);
  ok(res, undefined, { message: "Foto berhasil dihapus" });
});
