import { Upload } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { addDays, LATE_STATES } from "@pointage/shared";
import { CoverageBadge, WeekRange } from "@/components/sheet-card";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { siteCoverage, type SiteCoverage, type WeekCell } from "@/lib/coverage";
import { currentUser } from "@/lib/session";
import { cn, frDate, frDateTime } from "@/lib/utils";

export const metadata = { title: "Suivi des fiches" };

export default async function CoveragePage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; site?: string; week?: string }>;
}) {
  const t = await getTranslations("tracking");
  const tc = await getTranslations("common");
  await currentUser();
  const sp = await searchParams;
  const periods = await prisma.payPeriod.findMany({ orderBy: { startDate: "desc" }, take: 12 });
  const now = new Date();
  // par défaut, le mois ouvert le plus ancien : c'est lui qu'on cherche à clôturer
  const period =
    periods.find((p) => p.id === sp.period) ??
    periods.findLast((p) => p.status === "OPEN" && p.startDate <= now) ??
    periods[0];
  if (!period) return <PageHeader title={t("title")} description={t("noPeriod")} />;

  const sites = await siteCoverage(period);
  const late = sites.reduce((n, s) => n + s.weeks.filter((w) => LATE_STATES.includes(w.state)).length, 0);
  const site = sites.find((s) => s.id === sp.site);
  const cell = site?.weeks.find((w) => w.week === sp.week);

  return (
    <>
      <PageHeader title={t("title")} description={late ? t("late", { n: late }) : t("nothingLate")}>
        <form className="flex gap-2">
          <Select name="period" aria-label={tc("period")} defaultValue={period.id} className="w-44">
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="outline">
            {tc("show")}
          </Button>
        </form>
      </PageHeader>

      <Card>
        <Table>
          <thead>
            <tr>
              <Th className="bg-slate-50 md:sticky md:start-0 md:z-10">{tc("site")}</Th>
              {sites[0]?.weeks.map((w) => (
                <Th
                  key={w.week}
                  label={t("aria", { week: frDate(w.week, { year: undefined }) })}
                  className="whitespace-nowrap normal-case"
                >
                  <WeekRange week={w.week} />
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sites.length === 0 && <EmptyRow cols={1}>{t("noSite")}</EmptyRow>}
            {sites.map((s) => (
              <tr key={s.id}>
                <Td className="bg-white font-medium md:sticky md:start-0 md:z-10 md:max-w-40">{s.name}</Td>
                {s.weeks.map((w) => (
                  <Td key={w.week} className="p-1.5">
                    {w.state === "off" ? (
                      <span className="px-2 text-slate-300">—</span>
                    ) : (
                      <Link
                        href={{ query: { period: period.id, site: s.id, week: w.week } }}
                        aria-current={w === cell ? "true" : undefined}
                        className={cn(
                          "flex flex-col items-start gap-1 rounded-lg border px-2 py-1.5 hover:border-brand-300",
                          w === cell ? "border-brand-500 bg-brand-50/50" : "border-transparent",
                        )}
                      >
                        <CoverageBadge state={w.state} />
                        <span className="px-1 text-xs tabular text-slate-500">
                          {t("employees", { n: `${w.covered}/${w.expected}` })}
                        </span>
                      </Link>
                    )}
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {site && cell && <WeekDetail site={site} cell={cell} open={period.status === "OPEN"} />}

      <p className="mt-3 text-xs text-slate-500">{t("help")}</p>
    </>
  );
}

async function WeekDetail({ site, cell, open }: { site: SiteCoverage; cell: WeekCell; open: boolean }) {
  const t = await getTranslations("tracking");
  const [docs, missing, pointeurs] = await Promise.all([
    prisma.document.findMany({
      where: {
        OR: [
          {
            siteId: site.id,
            sheetDate: { gte: new Date(cell.week), lte: new Date(addDays(cell.week, 6)) },
          },
          {
            entries: {
              some: {
                workDate: { gte: new Date(cell.week), lte: new Date(addDays(cell.week, 6)) },
                employee: { siteId: site.id },
              },
            },
          },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, filename: true, status: true, createdAt: true },
    }),
    prisma.employee.findMany({
      where: { id: { in: cell.without } },
      orderBy: { matricule: "asc" },
      select: { id: true, matricule: true, fullName: true },
    }),
    prisma.user.findMany({
      where: { role: "POINTEUR", active: true, siteIds: { has: site.id } },
      orderBy: { name: "asc" },
      select: { name: true, email: true },
    }),
  ]);

  return (
    <Card className="mt-4">
      <CardHeader className="flex-wrap">
        <CardTitle className="flex flex-wrap items-center gap-2">
          {site.name} · <WeekRange week={cell.week} />
          <CoverageBadge state={cell.state} />
        </CardTitle>
        {open && cell.covered < cell.expected && (
          <Link href={`/upload?site=${site.id}&week=${cell.week}`} className={buttonVariants({ size: "sm" })}>
            <Upload /> {t("drop")}
          </Link>
        )}
      </CardHeader>
      <CardContent className="grid gap-6 text-sm md:grid-cols-3">
        <section>
          <h3 className="mb-2 font-medium text-slate-900">{t("received")}</h3>
          {docs.length === 0 && <p className="text-slate-500">{t("none")}</p>}
          <ul className="space-y-1.5">
            {docs.map((d) => (
              <li key={d.id}>
                <Link
                  className="break-all text-brand-600 hover:underline"
                  href={
                    d.status === "MAPPING_REQUIRED" || d.status === "PREVIEW"
                      ? `/imports/${d.id}/mapping`
                      : `/documents/${d.id}/review`
                  }
                >
                  {d.filename}
                </Link>{" "}
                <StatusBadge status={d.status} />
                <span className="block text-xs text-slate-500">{frDateTime(d.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 font-medium text-slate-900">{t("without", { n: missing.length })}</h3>
          {missing.length === 0 && <p className="text-slate-500">{t("allPresent")}</p>}
          <ul className="max-h-56 space-y-1 overflow-auto">
            {missing.map((e) => (
              <li key={e.id}>
                <Link className="text-brand-600 hover:underline" href={`/employees/${e.id}`}>
                  {e.matricule} · {e.fullName}
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 font-medium text-slate-900">{t("pointeurs")}</h3>
          {pointeurs.length === 0 && <p className="text-slate-500">{t("noPointeur")}</p>}
          <ul className="space-y-1">
            {pointeurs.map((u) => (
              <li key={u.email}>
                {u.name ?? u.email}
                {u.name && <span className="block text-xs text-slate-500">{u.email}</span>}
              </li>
            ))}
          </ul>
        </section>
      </CardContent>
    </Card>
  );
}
