import "server-only";
import { legalAlerts, prisma, type PayPeriod } from "@pointage/db";
import { hoursVariance, LATE_STATES, type HoursTotal } from "@pointage/shared";
import { siteCoverage } from "./coverage";
import { payrollRows } from "./payroll";
import { isoDay, today } from "./utils";

/** Ce qui interdit la clôture : des lignes ou des fiches dont le sort n'est pas décidé. */
export async function closingBlockers(period: PayPeriod) {
  const within = { gte: period.startDate, lte: period.endDate };
  const [pending, unread] = await Promise.all([
    prisma.document.findMany({
      where: { entries: { some: { status: "TO_REVIEW", workDate: within } } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        filename: true,
        site: { select: { name: true } },
        _count: { select: { entries: { where: { status: "TO_REVIEW", workDate: within } } } },
      },
    }),
    // une fiche à cheval, rangée dans l'autre mois, peut aussi porter des jours de celui-ci
    prisma.document.findMany({
      where: {
        status: { in: ["UPLOADED", "PROCESSING", "MAPPING_REQUIRED", "PREVIEW"] },
        OR: [
          { periodId: period.id },
          {
            sheetDate: {
              gte: new Date(period.startDate.getTime() - 6 * 86_400_000),
              lte: period.endDate,
            },
          },
        ],
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, filename: true, status: true, site: { select: { name: true } } },
    }),
  ]);
  return { pending, unread, lines: pending.reduce((n, d) => n + d._count.entries, 0) };
}

/** Semaines sans toutes leurs lignes, y compris celles qui ne sont pas encore finies. */
export async function closingGaps(period: PayPeriod) {
  const sites = await siteCoverage(period);
  return sites.flatMap((s) =>
    s.weeks
      .filter((w) => LATE_STATES.includes(w.state) || w.state === "upcoming")
      .map((w) => ({ ...w, siteId: s.id, siteName: s.name })),
  );
}

async function totals(periodId: string): Promise<HoursTotal[]> {
  const { rows } = await payrollRows(periodId);
  return rows.map((r) => ({
    matricule: r.matricule,
    fullName: r.fullName,
    hours: Math.round((r.normalHours + r.overtime25 + r.overtime50 + r.overtime100) * 100) / 100,
  }));
}

export async function closingReview(period: PayPeriod) {
  const previous = await prisma.payPeriod.findFirst({
    where: { companyId: period.companyId, startDate: { lt: period.startDate } },
    orderBy: { startDate: "desc" },
  });
  const [blockers, gaps, now, before, alerts, unpaid] = await Promise.all([
    closingBlockers(period),
    closingGaps(period),
    totals(period.id),
    previous ? totals(previous.id) : [],
    legalAlerts(prisma, { from: period.startDate, to: period.endDate }),
    prisma.employee.findMany({
      where: {
        active: true,
        entries: {
          none: { status: "VALIDATED", workDate: { gte: period.startDate, lte: period.endDate } },
        },
      },
      orderBy: { matricule: "asc" },
      select: { id: true, matricule: true, fullName: true, site: { select: { name: true } } },
    }),
  ]);
  return {
    ...blockers,
    gaps,
    alerts,
    unpaid,
    paid: now.length,
    hours: now.reduce((n, r) => n + r.hours, 0),
    // premier mois saisi dans l'application : rien à comparer
    previous: previous && before.length ? previous.label : null,
    variance: before.length ? hoursVariance(now, before) : [],
    over: isoDay(period.endDate) < today(),
  };
}
