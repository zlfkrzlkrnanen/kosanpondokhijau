import { PaymentMethod, PaymentStatus } from "@pondok-hijau/database";
import { config } from "../config/env.ts";
import { badGateway, notImplemented } from "../lib/errors.ts";
import { safeEqual, sha512 } from "../lib/security.ts";
import type {
  CreateTransactionInput,
  GatewayTransaction,
  PaymentGatewayClient,
} from "./payment-gateway.ts";

const SNAP_URL = config.midtrans.isProduction
  ? "https://app.midtrans.com/snap/v1/transactions"
  : "https://app.sandbox.midtrans.com/snap/v1/transactions";

interface SnapResponse {
  token: string;
  redirect_url: string;
}

/** Klien Midtrans Snap: membuat transaksi & mengembalikan token / URL pembayaran. */
export function createMidtransClient(): PaymentGatewayClient {
  if (!config.midtrans.serverKey) throw notImplemented("MIDTRANS_SERVER_KEY belum dikonfigurasi");
  const authorization = `Basic ${Buffer.from(`${config.midtrans.serverKey}:`).toString("base64")}`;

  return {
    async createTransaction(input: CreateTransactionInput): Promise<GatewayTransaction> {
      const response = await fetch(SNAP_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: authorization },
        body: JSON.stringify({
          transaction_details: { order_id: input.orderId, gross_amount: input.amount },
          item_details: [{ id: input.orderId, name: input.description.slice(0, 50), price: input.amount, quantity: 1 }],
          customer_details: {
            first_name: input.customer.name,
            email: input.customer.email,
            phone: input.customer.phone ?? undefined,
          },
          expiry: { unit: "minute", duration: input.expiresInMinutes },
        }),
      });

      if (!response.ok) {
        console.error("Midtrans error:", response.status, await response.text());
        throw badGateway("Gagal membuat transaksi di Midtrans");
      }
      const body = (await response.json()) as SnapResponse;
      return { snapToken: body.token, paymentUrl: body.redirect_url, raw: { ...body } };
    },
  };
}

// ---------------------------------------------------------------------------
// Notifikasi (webhook)
// ---------------------------------------------------------------------------

export interface MidtransNotification {
  order_id: string;
  status_code: string;
  gross_amount: string;
  signature_key: string;
  transaction_status: string;
  transaction_id?: string;
  fraud_status?: string;
  payment_type?: string;
  va_numbers?: Array<{ bank: string; va_number: string }>;
  permata_va_number?: string;
  bill_key?: string;
  biller_code?: string;
  store?: string;
  issuer?: string;
  acquirer?: string;
  [key: string]: unknown;
}

/** signature_key = SHA512(order_id + status_code + gross_amount + serverKey). */
export function isValidSignature(payload: MidtransNotification): boolean {
  const expected = sha512(
    `${payload.order_id}${payload.status_code}${payload.gross_amount}${config.midtrans.serverKey}`,
  );
  return Boolean(config.midtrans.serverKey) && safeEqual(expected, String(payload.signature_key ?? ""));
}

/** Petakan status transaksi Midtrans ke `PaymentStatus` internal. */
export function mapTransactionStatus(payload: MidtransNotification): PaymentStatus {
  switch (payload.transaction_status) {
    case "capture":
      return payload.fraud_status === "challenge" ? PaymentStatus.CHALLENGE : PaymentStatus.SUCCESS;
    case "settlement":
      return PaymentStatus.SUCCESS;
    case "pending":
      return PaymentStatus.PENDING;
    case "expire":
      return PaymentStatus.EXPIRED;
    case "cancel":
      return PaymentStatus.CANCELLED;
    case "refund":
    case "partial_refund":
    case "chargeback":
      return PaymentStatus.REFUNDED;
    default: // deny, failure, dll.
      return PaymentStatus.FAILED;
  }
}

const METHOD_BY_PAYMENT_TYPE: Record<string, PaymentMethod> = {
  bank_transfer: PaymentMethod.VIRTUAL_ACCOUNT,
  echannel: PaymentMethod.VIRTUAL_ACCOUNT,
  gopay: PaymentMethod.EWALLET,
  shopeepay: PaymentMethod.EWALLET,
  qris: PaymentMethod.QRIS,
  credit_card: PaymentMethod.CREDIT_CARD,
  cstore: PaymentMethod.CONVENIENCE_STORE,
};

/** Metode, kanal, dan nomor VA dari payload notifikasi. */
export function extractPaymentDetails(payload: MidtransNotification) {
  const va = payload.va_numbers?.[0];
  return {
    method: payload.payment_type ? METHOD_BY_PAYMENT_TYPE[payload.payment_type] : undefined,
    channel: va?.bank ?? payload.store ?? payload.issuer ?? payload.payment_type,
    vaNumber: va?.va_number ?? payload.permata_va_number ?? payload.bill_key,
  };
}
