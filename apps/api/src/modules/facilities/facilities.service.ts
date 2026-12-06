import { prisma } from "@pondok-hijau/database";
import type {
  CreateFacilityInput,
  FacilitiesListQuery,
  UpdateFacilityInput,
} from "./facilities.schemas.ts";

export const listFacilities = (query: FacilitiesListQuery) =>
  prisma.facility.findMany({
    where: { category: query.category },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });

export const createFacility = (input: CreateFacilityInput) => prisma.facility.create({ data: input });

export const updateFacility = (id: string, input: UpdateFacilityInput) =>
  prisma.facility.update({ where: { id }, data: input });

export async function deleteFacility(id: string): Promise<void> {
  await prisma.facility.delete({ where: { id } });
}
