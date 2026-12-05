import PgBoss from "pg-boss";
import { prisma } from "@pointage/db";
import { QUEUES, type DocumentJob } from "@pointage/shared";
import { ensureStorage } from "@pointage/storage";
import { env, log, Unrecoverable } from "./env";
import { processExcel } from "./jobs/excel";
import { processScan } from "./jobs/ocr";
import { purgeOldFiles } from "./jobs/purge";
import { report } from "./progress";

// File de travaux dans PostgreSQL (pg-boss) : pas de Redis à faire tourner.
const boss = new PgBoss({ connectionString: env.databaseUrl, max: 3 });
boss.on("error", (err) => log.error({ err }, "pg-boss"));

await ensureStorage();
await boss.start();
for (const q of Object.values(QUEUES)) {
  if (!(await boss.getQueue(q))) await boss.createQueue(q);
}

type Handler = (job: PgBoss.JobWithMetadata<DocumentJob>) => Promise<unknown>;

async function work(queue: string, fn: Handler) {
  // un job à la fois par file : le volume est faible et l'OCR occupe déjà le CPU
  await boss.work<DocumentJob>(
    queue,
    { batchSize: 1, includeMetadata: true, pollingIntervalSeconds: 2 },
    async ([job]) => {
      if (!job) return;
      const last = job.retryCount >= job.retryLimit;
      try {
        const res = await fn(job);
        log.info({ queue, jobId: job.id, res }, "job terminé");
        return res;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        log.error({ queue, jobId: job.id, retry: job.retryCount, err: message }, "job en échec");
        if (e instanceof Unrecoverable || last) {
          await report(job.data.documentId, "FAILED", message).catch(() => undefined);
          return; // pas de nouvel essai
        }
        throw e; // pg-boss rejouera le job
      }
    },
  );
}

await work(QUEUES.ocr, processScan);
await work(QUEUES.excel, processExcel);
await boss.work(QUEUES.maintenance, async () => purgeOldFiles());
await boss.schedule(QUEUES.maintenance, "0 3 * * *", {}, { tz: "Africa/Casablanca" });

log.info("workers démarrés");

async function shutdown(signal: string) {
  log.info({ signal }, "arrêt des workers");
  await boss.stop({ graceful: true, timeout: 30_000 });
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
