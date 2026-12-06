import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import type { Role } from "@pondok-hijau/database";
import { config } from "../config/env.ts";

const BCRYPT_ROUNDS = 10;

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_ROUNDS);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

export const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
export const sha512 = (value: string) => crypto.createHash("sha512").update(value).digest("hex");
export const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString("hex");

/** Perbandingan string yang tahan timing attack. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export interface AccessTokenPayload {
  sub: string;
  role: Role;
}

export function signAccessToken(user: { id: string; role: Role }): string {
  return jwt.sign({ role: user.role }, config.jwt.secret, {
    subject: user.id,
    expiresIn: config.jwt.accessExpiresIn as SignOptions["expiresIn"],
  });
}

/** Melempar error jika token tidak valid / kedaluwarsa. */
export function verifyAccessToken(token: string): AccessTokenPayload {
  const payload = jwt.verify(token, config.jwt.secret);
  if (typeof payload === "string" || !payload.sub) throw new Error("Payload token tidak valid");
  return { sub: payload.sub, role: payload.role as Role };
}
