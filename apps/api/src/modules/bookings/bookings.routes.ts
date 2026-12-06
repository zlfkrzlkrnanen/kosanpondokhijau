import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { authenticate, currentUser, customerOnly, ownerOnly } from "../../middleware/auth.ts";
import {
  bookingsListQuery,
  createBookingSchema,
  extendBookingSchema,
  reasonSchema,
} from "./bookings.schemas.ts";
import * as bookingsService from "./bookings.service.ts";

export const bookingsRouter = Router();

bookingsRouter.use(authenticate);

bookingsRouter.post("/", customerOnly, async (req, res) => {
  const booking = await bookingsService.createBooking(currentUser(req), createBookingSchema.parse(req.body));
  audit(req, { action: "BOOKING_CREATED", entity: "Booking", entityId: booking.id });
  created(res, booking, "Pemesanan berhasil dibuat, silakan lakukan pembayaran");
});

// Customer: miliknya; pemilik: booking di kostnya; admin: semua
bookingsRouter.get("/", async (req, res) => {
  const { items, meta } = await bookingsService.listBookings(currentUser(req), bookingsListQuery.parse(req.query));
  ok(res, items, { meta });
});

bookingsRouter.get("/:id", async (req, res) => {
  ok(res, await bookingsService.getBooking(currentUser(req), idParam.parse(req.params).id));
});

bookingsRouter.post("/:id/extend", customerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const booking = await bookingsService.extendBooking(currentUser(req), id, extendBookingSchema.parse(req.body));
  audit(req, { action: "BOOKING_EXTENDED", entity: "Booking", entityId: booking.id, metadata: { parentId: id } });
  created(res, booking, "Perpanjangan dibuat, silakan lakukan pembayaran");
});

bookingsRouter.post("/:id/cancel", async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = reasonSchema.parse(req.body);
  const booking = await bookingsService.cancelBooking(currentUser(req), id, reason);
  audit(req, { action: "BOOKING_CANCELLED", entity: "Booking", entityId: id, metadata: { reason } });
  ok(res, booking, { message: "Pemesanan dibatalkan" });
});

bookingsRouter.post("/:id/confirm", ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const booking = await bookingsService.confirmBooking(currentUser(req), id);
  audit(req, { action: "BOOKING_CONFIRMED", entity: "Booking", entityId: id });
  ok(res, booking, { message: "Pemesanan dikonfirmasi" });
});

bookingsRouter.post("/:id/reject", ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = reasonSchema.parse(req.body);
  const booking = await bookingsService.rejectBooking(currentUser(req), id, reason);
  audit(req, { action: "BOOKING_REJECTED", entity: "Booking", entityId: id, metadata: { reason } });
  ok(res, booking, { message: "Pemesanan ditolak, refund diajukan" });
});

bookingsRouter.post("/:id/check-in", ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const booking = await bookingsService.checkIn(currentUser(req), id);
  audit(req, { action: "BOOKING_CHECKED_IN", entity: "Booking", entityId: id });
  ok(res, booking, { message: "Check-in berhasil" });
});

bookingsRouter.post("/:id/check-out", ownerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const booking = await bookingsService.checkOut(currentUser(req), id);
  audit(req, { action: "BOOKING_CHECKED_OUT", entity: "Booking", entityId: id });
  ok(res, booking, { message: "Check-out berhasil" });
});
