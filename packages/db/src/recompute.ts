import { computeEntries, weekKey, type Alert } from "@pointage/rules";
import type { Tx } from "./client";
import { closedOn, closedPeriods } from "./periods";
import { holidaySet, ruleConfigForSite } from "./rules";

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Recalcule heures normales / HS de la semaine d'un employé.
 * À appeler après toute modification d'horaire : les HS dépendent du cumul hebdo,
 * donc corriger le lundi peut changer le résultat du vendredi.
 *
 * Une semaine à cheval sur deux mois peut toucher une période déjà close : ses lignes validées
 * entrent dans le cumul mais ne sont plus réécrites, et ses lignes en attente sont ignorées.
 */
export async function recomputeWeek(tx: Tx, employeeId: string, date: Date): Promise<Alert[]> {
  const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { siteId: true } });
  if (!employee) return [];
  const cfg = await ruleConfigForSite(tx, employee.siteId);

  const start = new Date(`${weekKey(day(date), cfg.weekStartsOn)}T00:00:00Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);

  const closed = await closedPeriods(tx, start, end);
  const all = await tx.timesheetEntry.findMany({
    where: {
      employeeId,
      workDate: { gte: start, lte: end },
      status: { not: "REJECTED" },
      manualHours: false,
    },
    select: {
      id: true,
      workDate: true,
      timeIn: true,
      timeOut: true,
      breakMinutes: true,
      nightShift: true,
      absenceCode: true,
      declaredMinutes: true,
      status: true,
    },
  });
  const frozen = new Set(all.filter((e) => closedOn(closed, e.workDate)).map((e) => e.id));
  const entries = all.filter((e) => !frozen.has(e.id) || e.status === "VALIDATED");
  if (!entries.length) return [];

  const result = computeEntries(
    entries.map((e) => ({ ...e, id: e.id, date: day(e.workDate) })),
    cfg,
    await holidaySet(tx, start, end),
  );

  await Promise.all(
    result.entries
      .filter((r) => !frozen.has(r.id))
      .map((r) =>
        tx.timesheetEntry.update({
          where: { id: r.id },
          data: {
            normalHours: r.normalHours,
            overtime25: r.overtime[25],
            overtime50: r.overtime[50],
            overtime100: r.overtime[100],
          },
        }),
      ),
  );
  return result.alerts;
}

/** Recalcule toutes les semaines touchées par une liste de lignes (import, validation par lot). */
export async function recomputeFor(tx: Tx, rows: { employeeId: string | null; workDate: Date }[]) {
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.employeeId) continue;
    const k = `${r.employeeId}|${weekKey(day(r.workDate))}`;
    if (seen.has(k)) continue;
    seen.add(k);
    await recomputeWeek(tx, r.employeeId, r.workDate);
  }
}
