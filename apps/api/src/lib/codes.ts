import crypto from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomSuffix(length: number): string {
  return Array.from(crypto.randomBytes(length), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

export const dateStamp = (date = new Date()): string =>
  date.toISOString().slice(0, 10).replaceAll("-", "");

/** Kode unik yang mudah dibaca, mis. `BK-20261127-7F3KQ2`. */
export const makeCode = (prefix: string): string =>
  `${prefix}-${dateStamp()}-${randomSuffix(6)}`;

export const bookingCode = () => makeCode("BK");
export const invoiceNumber = () => makeCode("INV");
export const payoutCode = () => makeCode("PO");
