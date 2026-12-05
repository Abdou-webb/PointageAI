import "server-only";
import type { PayrollRow } from "@pointage/excel";
import { prisma } from "@pointage/db";

/** Agrégation par employé des pointages VALIDÉS d'une période. */
export async function payrollRows(periodId: string): Promise<{ rows: PayrollRow[]; codes: string[] }> {
  const period = await prisma.payPeriod.findUniqueOrThrow({ where: { id: periodId } });
  const entries = await prisma.timesheetEntry.findMany({
    where: {
      status: "VALIDATED",
      workDate: { gte: period.startDate, lte: period.endDate },
      employeeId: { not: null },
    },
    include: { employee: { include: { site: { select: { name: true } } } } },
  });
  const codes = (
    await prisma.absenceCode.findMany({ where: { code: { not: "P" } }, orderBy: { code: "asc" } })
  ).map((c) => c.code);

  const byEmp = new Map<string, PayrollRow & { _days: Set<string> }>();
  for (const e of entries) {
    const emp = e.employee!;
    let row = byEmp.get(emp.id);
    if (!row) {
      row = {
        matricule: emp.matricule,
        fullName: emp.fullName,
        cin: emp.cin,
        cnss: emp.cnss,
        site: emp.site.name,
        daysWorked: 0,
        normalHours: 0,
        overtime25: 0,
        overtime50: 0,
        overtime100: 0,
        absences: {},
        _days: new Set(),
      };
      byEmp.set(emp.id, row);
    }
    const day = e.workDate.toISOString().slice(0, 10);
    const worked =
      e.normalHours.toNumber() + e.overtime25.toNumber() + e.overtime50.toNumber() + e.overtime100.toNumber();
    if (worked > 0) row._days.add(day);
    row.normalHours += e.normalHours.toNumber();
    row.overtime25 += e.overtime25.toNumber();
    row.overtime50 += e.overtime50.toNumber();
    row.overtime100 += e.overtime100.toNumber();
    if (e.absenceCode && e.absenceCode !== "P")
      row.absences[e.absenceCode] = (row.absences[e.absenceCode] ?? 0) + 1;
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  const rows = [...byEmp.values()]
    .map(({ _days, ...r }) => ({
      ...r,
      daysWorked: _days.size,
      normalHours: round(r.normalHours),
      overtime25: round(r.overtime25),
      overtime50: round(r.overtime50),
      overtime100: round(r.overtime100),
    }))
    .sort((a, b) => a.matricule.localeCompare(b.matricule));
  return { rows, codes };
}
