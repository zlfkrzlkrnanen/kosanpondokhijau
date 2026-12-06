import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";
import { boolQuery, urlSchema } from "../../lib/schemas.ts";
import { phoneSchema } from "../auth/auth.schemas.ts";

const optionalText = (max: number) => z.string().trim().max(max).nullish();

export const customerProfileSchema = z.object({
  nik: z.string().trim().regex(/^\d{16}$/, "NIK harus 16 digit").nullish(),
  gender: z.enum(["MALE", "FEMALE"]).nullish(),
  birthDate: z.coerce.date().nullish(),
  occupation: optionalText(100),
  institution: optionalText(150),
  address: optionalText(500),
  ktpUrl: urlSchema.nullish(),
  emergencyName: optionalText(100),
  emergencyPhone: phoneSchema.nullish(),
  emergencyRelation: optionalText(50),
});

export const ownerProfileSchema = z.object({
  businessName: optionalText(150),
  ktpNumber: z.string().trim().regex(/^\d{16}$/, "Nomor KTP harus 16 digit").nullish(),
  ktpUrl: urlSchema.nullish(),
  npwp: optionalText(30),
  address: optionalText(500),
  bankName: optionalText(100),
  accountNumber: z.string().trim().regex(/^\d{5,30}$/, "Nomor rekening tidak valid").nullish(),
  accountHolder: optionalText(100),
});

export const updateMeSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: phoneSchema.nullish(),
  avatarUrl: urlSchema.nullish(),
  /** Divalidasi sesuai role di service (customer / owner). */
  profile: z.record(z.string(), z.unknown()).optional(),
});

export const usersListQuery = paginationQuery.extend({
  q: z.string().trim().min(1).optional(),
  role: z.enum(["ADMIN", "OWNER", "CUSTOMER"]).optional(),
  isActive: boolQuery,
});

export const setStatusSchema = z.object({ isActive: z.boolean() });
export const verifyOwnerSchema = z.object({ isVerified: z.boolean() });

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type UsersListQuery = z.infer<typeof usersListQuery>;
