import pino from "pino";

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "",
  ocrUrl: process.env.OCR_SERVICE_URL ?? "http://localhost:8000",
  ocrTimeoutMs: Number(process.env.OCR_TIMEOUT_MS ?? 5 * 60_000),
  reviewThreshold: Number(process.env.OCR_REVIEW_THRESHOLD ?? 0.85),
  retentionDays: Number(process.env.SCAN_RETENTION_DAYS ?? 730),
};

export const log = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { svc: "workers" },
  transport: process.env.NODE_ENV === "development" ? { target: "pino-pretty" } : undefined,
});

/** Erreur à ne pas rejouer (fichier ou gabarit en cause) : le job s'arrête sans nouvel essai. */
export class Unrecoverable extends Error {}
