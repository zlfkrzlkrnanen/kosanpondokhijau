import type { Response } from "express";
import type { PaginationMeta } from "./pagination.ts";

interface Extras {
  message?: string;
  meta?: PaginationMeta;
}

export function ok<T>(res: Response, data?: T, extras: Extras = {}): void {
  res.json({ success: true, ...extras, ...(data !== undefined ? { data } : {}) });
}

export function created<T>(res: Response, data: T, message?: string): void {
  res.status(201).json({ success: true, ...(message ? { message } : {}), data });
}
