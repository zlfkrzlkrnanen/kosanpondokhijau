import { prisma } from "@pondok-hijau/database";
import { notFound } from "../../lib/errors.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import type { AuthUser } from "../../types/express.ts";

export interface NotificationsQuery {
  page: number;
  limit: number;
  isRead?: boolean | undefined;
}

export async function listNotifications(user: AuthUser, query: NotificationsQuery) {
  const pagination = toPagination(query);
  const where = { userId: user.id, isRead: query.isRead };
  const [items, total, unread] = await prisma.$transaction([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
  ]);
  return { items, meta: buildMeta(pagination, total), unread };
}

export const countUnread = (user: AuthUser) =>
  prisma.notification.count({ where: { userId: user.id, isRead: false } });

export async function markRead(user: AuthUser, id: string) {
  const result = await prisma.notification.updateMany({
    where: { id, userId: user.id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  if (result.count === 0) {
    const exists = await prisma.notification.count({ where: { id, userId: user.id } });
    if (exists === 0) throw notFound("Notifikasi tidak ditemukan");
  }
}

export async function markAllRead(user: AuthUser): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { userId: user.id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return result.count;
}
