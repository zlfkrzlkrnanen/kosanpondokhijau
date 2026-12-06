import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import type { Prisma } from "../generated/prisma/client.ts";

// .env di root monorepo, fallback ke .env lokal package
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, "../../../.env"), quiet: true });
dotenv.config({ path: path.resolve(here, "../.env"), quiet: true });

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });

// Singleton agar tidak membuat banyak koneksi saat hot reload (tsx watch)
const globalForPrisma = globalThis as unknown as { __prisma?: PrismaClient };
export const prisma = globalForPrisma.__prisma ?? new PrismaClient({ adapter });
if (process.env.NODE_ENV !== "production") globalForPrisma.__prisma = prisma;

export type Tx = Prisma.TransactionClient;

// Export eksplisit supaya `Prisma` (nilai, bukan hanya tipe) pasti tersedia
export { Prisma, PrismaClient } from "../generated/prisma/client.ts";
// Seluruh enum dan tipe model
export * from "../generated/prisma/client.ts";