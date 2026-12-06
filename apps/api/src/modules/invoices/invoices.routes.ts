import { Router } from "express";
import { audit } from "../../lib/audit.ts";
import { created, ok } from "../../lib/response.ts";
import { idParam } from "../../lib/schemas.ts";
import { authenticate, currentUser, customerOnly } from "../../middleware/auth.ts";
import { createPaymentSchema, invoicesListQuery } from "./invoices.schemas.ts";
import * as invoicesService from "./invoices.service.ts";
import * as paymentsService from "../payments/payments.service.ts";

export const invoicesRouter = Router();

invoicesRouter.use(authenticate);

invoicesRouter.get("/", async (req, res) => {
  const { items, meta } = await invoicesService.listInvoices(currentUser(req), invoicesListQuery.parse(req.query));
  ok(res, items, { meta });
});

invoicesRouter.get("/:id", async (req, res) => {
  ok(res, await invoicesService.getInvoice(currentUser(req), idParam.parse(req.params).id));
});

// Mulai pembayaran: Midtrans mengembalikan snapToken/paymentUrl, transfer manual mengembalikan payment kosong
invoicesRouter.post("/:id/pay", customerOnly, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const payment = await paymentsService.createPayment(currentUser(req), id, createPaymentSchema.parse(req.body));
  audit(req, { action: "PAYMENT_CREATED", entity: "Payment", entityId: payment.id, metadata: { invoiceId: id } });
  created(res, payment, "Pembayaran dibuat");
});
