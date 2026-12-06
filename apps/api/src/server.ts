import { prisma } from "@pondok-hijau/database";
import { createApp } from "./app.ts";
import { config } from "./config/env.ts";
import { startExpiryJob } from "./jobs/expire-bookings.ts";

const server = createApp().listen(config.port, () => {
  console.log(`API berjalan di http://localhost:${config.port} (${config.env})`);
});

const stopExpiryJob = startExpiryJob();

function shutdown(signal: string): void {
  console.log(`${signal} diterima, mematikan server...`);
  stopExpiryJob();
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
  // Paksa berhenti jika koneksi tidak kunjung selesai
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
