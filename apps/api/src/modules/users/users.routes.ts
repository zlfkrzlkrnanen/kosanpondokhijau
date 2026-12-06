import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { adminOnly, authenticate, currentUser } from "../../middleware/auth.ts";
import {
  setStatusSchema,
  updateMeSchema,
  usersListQuery,
  verifyOwnerSchema,
} from "./users.schemas.ts";
import * as usersService from "./users.service.ts";

export const usersRouter = Router();

usersRouter.use(authenticate);

// --- Profil sendiri (harus sebelum "/:id") ---
usersRouter.get("/me", async (req, res) => {
  ok(res, await usersService.getUser(currentUser(req).id));
});

usersRouter.put("/me", async (req, res) => {
  const user = await usersService.updateMe(currentUser(req), updateMeSchema.parse(req.body));
  ok(res, user, { message: "Profil berhasil diperbarui" });
});

// --- Manajemen user (admin) ---
usersRouter.get("/", adminOnly, async (req, res) => {
  const { items, meta } = await usersService.listUsers(usersListQuery.parse(req.query));
  ok(res, items, { meta });
});

usersRouter.get("/:id", adminOnly, async (req, res) => {
  ok(res, await usersService.getUser(idParam.parse(req.params).id));
});

usersRouter.patch("/:id/status", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { isActive } = setStatusSchema.parse(req.body);
  const user = await usersService.setUserActive(currentUser(req), id, isActive);
  audit(req, { action: isActive ? "USER_ACTIVATED" : "USER_DEACTIVATED", entity: "User", entityId: id });
  ok(res, user);
});

usersRouter.patch("/:id/verify-owner", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { isVerified } = verifyOwnerSchema.parse(req.body);
  const profile = await usersService.setOwnerVerified(id, isVerified);
  audit(req, { action: isVerified ? "OWNER_VERIFIED" : "OWNER_UNVERIFIED", entity: "OwnerProfile", entityId: profile.id });
  ok(res, profile);
});
