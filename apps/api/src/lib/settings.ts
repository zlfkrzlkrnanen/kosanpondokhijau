import { prisma, type Tx } from "@pondok-hijau/database";

/** Nilai default pengaturan platform bila belum ada di tabel `settings`. */
export const SETTING_DEFAULTS = {
  platform_fee_percent: "10",
  admin_fee_amount: "0",
  payment_expiry_minutes: "1440",
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

export const isSettingKey = (key: string): key is SettingKey => key in SETTING_DEFAULTS;

export async function getSettingsMap(db: Tx | typeof prisma = prisma) {
  const rows = await db.setting.findMany();
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  return Object.fromEntries(
    Object.entries(SETTING_DEFAULTS).map(([key, fallback]) => [key, stored.get(key) ?? fallback]),
  ) as Record<SettingKey, string>;
}

export interface PlatformSettings {
  platformFeePercent: number;
  adminFeeAmount: number;
  paymentExpiryMinutes: number;
}

export async function getPlatformSettings(db: Tx | typeof prisma = prisma): Promise<PlatformSettings> {
  const map = await getSettingsMap(db);
  return {
    platformFeePercent: Number(map.platform_fee_percent),
    adminFeeAmount: Number(map.admin_fee_amount),
    paymentExpiryMinutes: Number(map.payment_expiry_minutes),
  };
}
