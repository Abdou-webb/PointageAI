"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import {
  closedOn,
  closedPeriodsFor,
  logEvent,
  prisma,
  recomputeFor,
  writeAudit,
  type Prisma,
} from "@pointage/db";
import { claimsConflict, type DayClaim } from "@pointage/rules";
import { entryPatchSchema, formatTime, newLineSchema, type EntryPatch, type NewLine } from "@pointage/shared";
import { BusinessError, runAction } from "@/lib/action";
import { documentState, validationProblem, type EntryProblem } from "@/lib/entries";
import { assertDayOpen, assertPeriodOpenForDocument } from "@/lib/guards";
import { enqueueDocument } from "@/lib/queue";
import { requirePermission } from "@/lib/session";
import { frDate } from "@/lib/utils";
import { errorText } from "@/lib/error-text";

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

async function refreshDocumentStatus(tx: Prisma.TransactionClient, documentId: string, reason?: string) {
  const remaining = await tx.timesheetEntry.count({ where: { documentId, status: "TO_REVIEW" } });
  const validated = await tx.timesheetEntry.count({ where: { documentId, status: "VALIDATED" } });
  const status = remaining > 0 ? "TO_REVIEW" : validated > 0 ? "VALIDATED" : "REJECTED";
  await tx.document.update({
    where: { id: documentId },
    data: { status, rejectReason: status === "REJECTED" ? reason : null },
  });
}

type ClaimSource = Omit<DayClaim, "date"> & { workDate: Date };
const claim = (e: ClaimSource): DayClaim => ({ ...e, date: e.workDate.toISOString().slice(0, 10) });
const shiftText = (e: ClaimSource) =>
  e.timeIn != null && e.timeOut != null
    ? `${formatTime(e.timeIn)}–${formatTime(e.timeOut)}`
    : e.absenceCode
      ? `absence ${e.absenceCode}`
      : "durée sans horaires";

