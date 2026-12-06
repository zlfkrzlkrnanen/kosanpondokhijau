import { Router } from "express";
import { prisma, type Prisma } from "@pondok-hijau/database";
import { z } from "zod";
import { buildMeta, paginationQuery, toPagination } from "../../lib/pagination.ts";
import { ok } from "../../lib/response.ts";
import { dateRangeQuery, toDateFilter } from "../../lib/schemas.ts";
import { adminOnly, authenticate } from "../../middleware/auth.ts";

export const auditLogsRouter = Router();

auditLogsRouter.use(authenticate, adminOnly);

const listQuery = paginationQuery.extend(dateRangeQuery.shape).extend({
  entity: z.string().trim().min(1).optional(),
  entityId: z.string().trim().min(1).optional(),
  action: z.string().trim().min(1).optional(),
  userId: z.string().trim().min(1).optional(),
});

auditLogsRouter.get("/", async (req, res) => {
  const query = listQuery.parse(req.query);
  const pagination = toPagination(query);
  const where: Prisma.AuditLogWhereInput = {
    entity: query.entity,
    entityId: query.entityId,
    action: query.action,
    userId: query.userId,
    createdAt: toDateFilter(query),
  };
  const [items, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { id: true, name: true, role: true } } },
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.auditLog.count({ where }),
  ]);
  ok(res, items, { meta: buildMeta(pagination, total) });
});
