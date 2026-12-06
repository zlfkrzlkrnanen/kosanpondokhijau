import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const here = path.dirname(fileURLToPath(import.meta.url));
// .env di root monorepo, lalu fallback ke .env lokal apps/api
dotenv.config({ path: path.resolve(here, "../../../../.env"), quiet: true });
dotenv.config({ path: path.resolve(here, "../../.env"), quiet: true });

const DEV_JWT_SECRET = "dev-secret-ganti-di-production-0123456789";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL wajib diisi"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET minimal 32 karakter").default(DEV_JWT_SECRET),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(30),
  MIDTRANS_SERVER_KEY: z.string().default(""),
  MIDTRANS_IS_PRODUCTION: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Konfigurasi environment tidak valid:");
  for (const issue of parsed.error.issues) {
    console.error(` - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

const env = parsed.data;
const isProd = env.NODE_ENV === "production";

if (isProd && env.JWT_SECRET === DEV_JWT_SECRET) {
  console.error("JWT_SECRET wajib diatur di production");
  process.exit(1);
}

export const config = {
  env: env.NODE_ENV,
  isProd,
  port: env.PORT,
  corsOrigins: env.CORS_ORIGIN.split(",").map((origin) => origin.trim()),
  jwt: { secret: env.JWT_SECRET, accessExpiresIn: env.JWT_ACCESS_EXPIRES_IN },
  refreshTokenDays: env.REFRESH_TOKEN_DAYS,
  midtrans: {
    serverKey: env.MIDTRANS_SERVER_KEY,
    isProduction: env.MIDTRANS_IS_PRODUCTION,
  },
} as const;
