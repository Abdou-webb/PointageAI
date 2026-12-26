import "server-only";
import { holidaySet, prisma } from "@pointage/db";
import {
  addDays,
  coverageState,
  hasWorkday,
  LATE_STATES,
  mondayOf,
  weeksOf,
  type CoverageState,
} from "@pointage/shared";
import { isoDay, today } from "./utils";

export interface WeekCell {
  /** lundi, AAAA-MM-JJ */
  week: string;
  state: CoverageState;
  covered: number;
  expected: number;
  /** employés actifs sans aucune ligne cette semaine */
  without: string[];
}

export interface SiteCoverage {
  id: string;
  name: string;
  weeks: WeekCell[];
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Ce qui est arrivé, site par site et semaine par semaine, sur une période.
 * On compte les employés et non les fichiers : un site peut envoyer deux fiches, ou un seul
 * classeur pour le mois. Une fiche papier vaut pour sa semaine entière, un classeur seulement
 * pour les jours de la période.
 */
export async function siteCoverage(
  period: { startDate: Date; endDate: Date },
  siteIds?: string[],
): Promise<SiteCoverage[]> {
  const from = isoDay(period.startDate);
  const to = isoDay(period.endDate);
  const weeks = weeksOf(from, to);
  const span = { gte: day(weeks[0]!), lte: day(addDays(weeks.at(-1)!, 6)) };

  const [sites, entries, docs, holidays] = await Promise.all([
    prisma.site.findMany({
      where: siteIds ? { id: { in: siteIds } } : {},
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        type: true,
        employees: { where: { active: true }, select: { id: true } },
      },
    }),
    prisma.timesheetEntry.findMany({
      where: {
        workDate: span,
        status: { not: "REJECTED" },
        employee: { active: true, ...(siteIds ? { siteId: { in: siteIds } } : {}) },
      },
      select: { employeeId: true, workDate: true, status: true, document: { select: { source: true } } },
    }),
    prisma.document.findMany({
      where: {
        ...(siteIds ? { siteId: { in: siteIds } } : {}),
        status: { not: "VALIDATED" },
        OR: [
          { source: "SCAN", sheetDate: span },
          {
            source: "EXCEL",
            status: { in: ["UPLOADED", "PROCESSING", "MAPPING_REQUIRED", "PREVIEW"] },
            period: { startDate: { lte: period.endDate }, endDate: { gte: period.startDate } },
          },
        ],
      },
      select: {
        siteId: true,
        source: true,
        status: true,
        sheetDate: true,
        createdAt: true,
        period: { select: { startDate: true, endDate: true } },
      },
    }),
    holidaySet(prisma, span.gte, span.lte),
  ]);
  // une fiche refusée est remplacée dès qu'une autre, plus récente, existe pour la même semaine
  const good = await prisma.document.findMany({
    where: { source: "SCAN", sheetDate: span, status: { notIn: ["REJECTED", "FAILED"] } },
    select: { siteId: true, sheetDate: true, createdAt: true },
  });

  // employé + semaine -> une ligne reste à valider ?
  const seen = new Map<string, boolean>();
  for (const e of entries) {
    const d = isoDay(e.workDate);
    if (e.document.source !== "SCAN" && (d < from || d > to)) continue;
    const k = `${e.employeeId}|${mondayOf(d)}`;
    seen.set(k, (seen.get(k) ?? false) || e.status === "TO_REVIEW");
  }

  const now = today();
  return sites.map((s) => ({
    id: s.id,
    name: s.name,
    weeks: weeks.map((week): WeekCell => {
      const end = addDays(week, 6);
      const first = week < from ? from : week;
      const last = end > to ? to : end;
      const mine = docs.filter((d) =>
        d.siteId !== s.id
          ? false
          : d.source === "SCAN"
            ? mondayOf(isoDay(d.sheetDate!)) === week
            : isoDay(d.period.startDate) <= last && isoDay(d.period.endDate) >= first,
      );
      const replaced = (sentAt: Date) =>
        good.some(
          (g) => g.siteId === s.id && mondayOf(isoDay(g.sheetDate!)) === week && g.createdAt > sentAt,
        );
      const present = s.employees.filter((e) => seen.has(`${e.id}|${week}`));
      const count = (...st: string[]) => mine.filter((d) => st.includes(d.status)).length;

      return {
        week,
        covered: present.length,
        expected: s.employees.length,
        without: s.employees.filter((e) => !present.includes(e)).map((e) => e.id),
        state: coverageState({
          expected: s.employees.length,
          covered: present.length,
          pending: present.some((e) => seen.get(`${e.id}|${week}`)),
          docs: {
            reading: count("UPLOADED", "PROCESSING", "MAPPING_REQUIRED", "PREVIEW"),
            review: count("TO_REVIEW"),
            redo: mine.filter(
              (d) => (d.status === "REJECTED" || d.status === "FAILED") && !replaced(d.createdAt),
            ).length,
          },
          worked: hasWorkday(first, last, s.type === "SIEGE", holidays),
          over: end < now,
        }),
      };
    }),
  }));
}

export interface LateWeek extends WeekCell {
  siteId: string;
  siteName: string;
  periodId: string;
}

/** Semaines terminées qui manquent encore, sur toutes les périodes ouvertes. */
export async function lateWeeks(siteIds?: string[]): Promise<LateWeek[]> {
  if (siteIds && !siteIds.length) return [];
  const periods = await prisma.payPeriod.findMany({
    where: { status: "OPEN", startDate: { lte: day(today()) } },
    orderBy: { startDate: "asc" },
  });
  const out = new Map<string, LateWeek>();
  for (const p of periods) {
    for (const s of await siteCoverage(p, siteIds)) {
      for (const w of s.weeks) {
        // semaine à cheval sur deux mois ouverts : signalée une fois
        const k = `${s.id}|${w.week}`;
        if (LATE_STATES.includes(w.state) && !out.has(k))
          out.set(k, { ...w, siteId: s.id, siteName: s.name, periodId: p.id });
      }
    }
  }
  return [...out.values()];
}
