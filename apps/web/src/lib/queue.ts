import "server-only";
import PgBoss from "pg-boss";
import { QUEUES, type DocumentJob } from "@pointage/shared";

const g = globalThis as unknown as { __boss?: Promise<PgBoss> };

// côté web on ne fait qu'envoyer des jobs : petit pool, démarrage paresseux
function boss() {
  return (g.__boss ??= (async () => {
    const b = new PgBoss({
      connectionString: process.env.DATABASE_URL,
      max: 2,
      supervise: false,
      schedule: false,
    });
    b.on("error", (err) => console.error("pg-boss", err));
    await b.start();
    for (const q of [QUEUES.ocr, QUEUES.excel]) {
      if (!(await b.getQueue(q))) await b.createQueue(q);
    }
    return b;
  })().catch((e) => {
    g.__boss = undefined;
    throw e;
  }));
}

export async function enqueueDocument(source: "SCAN" | "EXCEL", documentId: string) {
  const b = await boss();
  const data: DocumentJob = { documentId };
  if (source === "SCAN") {
    // le service OCR peut être en train de démarrer : 2 nouveaux essais espacés
    await b.send(QUEUES.ocr, data, {
      retryLimit: 2,
      retryDelay: 15,
      retryBackoff: true,
      expireInSeconds: 900,
    });
  } else {
    await b.send(QUEUES.excel, data, { retryLimit: 0, expireInSeconds: 300 });
  }
}
