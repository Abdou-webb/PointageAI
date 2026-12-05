import { createHash } from "node:crypto";
import { prisma, type DocumentStatus } from "@pointage/db";

/** Statut en base ; l'écran de dépôt le relit via son flux SSE. */
export async function report(documentId: string, status: DocumentStatus, message?: string) {
  await prisma.document.update({
    where: { id: documentId },
    data: { status, error: status === "FAILED" ? (message ?? null) : null },
  });
}

export function sha256(buf: Buffer) {
  return createHash("sha256").update(buf).digest("hex");
}
