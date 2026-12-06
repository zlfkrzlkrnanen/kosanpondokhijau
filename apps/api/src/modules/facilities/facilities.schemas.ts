import { z } from "zod";

const category = z.enum(["ROOM", "BATHROOM", "COMMON", "PARKING", "SECURITY"]);

export const createFacilitySchema = z.object({
  name: z.string().trim().min(1).max(100),
  icon: z.string().trim().max(100).nullish(),
  category,
});

export const updateFacilitySchema = createFacilitySchema.partial();

export const facilitiesListQuery = z.object({ category: category.optional() });

export type CreateFacilityInput = z.infer<typeof createFacilitySchema>;
export type UpdateFacilityInput = z.infer<typeof updateFacilitySchema>;
export type FacilitiesListQuery = z.infer<typeof facilitiesListQuery>;
