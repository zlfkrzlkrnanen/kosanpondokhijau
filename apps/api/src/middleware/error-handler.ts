import type { ErrorRequestHandler, RequestHandler } from "express";
import { Prisma } from "@pondok-hijau/database";
import { z } from "zod";
import { AppError } from "../lib/errors.ts";

interface ErrorBody {
  status: number;
  message: string;
  details?: unknown;
}

export const notFoundHandler: RequestHandler = (req, res) => {
  res
    .status(404)
    .json({ success: false, message: `Route ${req.method} ${req.originalUrl} tidak ditemukan` });
};

function fromPrisma(err: Prisma.PrismaClientKnownRequestError): ErrorBody {
  switch (err.code) {
    case "P2002":
      return { status: 409, message: "Data dengan nilai tersebut sudah ada" };
    case "P2003":
      return { status: 409, message: "Data masih berelasi dengan data lain atau referensi tidak valid" };
    case "P2025":
      return { status: 404, message: "Data tidak ditemukan" };
    case "P2034":
      return { status: 409, message: "Terjadi konflik saat memproses, silakan coba lagi" };
    default:
      return { status: 500, message: "Terjadi kesalahan pada database" };
  }
}

function hasHttpStatus(err: unknown): err is { status: number; message: string } {
  return (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    typeof err.status === "number" &&
    err.status >= 400 &&
    err.status < 500 &&
    "message" in err &&
    typeof err.message === "string"
  );
}

function normalize(err: unknown): ErrorBody {
  if (err instanceof AppError) return { status: err.status, message: err.message, details: err.details };
  if (err instanceof z.ZodError) {
    return {
      status: 422,
      message: "Validasi gagal",
      details: err.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    };
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) return fromPrisma(err);
  // Error dari body-parser, mis. JSON tidak valid / payload terlalu besar
  if (hasHttpStatus(err)) return { status: err.status, message: err.message };
  return { status: 500, message: "Terjadi kesalahan pada server" };
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const { status, message, details } = normalize(err);
  if (status >= 500) console.error(err);
  res.status(status).json({ success: false, message, ...(details ? { errors: details } : {}) });
};
