import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { authenticate, currentUser, ownerOnly } from "../../middleware/auth.ts";
import { createRoomSchema, roomsListQuery, updateRoomSchema } from "./rooms.schemas.ts";
import * as roomsService from "./rooms.service.ts";

/** Dipasang di `/kosts/:kostId/rooms`. */
export const kostRoomsRouter = Router({ mergeParams: true });

kostRoomsRouter.use(authenticate, ownerOnly);

const kostIdParam = (params: unknown) => (params as { kostId: string }).kostId;

kostRoomsRouter.get("/", async (req, res) => {
  const { items, meta } = await roomsService.listRooms(
    currentUser(req),
    kostIdParam(req.params),
    roomsListQuery.parse(req.query),
  );
  ok(res, items, { meta });
});

kostRoomsRouter.post("/", async (req, res) => {
  const room = await roomsService.createRoom(
    currentUser(req),
    kostIdParam(req.params),
    createRoomSchema.parse(req.body),
  );
  audit(req, { action: "ROOM_CREATED", entity: "Room", entityId: room.id });
  created(res, room, "Kamar berhasil dibuat");
});

/** Dipasang di `/rooms`. */
export const roomsRouter = Router();

roomsRouter.use(authenticate, ownerOnly);

roomsRouter.patch("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const room = await roomsService.updateRoom(currentUser(req), id, updateRoomSchema.parse(req.body));
  audit(req, { action: "ROOM_UPDATED", entity: "Room", entityId: id });
  ok(res, room, { message: "Kamar berhasil diperbarui" });
});

roomsRouter.delete("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  await roomsService.deleteRoom(currentUser(req), id);
  audit(req, { action: "ROOM_DELETED", entity: "Room", entityId: id });
  ok(res, undefined, { message: "Kamar berhasil dihapus" });
});
