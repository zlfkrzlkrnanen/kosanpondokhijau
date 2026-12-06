import { Router } from "express";
import { prisma } from "@pondok-hijau/database";
import { z } from "zod";
import { audit } from "../../lib/audit.ts";
import { badRequest } from "../../lib/errors.ts";
import { ok } from "../../lib/response.ts";
import { getSettingsMap, isSettingKey, type SettingKey } from "../../lib/settings.ts";
import { adminOnly, authenticate } from "../../middleware/auth.ts";

export const settingsRouter = Router();

settingsRouter.use(authenticate, adminOnly);

const keyParam = z.object({ key: z.string().min(1) });

/** Validasi nilai per key: semuanya angka non-negatif; persen maksimal 100, menit minimal 1. */
const VALUE_SCHEMAS: Record<SettingKey, z.ZodType<number>> = {
  platform_fee_percent: z.number().min(0).max(100),
  admin_fee_amount: z.number().min(0),
  payment_expiry_minutes: z.number().int().min(1).max(60 * 24 * 7),
};

settingsRouter.get("/", async (_req, res) => {
  ok(res, await getSettingsMap());
});

settingsRouter.put("/:key", async (req, res) => {
  const { key } = keyParam.parse(req.params);
  if (!isSettingKey(key)) throw badRequest(`Pengaturan "${key}" tidak dikenal`);

  const { value } = z.object({ value: z.coerce.number() }).parse(req.body);
  const parsed = VALUE_SCHEMAS[key].parse(value);

  const setting = await prisma.setting.upsert({
    where: { key },
    create: { key, value: String(parsed) },
    update: { value: String(parsed) },
  });
  audit(req, { action: "SETTING_UPDATED", entity: "Setting", entityId: key, metadata: { value: parsed } });
  ok(res, setting, { message: "Pengaturan diperbarui" });
});
