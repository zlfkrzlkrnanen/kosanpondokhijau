import { Router } from "express";
import { ok } from "../../lib/response.ts";
import { paginationQuery } from "../../lib/pagination.ts";
import { authenticate, currentUser, customerOnly } from "../../middleware/auth.ts";
import { z } from "zod";
import * as favoritesService from "./favorites.service.ts";

export const favoritesRouter = Router();

favoritesRouter.use(authenticate, customerOnly);

const kostParam = z.object({ kostId: z.string().min(1) });

favoritesRouter.get("/", async (req, res) => {
  const { items, meta } = await favoritesService.listFavorites(currentUser(req), paginationQuery.parse(req.query));
  ok(res, items, { meta });
});

favoritesRouter.put("/:kostId", async (req, res) => {
  await favoritesService.addFavorite(currentUser(req), kostParam.parse(req.params).kostId);
  ok(res, undefined, { message: "Ditambahkan ke favorit" });
});

favoritesRouter.delete("/:kostId", async (req, res) => {
  await favoritesService.removeFavorite(currentUser(req), kostParam.parse(req.params).kostId);
  ok(res, undefined, { message: "Dihapus dari favorit" });
});
