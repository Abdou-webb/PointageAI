"use server";

import { redirect } from "next/navigation";
import { logEvent, prisma, recomputeFor, type Prisma } from "@pointage/db";
import type { ImportPreview, SheetInspection } from "@pointage/excel";
import { excelMappingSchema, type ExcelMapping } from "@pointage/shared";
import { BusinessError, runAction } from "@/lib/action";
import { assertPeriodOpenForDocument } from "@/lib/guards";
import { enqueueDocument } from "@/lib/queue";
import { requirePermission } from "@/lib/session";

async function latestResults(documentId: string) {
  const job = await prisma.extractionJob.findFirst({
    where: { documentId, status: "DONE" },
    orderBy: { createdAt: "desc" },
    include: { results: true },
  });
  const inspection = job?.results.find((r) => r.page === 0)?.raw as { sheets: SheetInspection[] } | undefined;
  const preview = job?.results.find((r) => r.page === 1)?.raw as
    (ImportPreview & { mapping: ExcelMapping }) | undefined;
  return { inspection, preview };
}

/** Enregistre le format (réutilisé automatiquement pour les fichiers suivants) et relance le parsing. */
export async function saveMapping(
  documentId: string,
  name: string,
  sheetName: string,
  mapping: ExcelMapping,
) {
  return runAction("saveMapping", async () => {
    const user = await requirePermission("import:map");
    const parsed = excelMappingSchema.parse(mapping);
    const fields = Object.values(parsed.columns);
    if (!fields.includes("matricule")) throw new BusinessError("La colonne Matricule est obligatoire.");
    if (parsed.layout === "daily" && !fields.includes("date"))
      throw new BusinessError("La colonne Date est obligatoire pour un fichier ligne par jour.");

    const { inspection } = await latestResults(documentId);
    const sheet = inspection?.sheets.find((s) => s.name === sheetName) ?? inspection?.sheets[0];
    if (!sheet) throw new BusinessError("Classeur non analysé : relancez le dépôt.");

    await assertPeriodOpenForDocument(prisma, documentId);
    const template = await prisma.sheetTemplate.upsert({
      where: { fingerprint: sheet.fingerprint },
      update: { columnMapping: parsed, name: name || undefined },
      create: {
        name: name || `Format Excel ${new Date().toISOString().slice(0, 10)}`,
        kind: "EXCEL",
        fingerprint: sheet.fingerprint,
        columnMapping: parsed,
      },
    });
    await prisma.document.update({
      where: { id: documentId },
      data: { templateId: template.id, status: "PROCESSING" },
    });
    await logEvent(prisma, user.id, "sheet_template", template.id, "column_mapping", JSON.stringify(parsed));
    await enqueueDocument("EXCEL", documentId);
  });
}

/** Écrit les lignes valides de l'aperçu en une seule transaction. */
export async function confirmImport(documentId: string) {
  const res = await runAction("confirmImport", async () => {
    const user = await requirePermission("import:map");
    const doc = await prisma.document.findUnique({ where: { id: documentId } });
    if (!doc || doc.status !== "PREVIEW")
      throw new BusinessError("Aucun aperçu à confirmer pour ce document.");
    const { preview } = await latestResults(documentId);
    if (!preview?.valid.length) throw new BusinessError("Aucune ligne valide à importer.");

    const rows: Prisma.TimesheetEntryCreateManyInput[] = preview.valid.map((r) => ({
      documentId,
      employeeId: r.employeeId,
      rawMatricule: r.matricule,
      rawName: r.fullName,
      workDate: new Date(`${r.date}T00:00:00Z`),
      timeIn: r.timeIn,
      timeOut: r.timeOut,
      nightShift: r.nightShift,
      breakMinutes: r.breakMinutes,
      declaredMinutes: r.declaredMinutes,
      absenceCode: r.absenceCode,
      manualHours: r.manualHours,
      // format "totaux" : heures reprises telles quelles, HS comptées à 25 % faute de détail
      ...(r.manualHours
        ? { normalHours: (r.normalMinutes ?? 0) / 60, overtime25: (r.overtimeMinutes ?? 0) / 60 }
        : {}),
      confidence: 1,
      rowIndex: r.row,
      status: "TO_REVIEW" as const,
    }));

    await prisma.$transaction(
      async (tx) => {
        await assertPeriodOpenForDocument(tx, documentId);
        await tx.timesheetEntry.deleteMany({ where: { documentId, status: "TO_REVIEW" } });
        await tx.timesheetEntry.createMany({ data: rows });
        await recomputeFor(
          tx,
          rows.map((r) => ({ employeeId: r.employeeId ?? null, workDate: r.workDate as Date })),
        );
        await tx.document.update({ where: { id: documentId }, data: { status: "TO_REVIEW" } });
        await logEvent(
          tx,
          user.id,
          "document",
          documentId,
          "import_confirmed",
          `${rows.length} lignes, ${preview.errors.length} rejetées`,
        );
      },
      { timeout: 60_000 },
    );
    return rows.length;
  });
  if (res.ok) redirect(`/documents/${documentId}/review`);
  return res;
}
