import { Router } from "express";
import { auditLogsRouter } from "../modules/audit-logs/audit-logs.routes.ts";
import { authRouter } from "../modules/auth/auth.routes.ts";
import { bookingsRouter } from "../modules/bookings/bookings.routes.ts";
import { complaintsRouter } from "../modules/complaints/complaints.routes.ts";
import { facilitiesRouter } from "../modules/facilities/facilities.routes.ts";
import { favoritesRouter } from "../modules/favorites/favorites.routes.ts";
import { invoicesRouter } from "../modules/invoices/invoices.routes.ts";
import { kostsRouter } from "../modules/kosts/kosts.routes.ts";
import { notificationsRouter } from "../modules/notifications/notifications.routes.ts";
import { paymentsRouter, webhooksRouter } from "../modules/payments/payments.routes.ts";
import { payoutsRouter } from "../modules/payouts/payouts.routes.ts";
import { promosRouter } from "../modules/promos/promos.routes.ts";
import { refundsRouter } from "../modules/refunds/refunds.routes.ts";
import { kostReviewsRouter, reviewsRouter } from "../modules/reviews/reviews.routes.ts";
import { kostRoomTypesRouter, roomTypesRouter } from "../modules/room-types/room-types.routes.ts";
import { kostRoomsRouter, roomsRouter } from "../modules/rooms/rooms.routes.ts";
import { settingsRouter } from "../modules/settings/settings.routes.ts";
import { usersRouter } from "../modules/users/users.routes.ts";
import { visitsRouter } from "../modules/visits/visits.routes.ts";

export const apiRouter = Router();

// Auth & user
apiRouter.use("/auth", authRouter);
apiRouter.use("/users", usersRouter);

// Katalog kost (nested router didaftarkan sebelum "/kosts" agar "/:id" tidak menangkapnya)
apiRouter.use("/kosts/:kostId/room-types", kostRoomTypesRouter);
apiRouter.use("/kosts/:kostId/rooms", kostRoomsRouter);
apiRouter.use("/kosts/:kostId/reviews", kostReviewsRouter);
apiRouter.use("/kosts", kostsRouter);
apiRouter.use("/room-types", roomTypesRouter);
apiRouter.use("/rooms", roomsRouter);
apiRouter.use("/facilities", facilitiesRouter);

// Transaksi
apiRouter.use("/promos", promosRouter);
apiRouter.use("/bookings", bookingsRouter);
apiRouter.use("/invoices", invoicesRouter);
apiRouter.use("/payments", paymentsRouter);
apiRouter.use("/refunds", refundsRouter);
apiRouter.use("/payouts", payoutsRouter);
apiRouter.use("/webhooks", webhooksRouter);

// Interaksi customer
apiRouter.use("/reviews", reviewsRouter);
apiRouter.use("/favorites", favoritesRouter);
apiRouter.use("/visits", visitsRouter);
apiRouter.use("/complaints", complaintsRouter);

// Sistem
apiRouter.use("/notifications", notificationsRouter);
apiRouter.use("/audit-logs", auditLogsRouter);
apiRouter.use("/settings", settingsRouter);
