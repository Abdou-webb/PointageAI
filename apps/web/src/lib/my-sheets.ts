import "server-only";
import { prisma, type Document, type DocumentStatus } from "@pointage/db";
import type { SessionUser } from "./session";

/** Statut vu du chantier : ce que le pointeur doit faire, pas l'étape technique. */
export type SheetState = "reading" | "review" | "validated" | "redo" | "replaced";

export interface Sheet {
  id: string;
  siteId: string;
  siteName: string;
  /** premier jour, AAAA-MM-JJ */
  week: string | null;
  sentAt: Date;
  state: SheetState;
  reason: string | null;
}

const isBad = (s: DocumentStatus) => s === "REJECTED" || s === "FAILED";

export function sheetState(status: DocumentStatus, replaced = false): SheetState {
  if (isBad(status)) return replaced ? "replaced" : "redo";
  if (status === "VALIDATED") return "validated";
  return status === "UPLOADED" || status === "PROCESSING" ? "reading" : "review";
}

type Sent = Pick<Document, "id" | "siteId" | "sheetDate" | "status" | "createdAt">;

/** Fiches refusées déjà remplacées par un envoi plus récent, même celui d'un collègue. */
export async function replacedIds(docs: Sent[]): Promise<Set<string>> {
  const bad = docs.filter((d) => isBad(d.status) && d.sheetDate);
  if (!bad.length) return new Set();
  const later = await prisma.document.findMany({
    where: {
      status: { notIn: ["REJECTED", "FAILED"] },
      OR: bad.map((d) => ({ siteId: d.siteId, sheetDate: d.sheetDate, createdAt: { gt: d.createdAt } })),
    },
    select: { siteId: true, sheetDate: true, createdAt: true },
  });
  const isLater = (d: Sent) =>
    later.some((l) => l.siteId === d.siteId && +l.sheetDate! === +d.sheetDate! && l.createdAt > d.createdAt);
  return new Set(bad.filter(isLater).map((d) => d.id));
}

/** Fiches envoyées par ce pointeur, sur les chantiers qu'il suit encore. */
export async function mySheets(user: SessionUser, take = 40): Promise<Sheet[]> {
  const docs = await prisma.document.findMany({
    where: { uploadedBy: user.id, siteId: { in: user.siteIds }, source: "SCAN" },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      siteId: true,
      sheetDate: true,
      status: true,
      rejectReason: true,
      createdAt: true,
      site: { select: { name: true } },
    },
  });

  const replaced = await replacedIds(docs);
  return docs.map((d) => ({
    id: d.id,
    siteId: d.siteId,
    siteName: d.site.name,
    week: d.sheetDate?.toISOString().slice(0, 10) ?? null,
    sentAt: d.createdAt,
    state: sheetState(d.status, replaced.has(d.id)),
    reason: d.rejectReason,
  }));
}

export const retakeHref = (s: { siteId: string; week: string | null }) =>
  `/upload?site=${s.siteId}${s.week ? `&week=${s.week}` : ""}`;
