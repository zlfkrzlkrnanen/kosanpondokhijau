import { expireOverdueBookings } from "../modules/bookings/bookings.service.ts";

const INTERVAL_MS = 60_000;

/**
 * Job periodik: membatalkan booking yang tidak dibayar sampai batas waktu.
 * Untuk deployment multi-instance, jalankan dari satu proses saja (atau pindahkan ke cron/queue).
 * Mengembalikan fungsi untuk menghentikan job.
 */
export function startExpiryJob(): () => void {
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      const expired = await expireOverdueBookings();
      if (expired > 0) console.log(`[job] ${expired} pemesanan kedaluwarsa`);
    } catch (err) {
      console.error("[job] gagal memproses kedaluwarsa pemesanan:", err);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void run(), INTERVAL_MS);
  timer.unref();
  void run();
  return () => clearInterval(timer);
}
