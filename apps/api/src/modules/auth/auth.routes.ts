import { Router, type Request } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { authenticate, currentUser } from "../../middleware/auth.ts";
import { authLimiter } from "../../middleware/rate-limit.ts";
import {
  changePasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
} from "./auth.schemas.ts";
import * as authService from "./auth.service.ts";

export const authRouter = Router();

const clientMeta = (req: Request): authService.ClientMeta => ({
  userAgent: req.get("user-agent"),
  ipAddress: req.ip,
});

authRouter.post("/register", authLimiter, async (req, res) => {
  const result = await authService.register(registerSchema.parse(req.body), clientMeta(req));
  audit(req, { action: "USER_REGISTERED", entity: "User", entityId: result.user.id, userId: result.user.id });
  created(res, result, "Registrasi berhasil");
});

authRouter.post("/login", authLimiter, async (req, res) => {
  const result = await authService.login(loginSchema.parse(req.body), clientMeta(req));
  audit(req, { action: "USER_LOGIN", entity: "User", entityId: result.user.id, userId: result.user.id });
  ok(res, result, { message: "Login berhasil" });
});

authRouter.post("/refresh", authLimiter, async (req, res) => {
  const { refreshToken } = refreshSchema.parse(req.body);
  ok(res, await authService.refresh(refreshToken, clientMeta(req)));
});

authRouter.post("/logout", async (req, res) => {
  const { refreshToken } = refreshSchema.parse(req.body);
  await authService.logout(refreshToken);
  ok(res, undefined, { message: "Logout berhasil" });
});

authRouter.post("/change-password", authenticate, async (req, res) => {
  const user = currentUser(req);
  await authService.changePassword(user.id, changePasswordSchema.parse(req.body));
  audit(req, { action: "PASSWORD_CHANGED", entity: "User", entityId: user.id });
  ok(res, undefined, { message: "Password berhasil diubah, silakan login ulang" });
});
