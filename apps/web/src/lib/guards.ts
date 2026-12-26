import "server-only";
import { closedOn, closedPeriods, type Tx } from "@pointage/db";
import { BusinessError } from "./action";

/** Refuse d'écrire un jour qui appartient à une période close, quelle que soit celle du document. */
export async function assertDayOpen(tx: Tx, day: Date) {
  const label = closedOn(await closedPeriods(tx, day, day), day);
  if (label) throw new BusinessError(`La période ${label} est verrouillée : demandez sa réouverture.`);
}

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
