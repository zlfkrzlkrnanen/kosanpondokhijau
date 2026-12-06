import type { RentPeriod } from "@pondok-hijau/database";

const MONTHS_PER_PERIOD: Partial<Record<RentPeriod, number>> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SEMIANNUAL: 6,
  YEARLY: 12,
};

const DAYS_PER_PERIOD: Partial<Record<RentPeriod, number>> = {
  DAILY: 1,
  WEEKLY: 7,
};

/** Tanggal berakhirnya sewa: `start` + (`count` x `period`). Memakai UTC. */
export function addPeriod(start: Date, period: RentPeriod, count: number): Date {
  const result = new Date(start);
  const months = MONTHS_PER_PERIOD[period];
  if (months !== undefined) {
    const day = result.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + months * count);
    const lastDay = new Date(
      Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
    ).getUTCDate();
    result.setUTCDate(Math.min(day, lastDay));
    return result;
  }
  result.setUTCDate(result.getUTCDate() + (DAYS_PER_PERIOD[period] ?? 1) * count);
  return result;
}

export const addMinutes = (date: Date, minutes: number): Date =>
  new Date(date.getTime() + minutes * 60_000);

/** Awal hari (00:00 UTC) dari sebuah tanggal. */
export function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
