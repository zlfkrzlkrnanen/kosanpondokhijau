import type { Request, RequestHandler } from "express";
import { Role, prisma } from "@pondok-hijau/database";
import { forbidden, unauthorized } from "../lib/errors.ts";
import { verifyAccessToken } from "../lib/security.ts";
import type { AuthUser } from "../types/express.ts";

const BEARER = /^Bearer\s+(.+)$/i;

async function resolveUser(req: Request): Promise<AuthUser | null> {
  const token = BEARER.exec(req.headers.authorization ?? "")?.[1];
  if (!token) return null;

  let userId: string;
  try {
    userId = verifyAccessToken(token).sub;
  } catch {
    throw unauthorized("Token tidak valid atau sudah kedaluwarsa");
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true, isActive: true },
  });
  if (!user) throw unauthorized("Pengguna tidak ditemukan");
  if (!user.isActive) throw forbidden("Akun Anda dinonaktifkan");
  const { isActive: _isActive, ...authUser } = user;
  return authUser;
}

/** Wajib login. Mengisi `req.user`. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const user = await resolveUser(req);
  if (!user) throw unauthorized();
  req.user = user;
  next();
};

/** Login opsional (endpoint publik yang isinya bergantung pada siapa yang melihat). */
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  const user = await resolveUser(req);
  if (user) req.user = user;
  next();
};

export const authorize =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };

export const adminOnly = authorize(Role.ADMIN);
export const ownerOnly = authorize(Role.OWNER, Role.ADMIN);
export const customerOnly = authorize(Role.CUSTOMER);

/** Ambil user terautentikasi dari request (melempar 401 jika tidak ada). */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
