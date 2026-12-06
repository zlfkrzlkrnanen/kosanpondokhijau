import { Prisma } from "@pondok-hijau/database";

export type Money = Prisma.Decimal;
export type MoneyInput = Prisma.Decimal | number | string;

export const money = (value: MoneyInput): Money => new Prisma.Decimal(value);
export const ZERO: Money = money(0);

/** Hitung persentase dari nominal, dibulatkan ke rupiah terdekat. */
export const percentOf = (amount: MoneyInput, percent: MoneyInput): Money =>
  money(amount).mul(percent).div(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);

export const minMoney = (a: Money, b: Money): Money => (a.lessThan(b) ? a : b);
