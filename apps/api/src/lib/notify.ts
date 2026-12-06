import { Role, prisma, type NotificationType, type Prisma, type Tx } from "@pondok-hijau/database";

export interface NotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  data?: Prisma.InputJsonValue;
}

type Db = Tx | typeof prisma;

/**
 * Buat notifikasi in-app. Berikan `tx` agar ikut dalam transaksi pemanggil,
 * sehingga notifikasi hanya tersimpan bila transaksi berhasil.
 */
export function notify(input: NotificationInput, db: Db = prisma) {
  return db.notification.create({ data: input });
}

/** Kirim notifikasi yang sama ke semua admin aktif. */
export async function notifyAdmins(input: Omit<NotificationInput, "userId">, db: Db = prisma) {
  const admins = await db.user.findMany({
    where: { role: Role.ADMIN, isActive: true },
    select: { id: true },
  });
  if (admins.length === 0) return;
  await db.notification.createMany({ data: admins.map((admin) => ({ ...input, userId: admin.id })) });
}
