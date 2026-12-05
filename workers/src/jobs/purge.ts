import { logEvent, prisma } from "@pointage/db";
import { deleteObject } from "@pointage/storage";
import { env, log } from "../env";

/**
 * Loi 09-08 : on ne garde pas les scans indéfiniment. Seuls les fichiers
 * sources des périodes déjà exportées sont supprimés ; les pointages restent.
 */
export async function purgeOldFiles() {
  const cutoff = new Date(Date.now() - env.retentionDays * 86_400_000);
  const docs = await prisma.document.findMany({
    where: { createdAt: { lt: cutoff }, purgedAt: null, period: { status: "EXPORTED" } },
    select: { id: true, storageKey: true },
    take: 500,
  });

  let purged = 0;
  for (const d of docs) {
    try {
      await deleteObject(d.storageKey);
      await prisma.$transaction(async (tx) => {
        await tx.document.update({ where: { id: d.id }, data: { purgedAt: new Date() } });
        await logEvent(
          tx,
          null,
          "document",
          d.id,
          "purge",
          d.storageKey,
          `conservation ${env.retentionDays} j`,
        );
      });
      purged++;
    } catch (e) {
      log.error({ err: e, documentId: d.id }, "purge impossible");
    }
  }
  log.info({ purged, candidates: docs.length, cutoff }, "purge des fichiers sources");
  return { purged };
}
