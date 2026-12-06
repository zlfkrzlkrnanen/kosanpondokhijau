import { Role, prisma, type Prisma } from "@pondok-hijau/database";
import { badRequest, notFound } from "../../lib/errors.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import { userSelect } from "../../lib/selects.ts";
import type { AuthUser } from "../../types/express.ts";
import { revokeAllSessions } from "../auth/auth.service.ts";
import {
  customerProfileSchema,
  ownerProfileSchema,
  type UpdateMeInput,
  type UsersListQuery,
} from "./users.schemas.ts";

const withProfiles = {
  ...userSelect,
  customerProfile: true,
  ownerProfile: true,
} satisfies Prisma.UserSelect;

export async function getUser(id: string) {
  const user = await prisma.user.findUnique({ where: { id }, select: withProfiles });
  if (!user) throw notFound("Pengguna tidak ditemukan");
  return user;
}

export async function updateMe(auth: AuthUser, input: UpdateMeInput) {
  const profileData = input.profile ? parseProfile(auth.role, input.profile) : undefined;

  await prisma.user.update({
    where: { id: auth.id },
    data: {
      name: input.name,
      phone: input.phone,
      avatarUrl: input.avatarUrl,
      ...(profileData ? profileUpdate(auth.role, profileData) : {}),
    },
  });
  return getUser(auth.id);
}

function parseProfile(role: Role, raw: Record<string, unknown>) {
  if (role === Role.CUSTOMER) return customerProfileSchema.parse(raw);
  if (role === Role.OWNER) return ownerProfileSchema.parse(raw);
  throw badRequest("Role ini tidak memiliki profil");
}

function profileUpdate(
  role: Role,
  data: ReturnType<typeof parseProfile>,
): Prisma.UserUpdateInput {
  if (role === Role.CUSTOMER) {
    const customer = data as Prisma.CustomerProfileUncheckedUpdateInput;
    return { customerProfile: { upsert: { create: customer as never, update: customer } } };
  }
  const owner = data as Prisma.OwnerProfileUncheckedUpdateInput;
  return { ownerProfile: { upsert: { create: owner as never, update: owner } } };
}

export async function listUsers(query: UsersListQuery) {
  const pagination = toPagination(query);
  const where: Prisma.UserWhereInput = {
    role: query.role,
    isActive: query.isActive,
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { email: { contains: query.q, mode: "insensitive" } },
            { phone: { contains: query.q } },
          ],
        }
      : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      select: userSelect,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.user.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function setUserActive(actor: AuthUser, id: string, isActive: boolean) {
  if (actor.id === id) throw badRequest("Anda tidak dapat menonaktifkan akun sendiri");
  const user = await prisma.user.update({ where: { id }, data: { isActive }, select: userSelect });
  if (!isActive) await revokeAllSessions(id);
  return user;
}

export async function setOwnerVerified(id: string, isVerified: boolean) {
  const profile = await prisma.ownerProfile.findUnique({ where: { userId: id } });
  if (!profile) throw notFound("Profil pemilik tidak ditemukan");
  return prisma.ownerProfile.update({
    where: { userId: id },
    data: { isVerified, verifiedAt: isVerified ? new Date() : null },
  });
}
