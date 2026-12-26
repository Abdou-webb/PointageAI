import { checkAnnualOvertime, computeEntries, weekKey, type RuleConfig } from "@pointage/rules";
import type { Tx } from "./client";
import { ruleConfigForSite } from "./rules";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export interface LegalAlert {
  employeeId: string;
  matricule: string;
  fullName: string;
  kind: "daily_hours" | "weekly_hours" | "annual_overtime";
  /** jour, premier jour de la semaine, ou année */
  when: string;
  hours: number;
  limit: number;
}

/**
 * Dépassements des plafonds réglés dans « Règles » (jour, semaine, contingent annuel d'HS).
 * Les lignes à valider comptent aussi : l'alerte sert justement à vérifier avant de valider.
 */
export async function legalAlerts(
  tx: Tx,
  { from, to, employeeIds }: { from: Date; to: Date; employeeIds?: string[] },
): Promise<LegalAlert[]> {
  if (employeeIds && !employeeIds.length) return [];
  const who = employeeIds ? { in: employeeIds } : { not: null };

  // semaines complètes aux deux bouts, sinon le cumul hebdo est faux
  const entries = await tx.timesheetEntry.findMany({
    where: {
      employeeId: who,
      status: { not: "REJECTED" },
      manualHours: false,
      workDate: { gte: plusDays(from, -6), lte: plusDays(to, 6) },
    },
    select: {
      id: true,
      employeeId: true,
      workDate: true,
      timeIn: true,
      timeOut: true,
      breakMinutes: true,
      nightShift: true,
      declaredMinutes: true,
    },
  });
  const year = to.getUTCFullYear();
  const sums = await tx.timesheetEntry.groupBy({
    by: ["employeeId"],
    where: {
      employeeId: who,
      status: { not: "REJECTED" },
      workDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) },
    },
    _sum: { overtime25: true, overtime50: true, overtime100: true },
  });

  const byEmployee = new Map<string, typeof entries>();
  for (const e of entries) {
    const list = byEmployee.get(e.employeeId!) ?? [];
    list.push(e);
    byEmployee.set(e.employeeId!, list);
  }
  const yearOt = new Map(
    sums.map((s) => [
      s.employeeId!,
      Number(s._sum.overtime25 ?? 0) + Number(s._sum.overtime50 ?? 0) + Number(s._sum.overtime100 ?? 0),
    ]),
  );

  const people = await tx.employee.findMany({
    where: { id: { in: [...new Set([...byEmployee.keys(), ...yearOt.keys()])] } },
    select: { id: true, matricule: true, fullName: true, siteId: true },
    orderBy: { matricule: "asc" },
  });
  const configs = new Map<string, RuleConfig>();
  for (const siteId of new Set(people.map((p) => p.siteId))) {
    configs.set(siteId, await ruleConfigForSite(tx, siteId));
  }

  const out: LegalAlert[] = [];
  for (const p of people) {
    const cfg = configs.get(p.siteId)!;
    const base = { employeeId: p.id, matricule: p.matricule, fullName: p.fullName };
    const first = iso(from);
    const last = iso(to);
    const firstWeek = weekKey(first, cfg.weekStartsOn);

    const { alerts } = computeEntries(
      (byEmployee.get(p.id) ?? []).map((e) => ({ ...e, date: iso(e.workDate) })),
      cfg,
    );
    for (const a of alerts) {
      if (a.kind === "daily_hours" && a.date >= first && a.date <= last) {
        out.push({ ...base, kind: a.kind, when: a.date, hours: a.hours, limit: cfg.alerts.maxDailyHours });
      } else if (a.kind === "weekly_hours" && a.week >= firstWeek && a.week <= last) {
        out.push({ ...base, kind: a.kind, when: a.week, hours: a.hours, limit: cfg.alerts.maxWeeklyHours });
      }
    }

    const annual = checkAnnualOvertime(Math.round((yearOt.get(p.id) ?? 0) * 100) / 100, cfg);
    if (annual?.kind === "annual_overtime") {
      out.push({ ...base, kind: annual.kind, when: String(year), hours: annual.hours, limit: annual.cap });
    }
  }
  return out;
}
