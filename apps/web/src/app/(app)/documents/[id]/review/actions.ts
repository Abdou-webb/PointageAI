"use server";

import { revalidatePath } from "next/cache";
import { logEvent, prisma, recomputeFor, recomputeWeek, writeAudit, type Prisma } from "@pointage/db";
import { entryPatchSchema, type EntryPatch } from "@pointage/shared";
import { BusinessError, runAction } from "@/lib/action";
import { entryInclude, entryOrder, toRow, validationProblem } from "@/lib/entries";
import { assertPeriodOpenForDocument } from "@/lib/guards";
import { enqueueDocument } from "@/lib/queue";
import { requirePermission } from "@/lib/session";

// champ éditable -> clé dans field_confidence
const CONF_KEY: Record<EntryPatch["field"], string> = {
  employeeId: "employee",
  workDate: "work_date",
  timeIn: "time_in",
  timeOut: "time_out",
  breakMinutes: "break",
  nightShift: "night_shift",
  absenceCode: "absence",
};

async function documentRows(documentId: string) {
  const entries = await prisma.timesheetEntry.findMany({
    where: { documentId },
    include: entryInclude,
    orderBy: entryOrder,
  });
  return entries.map(toRow);
}

async function refreshDocumentStatus(tx: Prisma.TransactionClient, documentId: string) {
  const remaining = await tx.timesheetEntry.count({ where: { documentId, status: "TO_REVIEW" } });
  const validated = await tx.timesheetEntry.count({ where: { documentId, status: "VALIDATED" } });
  const status = remaining > 0 ? "TO_REVIEW" : validated > 0 ? "VALIDATED" : "REJECTED";
  await tx.document.update({ where: { id: documentId }, data: { status } });
}

/** Correction d'une cellule : tracée, et la semaine de l'employé est recalculée. */
export async function updateEntry(input: EntryPatch) {
  return runAction("updateEntry", async () => {
    const user = await requirePermission("entry:review");
    const patch = entryPatchSchema.parse(input);
    const entry = await prisma.timesheetEntry.findUnique({ where: { id: patch.entryId } });
    if (!entry) throw new BusinessError("Ligne introuvable");

    await prisma.$transaction(async (tx) => {
      await assertPeriodOpenForDocument(tx, entry.documentId);

      let value: unknown = patch.value;
      if (patch.field === "workDate") value = new Date(`${patch.value}T00:00:00Z`);
      if (patch.field === "employeeId" && patch.value) {
        const emp = await tx.employee.findUnique({ where: { id: patch.value }, select: { active: true } });
        if (!emp?.active) throw new BusinessError("Employé inconnu ou inactif");
      }
      if (patch.field === "absenceCode" && patch.value) {
        const code = await tx.absenceCode.findUnique({ where: { code: patch.value } });
        if (!code) throw new BusinessError("Code absence inconnu");
      }

      // valeur revue par un humain : confiance 1 sur ce champ
      const fc = { ...((entry.fieldConfidence ?? {}) as Record<string, number>), [CONF_KEY[patch.field]]: 1 };
      const confidence = Math.min(
        ...Object.entries(fc)
          .filter(([k]) => k !== "signature")
          .map(([, v]) => v),
      );
      const data: Prisma.TimesheetEntryUncheckedUpdateInput = {
        [patch.field]: value,
        fieldConfidence: fc,
        confidence,
        // une ligne validée qu'on modifie doit être revalidée
        ...(entry.status === "VALIDATED"
          ? { status: "TO_REVIEW", validatedAt: null, validatedBy: null }
          : {}),
      };

      try {
        await tx.timesheetEntry.update({ where: { id: entry.id }, data });
      } catch (e) {
        if ((e as { code?: string }).code === "P2002")
          throw new BusinessError("Cet employé a déjà une ligne ce jour-là dans ce document");
        throw e;
      }
      await writeAudit(tx, {
        userId: user.id,
        entity: "timesheet_entry",
        entityId: entry.id,
        before: {
          [patch.field]: entry[patch.field],
          ...(entry.status === "VALIDATED" ? { status: entry.status } : {}),
        },
        after: { [patch.field]: value, ...(entry.status === "VALIDATED" ? { status: "TO_REVIEW" } : {}) },
      });

      const updated = await tx.timesheetEntry.findUniqueOrThrow({ where: { id: entry.id } });
      await recomputeFor(tx, [
        { employeeId: entry.employeeId, workDate: entry.workDate },
        { employeeId: updated.employeeId, workDate: updated.workDate },
      ]);
      await refreshDocumentStatus(tx, entry.documentId);
    });

    return documentRows(entry.documentId);
  });
}

