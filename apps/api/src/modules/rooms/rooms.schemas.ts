import { z } from "zod";
import { paginationQuery } from "../../lib/pagination.ts";

export const createRoomSchema = z.object({
  roomTypeId: z.string().min(1),
  number: z.string().trim().min(1).max(20),
  floor: z.number().int().min(0).max(100).default(1),
  notes: z.string().trim().max(500).nullish(),
});

export const updateRoomSchema = z.object({
  roomTypeId: z.string().min(1).optional(),
  number: z.string().trim().min(1).max(20).optional(),
  floor: z.number().int().min(0).max(100).optional(),
  notes: z.string().trim().max(500).nullish(),
  /** Status BOOKED/OCCUPIED diatur otomatis oleh sistem booking. */
  status: z.enum(["AVAILABLE", "MAINTENANCE"]).optional(),
});

export const roomsListQuery = paginationQuery.extend({
  roomTypeId: z.string().min(1).optional(),
  status: z.enum(["AVAILABLE", "BOOKED", "OCCUPIED", "MAINTENANCE"]).optional(),
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;
export type RoomsListQuery = z.infer<typeof roomsListQuery>;
