import "server-only";
import type { Tx } from "@pointage/db";
import { BusinessError } from "./action";

/** Plus aucune modification sur une période verrouillée ou exportée (réouverture tracée obligatoire). */
export async function assertPeriodOpenForDocument(tx: Tx, documentId: string) {
  const doc = await tx.document.findUnique({
    where: { id: documentId },
    select: { period: { select: { status: true, label: true } } },
  });
  if (!doc) throw new BusinessError("Document introuvable");
  if (doc.period.status !== "OPEN") {
    throw new BusinessError(`La période ${doc.period.label} est verrouillée : demandez sa réouverture.`);
  }
}
