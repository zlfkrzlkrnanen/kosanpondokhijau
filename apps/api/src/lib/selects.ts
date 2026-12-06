import type { Prisma } from "@pondok-hijau/database";

/** Field user yang aman dikirim ke client (tanpa `passwordHash`). */
export const userSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  avatarUrl: true,
  isActive: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

/** Ringkasan user untuk ditampilkan di relasi (reviewer, pemilik, dsb.). */
export const userRefSelect = {
  id: true,
  name: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

/** Kontak pemilik/penyewa yang boleh dilihat pihak lawan transaksi. */
export const userContactSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;
