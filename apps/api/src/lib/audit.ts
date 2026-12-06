import type { Request } from "express";
import { prisma, type Prisma } from "@pondok-hijau/database";

export interface AuditEntry {
  /** Contoh: `KOST_APPROVED`, `PAYOUT_PAID`. */
  action: string;
  /** Contoh: `Kost`, `Payout`. */
  entity: string;
  entityId?: string;
  metadata?: Prisma.InputJsonValue;
  /** Isi jika `req.user` belum tersedia (mis. saat login). */
  userId?: string;
}

/** Catat audit log tanpa menunda response (kegagalan hanya di-log). */
export function audit(req: Request, entry: AuditEntry): void {
  void prisma.auditLog
    .create({
      data: {
        userId: entry.userId ?? req.user?.id,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId,
        metadata: entry.metadata,
        ipAddress: req.ip,
      },
    })
    .catch((err: unknown) => console.error("Gagal mencatat audit log:", err));
}