/** Correction d'une cellule : tracée, et la semaine de l'employé est recalculée. */
export async function updateEntry(input: EntryPatch) {
  return runAction("updateEntry", async () => {
    const user = await requirePermission("entry:review");
    const patch = entryPatchSchema.parse(input);
    const entry = await prisma.timesheetEntry.findUnique({ where: { id: patch.entryId } });
    if (!entry) throw new BusinessError("Ligne introuvable");

    await prisma.$transaction(async (tx) => {
      // une ligne validée d'un mois clos a déjà été payée ; en attente, elle reste corrigeable
      if (entry.status === "VALIDATED") await assertDayOpen(tx, entry.workDate);
      if (patch.field === "workDate") await assertDayOpen(tx, new Date(`${patch.value}T00:00:00Z`));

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

    return documentState(entry.documentId);
  });
}

export async function validateEntries(documentId: string, ids: string[] | null) {
  return runAction("validateEntries", async () => {
    const user = await requirePermission("entry:review");

    const result = await prisma.$transaction(
      async (tx) => {
        const entries = await tx.timesheetEntry.findMany({
          where: { documentId, status: "TO_REVIEW", ...(ids ? { id: { in: ids } } : {}) },
          orderBy: { workDate: "asc" },
        });
        const closed = await closedPeriodsFor(
          tx,
          entries.map((e) => e.workDate),
        );

        const problems: EntryProblem[] = [];
        const ready: typeof entries = [];
        for (const e of entries) {
          const label = closedOn(closed, e.workDate);
          const p =
            validationProblem(e) ??
            (label &&
              `${label} est clôturée : la faire rouvrir, ou rejeter la ligne si ce jour est déjà sur une autre fiche`);
          if (p) problems.push({ id: e.id, message: p });
          else ready.push(e);
        }

        // lignes déjà validées qui recouvrent celles-ci, veille et lendemain compris (postes de nuit)
        const day = 86_400_000;
        const taken = ready.length
          ? await tx.timesheetEntry.findMany({
              where: {
                status: "VALIDATED",
                employeeId: { in: ready.map((e) => e.employeeId!) },
                workDate: {
                  gte: new Date(Math.min(...ready.map((e) => +e.workDate)) - day),
                  lte: new Date(Math.max(...ready.map((e) => +e.workDate)) + day),
                },
              },
              include: { document: { select: { id: true, filename: true } } },
            })
          : [];
        const ok: typeof entries = [];
        for (const e of ready) {
          const clash = taken.find(
            (t) => t.employeeId === e.employeeId && claimsConflict(claim(t), claim(e)),
          );
          const twin = ok.find((o) => o.employeeId === e.employeeId && claimsConflict(claim(o), claim(e)));
          if (clash) {
            problems.push({
              id: e.id,
              message: `${shiftText(e)} fait double emploi avec ${shiftText(clash)}, déjà validé dans « ${clash.document.filename} »`,
              documentId: clash.document.id === documentId ? undefined : clash.document.id,
            });
          } else if (twin) {
            problems.push({
              id: e.id,
              message: `${shiftText(e)} chevauche ${shiftText(twin)} sur cette fiche`,
            });
          } else ok.push(e);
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
        const locale = await getLocale();
        return {
          validated: ok.length,
          problems: problems.map((p) => ({ ...p, message: errorText(locale, p.message) })),
        };
      },
      { timeout: 30_000 },
    );

    revalidatePath("/documents");
    return { ...result, ...(await documentState(documentId)) };
  });
}

export async function rejectEntries(documentId: string, ids: string[], reason: string) {
  return runAction("rejectEntries", async () => {
    const user = await requirePermission("entry:review");
    if (!reason.trim()) throw new BusinessError("Motif de rejet obligatoire");

    await prisma.$transaction(async (tx) => {
      const entries = await tx.timesheetEntry.findMany({
        where: { documentId, id: { in: ids }, status: { not: "REJECTED" } },
      });
      for (const e of entries) if (e.status === "VALIDATED") await assertDayOpen(tx, e.workDate);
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
      await refreshDocumentStatus(tx, documentId, reason.trim());
    });
    return documentState(documentId);
  });
}

/** Fiche entière refusée (photo illisible, mauvais chantier) : le pointeur voit le motif et la reprend. */
export async function rejectDocument(documentId: string, reason: string) {
  return runAction("rejectDocument", async () => {
    const user = await requirePermission("entry:review");
    const why = reason.trim().slice(0, 300);
    if (why.length < 3) throw new BusinessError("Motif de refus obligatoire : le pointeur le verra.");

    await prisma.$transaction(async (tx) => {
      const doc = await tx.document.findUnique({ where: { id: documentId }, include: { entries: true } });
      if (!doc) throw new BusinessError("Document introuvable");
      if (doc.status === "UPLOADED" || doc.status === "PROCESSING")
        throw new BusinessError("Lecture en cours : attendez la fin avant de refuser la fiche.");
      if (doc.entries.some((e) => e.status === "VALIDATED"))
        throw new BusinessError(
          "Des lignes sont déjà validées : rejetez seulement celles qui posent problème.",
        );

      const pending = doc.entries.filter((e) => e.status === "TO_REVIEW");
      await tx.timesheetEntry.updateMany({
        where: { id: { in: pending.map((e) => e.id) } },
        data: { status: "REJECTED" },
      });
      await tx.document.update({
        where: { id: documentId },
        data: { status: "REJECTED", rejectReason: why },
      });
      await writeAudit(tx, {
        userId: user.id,
        entity: "document",
        entityId: documentId,
        before: { status: doc.status },
        after: { status: "REJECTED" },
        reason: why,
      });
      await recomputeFor(tx, pending);
    });
    revalidatePath("/documents");
    revalidatePath(`/documents/${documentId}/review`);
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
    await prisma.document.update({
      where: { id: documentId },
      data: { status: "PROCESSING", error: null, rejectReason: null },
    });
    await logEvent(prisma, user.id, "document", documentId, "reprocess", doc.source);
    await enqueueDocument(doc.source, documentId);
    revalidatePath(`/documents/${documentId}/review`);
  });
}

/** Ligne oubliée par la lecture, ou fiche illisible saisie à la main : les jours d'un employé en une fois. */
export async function addEntries(documentId: string, input: NewLine) {
  return runAction("addEntries", async () => {
    const user = await requirePermission("entry:review");
    const line = newLineSchema.parse(input);

    await prisma.$transaction(async (tx) => {
      const doc = await tx.document.findUnique({
        where: { id: documentId },
        select: { status: true, sheetDate: true, period: { select: { startDate: true, endDate: true } } },
      });
      if (!doc) throw new BusinessError("Document introuvable");
      if (!["TO_REVIEW", "VALIDATED", "FAILED"].includes(doc.status))
        throw new BusinessError(
          "Cette fiche n'accepte pas de nouvelle ligne : elle est refusée ou en lecture.",
        );
      const emp = await tx.employee.findUnique({
        where: { id: line.employeeId },
        select: { active: true, matricule: true },
      });
      if (!emp?.active) throw new BusinessError("Employé inconnu ou inactif");

      const days = line.days.map((d) => ({ ...d, workDate: new Date(`${d.workDate}T00:00:00Z`) }));
      const from = doc.sheetDate ?? doc.period.startDate;
      const to = doc.sheetDate ? new Date(+from + 6 * 86_400_000) : doc.period.endDate;
      const closed = await closedPeriodsFor(
        tx,
        days.map((d) => d.workDate),
      );
      const codes = new Set((await tx.absenceCode.findMany({ select: { code: true } })).map((c) => c.code));
      for (const d of days) {
        const on = frDate(d.workDate);
        if (d.workDate < from || d.workDate > to)
          throw new BusinessError(`Le ${on} n'est pas sur cette fiche.`);
        const label = closedOn(closed, d.workDate);
        if (label) throw new BusinessError(`Le ${on} appartient à ${label}, déjà clôturée.`);
        if (d.absenceCode && !codes.has(d.absenceCode)) throw new BusinessError("Code absence inconnu");
        const problem = validationProblem({ ...d, employeeId: line.employeeId, declaredMinutes: null });
        if (problem) throw new BusinessError(`Le ${on} : ${problem}.`);
      }
      const already = await tx.timesheetEntry.findFirst({
        where: { documentId, employeeId: line.employeeId, workDate: { in: days.map((d) => d.workDate) } },
        select: { workDate: true },
      });
      if (already)
        throw new BusinessError(
          `${emp.matricule} a déjà une ligne le ${frDate(already.workDate)} sur cette fiche : corrigez-la dans la grille.`,
        );

      for (const d of days) {
        const created = await tx.timesheetEntry.create({
          data: { ...d, documentId, employeeId: line.employeeId, confidence: 1, fieldConfidence: {} },
        });
        await logEvent(
          tx,
          user.id,
          "timesheet_entry",
          created.id,
          "create",
          `${emp.matricule} ${frDate(d.workDate)} ${shiftText(d)}`,
        );
      }
      await recomputeFor(
        tx,
        days.map((d) => ({ employeeId: line.employeeId, workDate: d.workDate })),
      );
      await refreshDocumentStatus(tx, documentId);
    });
    revalidatePath("/documents");
    return documentState(documentId);
  });
}
