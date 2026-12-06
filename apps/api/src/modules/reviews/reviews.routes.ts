import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { adminOnly, authenticate, currentUser, customerOnly, ownerOnly } from "../../middleware/auth.ts";
import {
  createReviewSchema,
  replyReviewSchema,
  reviewsListQuery,
  visibilitySchema,
} from "./reviews.schemas.ts";
import * as reviewsService from "./reviews.service.ts";

/** Dipasang di `/kosts/:kostId/reviews` (publik). */
export const kostReviewsRouter = Router({ mergeParams: true });

kostReviewsRouter.get("/", async (req, res) => {
  const { kostId } = req.params as { kostId: string };
  const { items, meta, summary } = await reviewsService.listKostReviews(kostId, reviewsListQuery.parse(req.query));
  res.json({ success: true, meta, summary, data: items });
});

/** Dipasang di `/reviews`. */
export const reviewsRouter = Router();

reviewsRouter.use(authenticate);

reviewsRouter.post("/", customerOnly, async (req, res) => {
  const review = await reviewsService.createReview(currentUser(req), createReviewSchema.parse(req.body));
  audit(req, { action: "REVIEW_CREATED", entity: "Review", entityId: review.id });
  created(res, review, "Ulasan berhasil dikirim");
});

reviewsRouter.post("/:id/reply", ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reply } = replyReviewSchema.parse(req.body);
  ok(res, await reviewsService.replyToReview(currentUser(req), id, reply), { message: "Balasan terkirim" });
});

reviewsRouter.patch("/:id/visibility", adminOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { isVisible } = visibilitySchema.parse(req.body);
  const review = await reviewsService.setReviewVisibility(id, isVisible);
  audit(req, { action: isVisible ? "REVIEW_SHOWN" : "REVIEW_HIDDEN", entity: "Review", entityId: id });
  ok(res, review);
});
