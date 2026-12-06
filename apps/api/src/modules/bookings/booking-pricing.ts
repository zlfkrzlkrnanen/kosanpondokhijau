import { money, type Money } from "../../lib/money.ts";

export interface BookingAmounts {
  unitPrice: Money;
  subtotal: Money;
  depositAmount: Money;
  adminFee: Money;
  discountAmount: Money;
  /** Sewa + deposit (belum termasuk biaya admin & diskon). */
  invoiceAmount: Money;
  totalAmount: Money;
}

interface PricingInput {
  unitPrice: Money;
  durationCount: number;
  depositAmount: Money;
  adminFee: Money;
}

/** Subtotal sewa, sebelum deposit, biaya admin, dan diskon. */
export const calculateSubtotal = (unitPrice: Money, durationCount: number): Money =>
  unitPrice.mul(durationCount);

/** Rincian biaya pemesanan: total = sewa + deposit + biaya admin - diskon. */
export function calculateAmounts(input: PricingInput, discountAmount: Money = money(0)): BookingAmounts {
  const subtotal = calculateSubtotal(input.unitPrice, input.durationCount);
  const invoiceAmount = subtotal.plus(input.depositAmount);
  return {
    unitPrice: input.unitPrice,
    subtotal,
    depositAmount: input.depositAmount,
    adminFee: input.adminFee,
    discountAmount,
    invoiceAmount,
    totalAmount: invoiceAmount.plus(input.adminFee).minus(discountAmount),
  };
}
