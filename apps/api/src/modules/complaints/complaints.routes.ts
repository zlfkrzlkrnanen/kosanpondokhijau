import { Router } from "express";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { authenticate, currentUser, customerOnly, ownerOnly } from "../../middleware/auth.ts";
import {
  complaintsListQuery,
  createComplaintSchema,
  respondComplaintSchema,
} from "./complaints.schemas.ts";
import * as complaintsService from "./complaints.service.ts";

export const complaintsRouter = Router();

complaintsRouter.use(authenticate);

complaintsRouter.post("/", customerOnly, async (req, res) => {
  const complaint = await complaintsService.createComplaint(currentUser(req), createComplaintSchema.parse(req.body));
  created(res, complaint, "Keluhan berhasil dikirim");
});

complaintsRouter.get("/", async (req, res) => {
  const { items, meta } = await complaintsService.listComplaints(currentUser(req), complaintsListQuery.parse(req.query));
  ok(res, items, { meta });
});

complaintsRouter.get("/:id", async (req, res) => {
  ok(res, await complaintsService.getComplaint(currentUser(req), idParam.parse(req.params).id));
});

complaintsRouter.patch("/:id", ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const complaint = await complaintsService.respondToComplaint(
    currentUser(req),
    id,
    respondComplaintSchema.parse(req.body),
  );
  ok(res, complaint, { message: "Tanggapan tersimpan" });
});

complaintsRouter.post("/:id/close", customerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  ok(res, await complaintsService.closeComplaint(currentUser(req), id), { message: "Keluhan ditutup" });
});
