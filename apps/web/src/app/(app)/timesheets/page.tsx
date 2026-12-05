import Link from "next/link";
import { prisma } from "@pointage/db";
import { formatTime } from "@pointage/shared";
import { StatusBadge } from "@/components/status-badge";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDate, hours } from "@/lib/utils";

export const metadata = { title: "Pointages" };

export default async function TimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; site?: string; view?: string; employee?: string }>;
}) {
  await currentUser();
  const sp = await searchParams;
  const [periods, sites] = await Promise.all([
    prisma.payPeriod.findMany({ orderBy: { startDate: "desc" }, take: 12 }),
    prisma.site.findMany({ orderBy: { name: "asc" } }),
  ]);
  const period =
    periods.find((p) => p.id === sp.period) ?? periods.find((p) => p.status === "OPEN") ?? periods[0];
  if (!period) return <PageHeader title="Pointages" />;

  const where = {
    workDate: { gte: period.startDate, lte: period.endDate },
    status: { not: "REJECTED" as const },
    ...(sp.site ? { employee: { siteId: sp.site } } : {}),
    ...(sp.employee ? { employeeId: sp.employee } : {}),
  };
  const byDay = sp.view === "day" || !!sp.employee;

  const [totals, employees, detail] = await Promise.all([
    prisma.timesheetEntry.groupBy({
      by: ["employeeId"],
      where,
      _sum: { normalHours: true, overtime25: true, overtime50: true, overtime100: true },
      _count: true,
    }),
    prisma.employee.findMany({
      select: { id: true, matricule: true, fullName: true, site: { select: { name: true } } },
    }),
    byDay
      ? prisma.timesheetEntry.findMany({
          where,
          orderBy: [{ workDate: "asc" }, { employee: { matricule: "asc" } }],
          take: 1000,
          include: { employee: { select: { matricule: true, fullName: true } } },
        })
      : Promise.resolve([]),
  ]);
  const empById = new Map(employees.map((e) => [e.id, e]));
  const pending = await prisma.timesheetEntry.groupBy({
    by: ["employeeId"],
    where: { ...where, status: "TO_REVIEW" },
    _count: true,
  });
  const pendingBy = new Map(pending.map((p) => [p.employeeId, p._count]));

  return (
    <>
      <PageHeader title="Pointages consolidés" />
      <form className="mb-4 flex flex-wrap gap-2">
        <Select name="period" defaultValue={period.id} className="w-48">
          {periods.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </Select>
        <Select name="site" defaultValue={sp.site ?? ""} className="w-48">
          <option value="">Tous les sites</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select name="view" defaultValue={sp.view ?? "employee"} className="w-44">
          <option value="employee">Par employé</option>
          <option value="day">Par jour</option>
        </Select>
        <Button type="submit" variant="outline">
          Afficher
        </Button>
      </form>

      <Card>
        {byDay ? (
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Employé</Th>
                <Th>Entrée</Th>
                <Th>Sortie</Th>
                <Th>Pause</Th>
                <Th>Abs.</Th>
                <Th>HN</Th>
                <Th>HS 25</Th>
                <Th>HS 50</Th>
                <Th>HS 100</Th>
                <Th>Statut</Th>
              </tr>
            </thead>
            <tbody>
              {detail.length === 0 && <EmptyRow cols={11}>Aucun pointage.</EmptyRow>}
              {detail.map((e) => (
                <tr key={e.id}>
                  <Td className="tabular">{frDate(e.workDate, { weekday: "short" })}</Td>
                  <Td>
                    {e.employee ? (
                      `${e.employee.matricule} · ${e.employee.fullName}`
                    ) : (
                      <span className="text-amber-700">non rapproché ({e.rawName ?? e.rawMatricule})</span>
                    )}
                  </Td>
                  <Td className="tabular">{formatTime(e.timeIn)}</Td>
                  <Td className="tabular">
                    {formatTime(e.timeOut)}
                    {e.nightShift && <span className="text-xs text-slate-400"> (nuit)</span>}
                  </Td>
                  <Td className="tabular">{e.breakMinutes || ""}</Td>
                  <Td>{e.absenceCode}</Td>
                  <Td className="tabular">{hours(e.normalHours)}</Td>
                  <Td className="tabular">{hours(e.overtime25)}</Td>
                  <Td className="tabular">{hours(e.overtime50)}</Td>
                  <Td className="tabular">{hours(e.overtime100)}</Td>
                  <Td>
                    <Link href={`/documents/${e.documentId}/review`}>
                      <StatusBadge status={e.status} />
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Matricule</Th>
                <Th>Nom</Th>
                <Th>Site</Th>
                <Th>Lignes</Th>
                <Th>HN</Th>
                <Th>HS 25 %</Th>
                <Th>HS 50 %</Th>
                <Th>HS 100 %</Th>
                <Th>À valider</Th>
              </tr>
            </thead>
            <tbody>
              {totals.length === 0 && <EmptyRow cols={9}>Aucun pointage sur cette période.</EmptyRow>}
              {totals
                .map((t) => ({ t, e: t.employeeId ? empById.get(t.employeeId) : undefined }))
                .sort((a, b) => (a.e?.matricule ?? "~").localeCompare(b.e?.matricule ?? "~"))
                .map(({ t, e }) => (
                  <tr key={t.employeeId ?? "none"} className="hover:bg-slate-50">
                    <Td>{e?.matricule ?? "—"}</Td>
                    <Td>
                      {e ? (
                        <Link
                          className="text-brand-600 hover:underline"
                          href={{ query: { period: period.id, employee: t.employeeId } }}
                        >
                          {e.fullName}
                        </Link>
                      ) : (
                        <span className="text-amber-700">Lignes non rapprochées</span>
                      )}
                    </Td>
                    <Td>{e?.site.name}</Td>
                    <Td className="tabular">{t._count}</Td>
                    <Td className="tabular font-medium">{hours(t._sum.normalHours, false)}</Td>
                    <Td className="tabular">{hours(t._sum.overtime25)}</Td>
                    <Td className="tabular">{hours(t._sum.overtime50)}</Td>
                    <Td className="tabular">{hours(t._sum.overtime100)}</Td>
                    <Td className="tabular text-amber-700">{pendingBy.get(t.employeeId) || ""}</Td>
                  </tr>
                ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
