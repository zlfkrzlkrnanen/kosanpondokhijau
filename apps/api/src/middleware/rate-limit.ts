import { rateLimit } from "express-rate-limit";
import { config } from "../config/env.ts";

/** Pembatas untuk endpoint sensitif (login, register, refresh). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.env === "production" ? 20 : 1000,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Terlalu banyak percobaan, coba lagi nanti" },
});
