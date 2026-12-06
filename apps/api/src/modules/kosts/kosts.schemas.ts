import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";
import { urlSchema } from "../../lib/schemas.ts";
import { phoneSchema } from "../auth/auth.schemas.ts";

const kostType = z.enum(["PUTRA", "PUTRI", "CAMPUR"]);
const kostStatus = z.enum(["DRAFT", "PENDING_REVIEW", "ACTIVE", "REJECTED", "SUSPENDED"]);
const rentPeriod = z.enum(["DAILY", "WEEKLY", "MONTHLY", "QUARTERLY", "SEMIANNUAL", "YEARLY"]);

export const createKostSchema = z.object({
  name: z.string().trim().min(3).max(150),
  description: z.string().trim().max(5000).nullish(),
  type: kostType.default("CAMPUR"),
  rules: z.string().trim().max(5000).nullish(),
  contactPhone: phoneSchema.nullish(),
  address: z.string().trim().min(5).max(500),
  village: z.string().trim().max(100).nullish(),
  district: z.string().trim().max(100).nullish(),
  city: z.string().trim().min(2).max(100),
  province: z.string().trim().min(2).max(100),
  postalCode: z.string().trim().max(10).nullish(),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
});

export const updateKostSchema = createKostSchema.partial();

export const kostListQuery = paginationQuery.extend({
  q: z.string().trim().min(1).optional(),
  city: z.string().trim().min(1).optional(),
  type: kostType.optional(),
  period: rentPeriod.default("MONTHLY"),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  facilityIds: z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .optional(),
});

export const manageKostListQuery = paginationQuery.extend({
  q: z.string().trim().min(1).optional(),
  status: kostStatus.optional(),
});

export const rejectKostSchema = z.object({ reason: z.string().trim().min(5).max(1000) });

export const imageSchema = z.object({
  url: urlSchema,
  caption: z.string().trim().max(200).nullish(),
  isCover: z.boolean().default(false),
  sortOrder: z.number().int().min(0).default(0),
});

export const setFacilitiesSchema = z.object({
  facilityIds: z.array(z.string().min(1)).max(100),
});

export const imageParams = z.object({ id: z.string().min(1), imageId: z.string().min(1) });

export type CreateKostInput = z.infer<typeof createKostSchema>;
export type UpdateKostInput = z.infer<typeof updateKostSchema>;
export type KostListQuery = z.infer<typeof kostListQuery>;
export type ManageKostListQuery = z.infer<typeof manageKostListQuery>;
export type ImageInput = z.infer<typeof imageSchema>;
