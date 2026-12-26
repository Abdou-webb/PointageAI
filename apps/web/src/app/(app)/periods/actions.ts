"use server";

import { revalidatePath } from "next/cache";
import { logEvent, prisma, recomputeFor, writeAudit } from "@pointage/db";
import { buildPayrollCsv, buildPayrollXlsx } from "@pointage/excel";
import { putObject } from "@pointage/storage";
import { BusinessError, runAction } from "@/lib/action";
import { closingBlockers, closingGaps } from "@/lib/closing";
import { payrollRows } from "@/lib/payroll";
import { requirePermission } from "@/lib/session";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** acceptGaps : la RH confirme qu'il n'y a rien à payer pour les semaines sans fiche. */
export async function lockPeriod(periodId: string, acceptGaps: boolean) {
  return runAction("lockPeriod", async () => {
    const user = await requirePermission("period:lock");
    const period = await prisma.payPeriod.findUniqueOrThrow({ where: { id: periodId } });
    if (period.status !== "OPEN") throw new BusinessError("Période déjà verrouillée.");

    const { lines, unread } = await closingBlockers(period);
    if (lines > 0) throw new BusinessError(`${lines} pointage(s) encore à valider sur cette période.`);
    if (unread.length > 0)
      throw new BusinessError(`${unread.length} document(s) pas encore traités ou confirmés.`);
    const gaps = await closingGaps(period);
    if (gaps.length > 0 && !acceptGaps)
      throw new BusinessError(
        `${gaps.length} semaine(s) incomplète(s) : confirmez qu'il n'y a rien à payer.`,
      );

    await prisma.$transaction(async (tx) => {
      await tx.payPeriod.update({
        where: { id: periodId },
        data: { status: "LOCKED", lockedAt: new Date() },
      });
      await writeAudit(tx, {
        userId: user.id,
        entity: "pay_period",
        entityId: periodId,
        before: { status: period.status },
        after: { status: "LOCKED" },
        reason: gaps.length
          ? `semaines incomplètes acceptées : ${gaps.map((g) => `${g.siteName} ${g.week} (${g.covered}/${g.expected})`).join(", ")}`
          : undefined,
      });
    });
    revalidatePath("/periods", "layout");
  });
}

/** Réouverture : réservée à l'admin, motif obligatoire, tracée. */
export async function reopenPeriod(periodId: string, reason: string) {
  return runAction("reopenPeriod", async () => {
    const user = await requirePermission("period:reopen");
    if (reason.trim().length < 5) throw new BusinessError("Motif de réouverture obligatoire.");
    const period = await prisma.payPeriod.findUniqueOrThrow({ where: { id: periodId } });
    if (period.status === "OPEN") throw new BusinessError("Période déjà ouverte.");
    await prisma.$transaction(async (tx) => {
      await tx.payPeriod.update({ where: { id: periodId }, data: { status: "OPEN", lockedAt: null } });
      await writeAudit(tx, {
        userId: user.id,
        entity: "pay_period",
        entityId: periodId,
        before: { status: period.status },
        after: { status: "OPEN" },
        reason,
      });
      // jours arrivés après la clôture : leurs heures n'étaient pas calculées
      const late = await tx.timesheetEntry.findMany({
        where: { status: "TO_REVIEW", workDate: { gte: period.startDate, lte: period.endDate } },
        select: { employeeId: true, workDate: true },
      });
      await recomputeFor(tx, late);
    });
    revalidatePath("/periods", "layout");
  });
}

export async function exportPeriod(periodId: string, format: "csv" | "xlsx") {
  return runAction("exportPeriod", async () => {
    const user = await requirePermission("export:create");
    const period = await prisma.payPeriod.findUniqueOrThrow({
      where: { id: periodId },
      include: { company: true },
    });
    if (period.status === "OPEN") throw new BusinessError("Verrouillez la période avant l'export.");

    const { rows, codes } = await payrollRows(periodId);
    if (!rows.length) throw new BusinessError("Aucun pointage validé sur cette période.");

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const key = `export/${iso(period.startDate)}/${stamp}.${format}`;
    if (format === "csv") {
      await putObject(key, buildPayrollCsv(rows, codes));
    } else {
      const buf = await buildPayrollXlsx(rows, codes, {
        company: period.company.name,
        period: period.label,
        start: iso(period.startDate),
        end: iso(period.endDate),
      });
      await putObject(key, buf);
    }

    const exp = await prisma.$transaction(async (tx) => {
      const e = await tx.export.create({
        data: { periodId, format, storageKey: key, rowCount: rows.length, createdBy: user.id },
      });
      if (period.status !== "EXPORTED") {
        await tx.payPeriod.update({ where: { id: periodId }, data: { status: "EXPORTED" } });
      }
      await logEvent(tx, user.id, "pay_period", periodId, "export", `${format} ${rows.length} employés`);
      return e;
    });
    revalidatePath("/periods", "layout");
    return exp.id;
  });
}

export async function createNextPeriod() {
  return runAction("createNextPeriod", async () => {
    const user = await requirePermission("period:lock");
    const last = await prisma.payPeriod.findFirst({ orderBy: { startDate: "desc" } });
    const company = last ? { id: last.companyId } : await prisma.company.findFirstOrThrow();
    const start = last
      ? new Date(Date.UTC(last.startDate.getUTCFullYear(), last.startDate.getUTCMonth() + 1, 1))
      : new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    const label = start.toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
    const p = await prisma.payPeriod.create({
      data: {
        companyId: company.id,
        label: label.charAt(0).toUpperCase() + label.slice(1),
        startDate: start,
        endDate: end,
      },
    });
    await logEvent(prisma, user.id, "pay_period", p.id, "create", p.label);
    revalidatePath("/periods");
  });
}
