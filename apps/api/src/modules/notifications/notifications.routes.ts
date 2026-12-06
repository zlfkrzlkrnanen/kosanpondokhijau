import { Router } from "express";
import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";
import { ok } from "../../lib/response.ts";
import { boolQuery, idParam } from "../../lib/schemas.ts";
import { authenticate, currentUser } from "../../middleware/auth.ts";
import * as notificationsService from "./notifications.service.ts";

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

const listQuery = paginationQuery.extend({ isRead: boolQuery });

notificationsRouter.get("/", async (req, res) => {
  const { items, meta, unread } = await notificationsService.listNotifications(
    currentUser(req),
    listQuery.parse(req.query),
  );
  res.json({ success: true, meta, unread, data: items });
});

notificationsRouter.get("/unread-count", async (req, res) => {
  ok(res, { unread: await notificationsService.countUnread(currentUser(req)) });
});

notificationsRouter.post("/read-all", async (req, res) => {
  const updated = await notificationsService.markAllRead(currentUser(req));
  ok(res, { updated });
});

notificationsRouter.post("/:id/read", async (req, res) => {
  await notificationsService.markRead(currentUser(req), idParam.parse(req.params).id);
  ok(res, undefined, { message: "Notifikasi ditandai sudah dibaca" });
});

export type NotificationsListQuery = z.infer<typeof listQuery>;