export async function validateEntries(documentId: string, ids: string[] | null) {
  return runAction("validateEntries", async () => {
    const user = await requirePermission("entry:review");

    const result = await prisma.$transaction(
      async (tx) => {
        await assertPeriodOpenForDocument(tx, documentId);
        const entries = await tx.timesheetEntry.findMany({
          where: { documentId, status: "TO_REVIEW", ...(ids ? { id: { in: ids } } : {}) },
        });

        const problems: { id: string; message: string }[] = [];
        const ok: typeof entries = [];
        for (const e of entries) {
          const p = validationProblem(e);
          if (p) problems.push({ id: e.id, message: p });
          else ok.push(e);
        }

        // même employé / jour / heure déjà validé depuis un autre document
        if (ok.length) {
          const clashes = await tx.timesheetEntry.findMany({
            where: {
              status: "VALIDATED",
              documentId: { not: documentId },
              OR: ok.map((e) => ({ employeeId: e.employeeId, workDate: e.workDate })),
            },
            select: {
              employeeId: true,
              workDate: true,
              timeIn: true,
              document: { select: { filename: true } },
            },
          });
          for (const c of clashes) {
            const idx = ok.findIndex(
              (e) => e.employeeId === c.employeeId && +e.workDate === +c.workDate && e.timeIn === c.timeIn,
            );
            if (idx >= 0) {
              problems.push({ id: ok[idx]!.id, message: `déjà validé dans « ${c.document.filename} »` });
              ok.splice(idx, 1);
            }
          }
        }

        const now = new Date();
        await tx.timesheetEntry.updateMany({
          where: { id: { in: ok.map((e) => e.id) } },
          data: { status: "VALIDATED", validatedBy: user.id, validatedAt: now },
        });
        await tx.auditLog.createMany({
          data: ok.map((e) => ({
            userId: user.id,
            entity: "timesheet_entry",
            entityId: e.id,
            field: "status",
            oldValue: "TO_REVIEW",
            newValue: "VALIDATED",
          })),
        });
        await recomputeFor(tx, ok);
        await refreshDocumentStatus(tx, documentId);
        return { validated: ok.length, problems };
      },
      { timeout: 30_000 },
    );

    revalidatePath("/documents");
    return { ...result, rows: await documentRows(documentId) };
  });
}

export async function rejectEntries(documentId: string, ids: string[], reason: string) {
  return runAction("rejectEntries", async () => {
    const user = await requirePermission("entry:review");
    if (!reason.trim()) throw new BusinessError("Motif de rejet obligatoire");

    await prisma.$transaction(async (tx) => {
      await assertPeriodOpenForDocument(tx, documentId);
      const entries = await tx.timesheetEntry.findMany({
        where: { documentId, id: { in: ids }, status: { not: "REJECTED" } },
      });
      await tx.timesheetEntry.updateMany({
        where: { id: { in: entries.map((e) => e.id) } },
        data: { status: "REJECTED" },
      });
      await tx.auditLog.createMany({
        data: entries.map((e) => ({
          userId: user.id,
          entity: "timesheet_entry",
          entityId: e.id,
          field: "status",
          oldValue: e.status,
          newValue: "REJECTED",
          reason,
        })),
      });
      await recomputeFor(tx, entries);
      await refreshDocumentStatus(tx, documentId);
    });
    return documentRows(documentId);
  });
}

/** Relance l'OCR (nouveau gabarit, moteur mis à jour) : les lignes non validées sont recréées. */
export async function reprocessDocument(documentId: string) {
  return runAction("reprocessDocument", async () => {
    const user = await requirePermission("entry:review");
    const doc = await prisma.document.findUnique({ where: { id: documentId } });
    if (!doc) throw new BusinessError("Document introuvable");
    if (doc.purgedAt) throw new BusinessError("Fichier source purgé : retraitement impossible");
    await assertPeriodOpenForDocument(prisma, documentId);
    await prisma.document.update({ where: { id: documentId }, data: { status: "PROCESSING", error: null } });
    await logEvent(prisma, user.id, "document", documentId, "reprocess", doc.source);
    await enqueueDocument(doc.source, documentId);
    revalidatePath(`/documents/${documentId}/review`);
  });
}

/** Ajout manuel d'une ligne oubliée par l'OCR. */
export async function addEntry(documentId: string, employeeId: string, workDate: string) {
  return runAction("addEntry", async () => {
    const user = await requirePermission("entry:review");
    const e = await prisma.$transaction(async (tx) => {
      await assertPeriodOpenForDocument(tx, documentId);
      const created = await tx.timesheetEntry.create({
        data: {
          documentId,
          employeeId,
          workDate: new Date(`${workDate}T00:00:00Z`),
          confidence: 1,
          fieldConfidence: {},
        },
      });
      await logEvent(tx, user.id, "timesheet_entry", created.id, "create", `${employeeId} ${workDate}`);
      await refreshDocumentStatus(tx, documentId);
      return created;
    });
    await recomputeWeek(prisma, employeeId, e.workDate);
    return documentRows(documentId);
  });
}
