import { Router } from "express";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { authenticate, currentUser, customerOnly } from "../../middleware/auth.ts";
import { createVisitSchema, updateVisitSchema, visitsListQuery } from "./visits.schemas.ts";
import * as visitsService from "./visits.service.ts";

export const visitsRouter = Router();

visitsRouter.use(authenticate);

visitsRouter.post("/", customerOnly, async (req, res) => {
  const visit = await visitsService.createVisit(currentUser(req), createVisitSchema.parse(req.body));
  created(res, visit, "Permintaan survei dikirim");
});

visitsRouter.get("/", async (req, res) => {
  const { items, meta } = await visitsService.listVisits(currentUser(req), visitsListQuery.parse(req.query));
  ok(res, items, { meta });
});

visitsRouter.patch("/:id", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const visit = await visitsService.updateVisit(currentUser(req), id, updateVisitSchema.parse(req.body));
  ok(res, visit, { message: "Status survei diperbarui" });
});
