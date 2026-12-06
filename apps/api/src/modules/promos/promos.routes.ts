import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { adminOnly, authenticate, currentUser } from "../../middleware/auth.ts";
import {
  createPromoSchema,
  promosListQuery,
  updatePromoSchema,
  validatePromoSchema,
} from "./promos.schemas.ts";
import * as promosService from "./promos.service.ts";

export const promosRouter = Router();

promosRouter.use(authenticate);

// Cek kode promo sebelum memesan (semua user login)
promosRouter.post("/validate", async (req, res) => {
  const { code, amount } = validatePromoSchema.parse(req.body);
  ok(res, await promosService.previewPromo(code, amount));
});

promosRouter.get("/", adminOnly, async (req, res) => {
  const { items, meta } = await promosService.listPromos(promosListQuery.parse(req.query));
  ok(res, items, { meta });
});

promosRouter.get("/:id", adminOnly, async (req, res) => {
  ok(res, await promosService.getPromo(idParam.parse(req.params).id));
});

promosRouter.post("/", adminOnly, async (req, res) => {
  const promo = await promosService.createPromo(currentUser(req), createPromoSchema.parse(req.body));
  audit(req, { action: "PROMO_CREATED", entity: "Promo", entityId: promo.id });
  created(res, promo, "Promo berhasil dibuat");
});

promosRouter.patch("/:id", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const promo = await promosService.updatePromo(id, updatePromoSchema.parse(req.body));
  audit(req, { action: "PROMO_UPDATED", entity: "Promo", entityId: id });
  ok(res, promo, { message: "Promo berhasil diperbarui" });
});

promosRouter.delete("/:id", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  await promosService.deletePromo(id);
  audit(req, { action: "PROMO_DELETED", entity: "Promo", entityId: id });
  ok(res, undefined, { message: "Promo berhasil dihapus" });
});
