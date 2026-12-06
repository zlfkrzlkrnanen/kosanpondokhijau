import { PaymentGateway, type Prisma } from "@pondok-hijau/database";
import { notImplemented } from "../lib/errors.ts";
import { createMidtransClient } from "./midtrans.ts";

export interface CreateTransactionInput {
  orderId: string;
  /** Total yang ditagihkan, dalam rupiah (bilangan bulat). */
  amount: number;
  description: string;
  customer: { name: string; email: string; phone?: string | null };
  /** Menit sebelum transaksi kedaluwarsa di sisi gateway. */
  expiresInMinutes: number;
}

export interface GatewayTransaction {
  snapToken?: string;
  paymentUrl?: string;
  raw?: Prisma.InputJsonValue;
}

/** Kontrak yang harus dipenuhi setiap payment gateway online. */
export interface PaymentGatewayClient {
  createTransaction(input: CreateTransactionInput): Promise<GatewayTransaction>;
}

/**
 * Klien gateway untuk `gateway` tertentu, atau `null` untuk transfer manual
 * (tidak ada panggilan eksternal). Gateway yang belum diimplementasi → 501.
 * Menambah gateway baru cukup dengan mengimplementasikan `PaymentGatewayClient` dan mendaftarkannya di sini.
 */
export function getGatewayClient(gateway: PaymentGateway): PaymentGatewayClient | null {
  switch (gateway) {
    case PaymentGateway.MANUAL_TRANSFER:
      return null;
    case PaymentGateway.MIDTRANS:
      return createMidtransClient();
    default:
      throw notImplemented(`Payment gateway ${gateway} belum didukung`);
  }
}
