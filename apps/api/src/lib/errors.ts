export class AppError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message = "Permintaan tidak valid", details?: unknown) =>
  new AppError(400, message, details);
export const unauthorized = (message = "Tidak terautentikasi") => new AppError(401, message);
export const forbidden = (message = "Anda tidak memiliki akses") => new AppError(403, message);
export const notFound = (message = "Data tidak ditemukan") => new AppError(404, message);
export const conflict = (message = "Data konflik") => new AppError(409, message);
export const unprocessable = (message: string, details?: unknown) =>
  new AppError(422, message, details);
export const notImplemented = (message = "Fitur belum didukung") => new AppError(501, message);
export const badGateway = (message = "Layanan eksternal bermasalah") => new AppError(502, message);
