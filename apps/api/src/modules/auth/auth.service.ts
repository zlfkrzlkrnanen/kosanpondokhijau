import { Role, prisma } from "@pondok-hijau/database";
import { config } from "../../config/env.ts";
import { addMinutes } from "../../lib/dates.ts";
import { conflict, forbidden, unauthorized } from "../../lib/errors.ts";
import { userSelect } from "../../lib/selects.ts";
import {
  hashPassword,
  randomToken,
  sha256,
  signAccessToken,
  verifyPassword,
} from "../../lib/security.ts";
import type { ChangePasswordInput, LoginInput, RegisterInput } from "./auth.schemas.ts";

export interface ClientMeta {
  userAgent?: string;
  ipAddress?: string;
}

const MINUTES_PER_DAY = 24 * 60;

/** Buat sesi baru: access token (JWT) + refresh token (acak, disimpan sebagai hash). */
async function issueSession(user: { id: string; role: Role }, meta: ClientMeta) {
  const refreshToken = randomToken();
  await prisma.session.create({
    data: {
      userId: user.id,
      refreshToken: sha256(refreshToken),
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
      expiresAt: addMinutes(new Date(), config.refreshTokenDays * MINUTES_PER_DAY),
    },
  });
  return { accessToken: signAccessToken(user), refreshToken };
}

export async function register(input: RegisterInput, meta: ClientMeta) {
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: input.email }, ...(input.phone ? [{ phone: input.phone }] : [])] },
    select: { email: true },
  });
  if (existing) {
    throw conflict(
      existing.email === input.email ? "Email sudah terdaftar" : "Nomor telepon sudah terdaftar",
    );
  }

  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      phone: input.phone,
      passwordHash: await hashPassword(input.password),
      role: input.role,
      ...(input.role === Role.OWNER ? { ownerProfile: { create: {} } } : { customerProfile: { create: {} } }),
    },
    select: userSelect,
  });

  return { user, ...(await issueSession(user, meta)) };
}

export async function login(input: LoginInput, meta: ClientMeta) {
  const found = await prisma.user.findUnique({ where: { email: input.email } });
  // Pesan sama untuk email salah / password salah agar tidak membocorkan keberadaan akun
  if (!found || !(await verifyPassword(input.password, found.passwordHash))) {
    throw unauthorized("Email atau password salah");
  }
  if (!found.isActive) throw forbidden("Akun Anda dinonaktifkan");

  const user = await prisma.user.update({
    where: { id: found.id },
    data: { lastLoginAt: new Date() },
    select: userSelect,
  });
  return { user, ...(await issueSession(user, meta)) };
}

/**
 * Tukar refresh token dengan pasangan token baru (rotasi).
 * Refresh token yang sudah dipakai lalu dipakai lagi dianggap dicuri:
 * seluruh sesi user dicabut.
 */
export async function refresh(refreshToken: string, meta: ClientMeta) {
  const session = await prisma.session.findUnique({
    where: { refreshToken: sha256(refreshToken) },
    include: { user: { select: { id: true, role: true, isActive: true } } },
  });
  if (!session) throw unauthorized("Refresh token tidak valid");

  if (session.revokedAt) {
    await revokeAllSessions(session.userId);
    throw unauthorized("Refresh token sudah digunakan, silakan login ulang");
  }
  if (session.expiresAt <= new Date()) throw unauthorized("Sesi telah berakhir, silakan login ulang");
  if (!session.user.isActive) throw forbidden("Akun Anda dinonaktifkan");

  await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  return issueSession(session.user, meta);
}

export async function logout(refreshToken: string): Promise<void> {
  await prisma.session.updateMany({
    where: { refreshToken: sha256(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw unauthorized("Password saat ini salah");
  }
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(input.newPassword) },
  });
  await revokeAllSessions(userId);
}
