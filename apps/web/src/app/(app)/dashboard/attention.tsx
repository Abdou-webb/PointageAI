import { AlertTriangle, CalendarSearch, CalendarX } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { useTranslations } from "next-intl";
import { legalAlerts, prisma } from "@pointage/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { alertText } from "@/lib/alert-text";
import { lateWeeks, type LateWeek } from "@/lib/coverage";
import { frDate } from "@/lib/utils";

const SHOWN = 6;

/** Ce qui fausserait la paie si personne ne le regardait : fiches absentes, jours hors période, plafonds. */
export async function Attention() {
  const t = await getTranslations("dashboard");
  const tc = await getTranslations("common");
  const ta = await getTranslations("alerts");
  const periods = await prisma.payPeriod.findMany({
    select: { id: true, label: true, status: true, startDate: true, endDate: true },
  });
  const open = periods.filter((p) => p.status === "OPEN");
  const closed = periods.filter((p) => p.status !== "OPEN");

  const [late, alerts, weeks] = await Promise.all([
    closed.length
      ? prisma.timesheetEntry.groupBy({
          by: ["documentId"],
          where: {
            status: "TO_REVIEW",
            OR: closed.map((p) => ({ workDate: { gte: p.startDate, lte: p.endDate } })),
          },
          _count: true,
        })
      : [],
    open.length
      ? legalAlerts(prisma, {
          from: new Date(Math.min(...open.map((p) => +p.startDate))),
          to: new Date(Math.max(...open.map((p) => +p.endDate))),
        })
      : [],
    lateWeeks(),
  ]);
  if (!late.length && !alerts.length && !weeks.length) return null;

  const docs = await prisma.document.findMany({
    where: { id: { in: late.map((l) => l.documentId) } },
    select: { id: true, filename: true, site: { select: { name: true } } },
  });

  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      {weeks.length > 0 && <MissingSheets weeks={weeks} />}
      {late.length > 0 && (
        <Card className="border-amber-300">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarX className="size-4 text-amber-600" /> {t("lateDays")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-slate-600">{t("lateDaysHelp")}</p>
            <ul className="space-y-1">
              {docs.slice(0, SHOWN).map((d) => (
                <li key={d.id}>
                  <Link className="text-brand-600 hover:underline" href={`/documents/${d.id}/review`}>
                    {d.filename}
                  </Link>{" "}
                  <span className="text-slate-500">
                    · {d.site.name} ·{" "}
                    {tc("lineCount", { n: late.find((l) => l.documentId === d.id)?._count ?? 0 })}
                  </span>
                </li>
              ))}
            </ul>
            {docs.length > SHOWN && (
              <p className="text-xs text-slate-500">{tc("others", { n: docs.length - SHOWN })}</p>
            )}
          </CardContent>
        </Card>
      )}
      {alerts.length > 0 && (
        <Card className="border-amber-300">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-600" /> {t("limits", { n: alerts.length })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {alerts.slice(0, SHOWN).map((a) => (
                <li key={`${a.employeeId}-${a.kind}-${a.when}`}>
                  <Link
                    className="text-brand-600 hover:underline"
                    href={`/timesheets?employee=${a.employeeId}${periodOf(open, a.when)}`}
                  >
                    {a.matricule} · {a.fullName}
                  </Link>{" "}
                  <span className="text-slate-600">{alertText(ta, a)}</span>
                </li>
              ))}
            </ul>
            {alerts.length > SHOWN && (
              <p className="mt-2 text-xs text-slate-500">{tc("others", { n: alerts.length - SHOWN })}</p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function MissingSheets({ weeks }: { weeks: LateWeek[] }) {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");
  const sites = [...new Set(weeks.map((w) => w.siteId))].map((id) => weeks.filter((w) => w.siteId === id));
  return (
    <Card className="border-amber-300">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarSearch className="size-4 text-amber-600" /> {t("missing", { n: weeks.length })}
        </CardTitle>
        <Link href="/tracking" className="text-sm text-brand-600 hover:underline">
          {t("tracking")}
        </Link>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2 text-sm">
          {sites.map((list) => (
            <li key={list[0]!.siteId}>
              <span className="font-medium text-slate-900">{list[0]!.siteName}</span>
              <span className="text-slate-600">{t("weeksOf")} </span>
              {list.slice(0, SHOWN).map((w, i) => (
                <span key={w.week}>
                  {i > 0 && ", "}
                  <Link
                    className="tabular text-brand-600 hover:underline"
                    href={`/tracking?period=${w.periodId}&site=${w.siteId}&week=${w.week}`}
                  >
                    {frDate(w.week, { year: undefined })}
                  </Link>
                  {w.state === "partial" && (
                    <span className="text-slate-500">
                      {" "}
                      ({w.covered}/{w.expected})
                    </span>
                  )}
                </span>
              ))}
              {list.length > SHOWN && (
                <span className="text-slate-500"> {tc("others", { n: list.length - SHOWN })}</span>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function periodOf(open: { id: string; startDate: Date; endDate: Date }[], when: string) {
  const d = new Date(`${when}T00:00:00Z`);
  const p = open.find((x) => x.startDate <= d && d <= x.endDate);
  return p ? `&period=${p.id}` : "";
}
