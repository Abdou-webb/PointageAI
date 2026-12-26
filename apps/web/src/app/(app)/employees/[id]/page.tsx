import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { holidaySet, prisma, ruleConfigForSite } from "@pointage/db";
import { addDays, formatTime, mondayOf } from "@pointage/shared";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { cn, dayNames, frDate, hours, isoDay, monthName, today } from "@/lib/utils";
import { EmployeeForm } from "../employee-form";

export const metadata = { title: "Fiche employé" };

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const shiftMonth = (month: string, n: number) => {
  const d = utc(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return isoDay(d).slice(0, 7);
};

export default async function EmployeePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const t = await getTranslations("employees");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  await currentUser();
  const { id } = await params;
  const { month: asked } = await searchParams;
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked ?? "") ? asked! : today().slice(0, 7);
  const year = month.slice(0, 4);

  const employee = await prisma.employee.findUnique({ where: { id }, include: { site: true } });
  if (!employee) notFound();
  const [sites, entries, codes, rules, holidays] = await Promise.all([
    prisma.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.timesheetEntry.findMany({
      where: {
        employeeId: id,
        status: { not: "REJECTED" },
        workDate: { gte: utc(`${year}-01-01`), lte: utc(`${year}-12-31`) },
      },
      orderBy: [{ workDate: "asc" }, { timeIn: "asc" }],
    }),
    prisma.absenceCode.findMany(),
    ruleConfigForSite(prisma, employee.siteId),
    holidaySet(prisma, utc(`${year}-01-01`), utc(`${year}-12-31`)),
  ]);
  const codeLabel = new Map(codes.map((c) => [c.code, c.label]));

  const rows = entries.map((e) => {
    const overtime = [e.overtime25, e.overtime50, e.overtime100].map(Number);
    return {
      id: e.id,
      documentId: e.documentId,
      day: isoDay(e.workDate),
      timeIn: e.timeIn,
      timeOut: e.timeOut,
      absence: e.absenceCode === "P" ? null : e.absenceCode,
      pending: e.status === "TO_REVIEW",
      normal: Number(e.normalHours),
      overtime,
      total: Number(e.normalHours) + overtime.reduce((a, b) => a + b, 0),
    };
  });
  const sum = (list: typeof rows) => {
    const absences = new Map<string, number>();
    for (const r of list) if (r.absence) absences.set(r.absence, (absences.get(r.absence) ?? 0) + 1);
    return {
      days: new Set(list.filter((r) => r.total > 0).map((r) => r.day)).size,
      normal: list.reduce((n, r) => n + r.normal, 0),
      overtime: [0, 1, 2].map((i) => list.reduce((n, r) => n + r.overtime[i]!, 0)),
      absences: [...absences].map(([c, n]) => `${n} ${c}`).join(", "),
      pending: list.filter((r) => r.pending).length,
    };
  };
  const months = [...new Set(rows.map((r) => r.day.slice(0, 7)))];
  const total = sum(rows);
  const yearOvertime = total.overtime.reduce((a, b) => a + b, 0);
  const cap = rules.alerts.annualOvertimeCap;

  const start = mondayOf(`${month}-01`);
  const next = `${shiftMonth(month, 1)}-01`;
  const calendar: string[] = [];
  for (let d = start; d < next || calendar.length % 7; d = addDays(d, 1)) calendar.push(d);

  return (
    <>
      <PageHeader
        title={employee.fullName}
        description={`${employee.matricule} · ${employee.site.name}${employee.active ? "" : ` · ${t("inactive")}`}`}
      >
        <Link href="/employees" className={buttonVariants({ variant: "outline", size: "sm" })}>
          {t("all")}
        </Link>
      </PageHeader>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="first-letter:uppercase">
              {monthName(month, locale, { year: "numeric" })}
            </CardTitle>
            <div className="flex gap-1">
              <Link
                aria-label={t("previousMonth")}
                href={{ query: { month: shiftMonth(month, -1) } }}
                className={buttonVariants({ variant: "ghost", size: "icon" })}
              >
                <ChevronLeft className="rtl:rotate-180" />
              </Link>
              <Link
                aria-label={t("nextMonth")}
                href={{ query: { month: shiftMonth(month, 1) } }}
                className={buttonVariants({ variant: "ghost", size: "icon" })}
              >
                <ChevronRight className="rtl:rotate-180" />
              </Link>
            </div>
          </CardHeader>
          <CardContent className="p-2 sm:p-4">
            <div className="grid grid-cols-7 gap-1 text-center text-xs text-slate-500">
              {dayNames(locale, "short").map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <ol className="mt-1 grid grid-cols-7 gap-1">
              {calendar.map((d) => {
                if (d.slice(0, 7) !== month) return <li key={d} aria-hidden />;
                const mine = rows.filter((r) => r.day === d);
                return (
                  <li
                    key={d}
                    className={cn(
                      "min-h-16 rounded-md border border-slate-100 p-1 text-xs",
                      holidays.has(d) && "bg-slate-50",
                    )}
                  >
                    <span className="tabular text-slate-400">
                      {Number(d.slice(8))}
                      {holidays.has(d) && <span className="max-sm:sr-only"> {t("holiday")}</span>}
                    </span>
                    {mine.map((r) => (
                      <Link
                        key={r.id}
                        href={`/documents/${r.documentId}/review`}
                        title={[
                          r.timeIn != null && `${formatTime(r.timeIn)}–${formatTime(r.timeOut)}`,
                          r.absence && (codeLabel.get(r.absence) ?? r.absence),
                          r.pending && tc("toReview"),
                        ]
                          .filter(Boolean)
                          .join(", ")}
                        className={cn(
                          "mt-0.5 block truncate rounded px-1 py-0.5 text-center font-medium tabular",
                          r.pending
                            ? "bg-amber-100 text-amber-900"
                            : r.absence
                              ? "bg-violet-100 text-violet-900"
                              : "bg-emerald-100 text-emerald-900",
                        )}
                      >
                        {r.total > 0 ? hours(r.total) : (r.absence ?? "?")}
                      </Link>
                    ))}
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-slate-500">
              <span>
                <span className="me-1 inline-block size-2.5 rounded-sm bg-emerald-200" />{" "}
                {t("validatedHours")}
              </span>
              <span>
                <span className="me-1 inline-block size-2.5 rounded-sm bg-amber-200" /> {tc("toReview")}
              </span>
              <span>
                <span className="me-1 inline-block size-2.5 rounded-sm bg-violet-200" /> {tc("absence")}
              </span>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("info")}</CardTitle>
          </CardHeader>
          <CardContent>
            <EmployeeForm
              sites={sites}
              initial={{
                id: employee.id,
                matricule: employee.matricule,
                fullName: employee.fullName,
                cin: employee.cin ?? "",
                cnss: employee.cnss ?? "",
                siteId: employee.siteId,
                contractType: employee.contractType ?? "",
                monthlySalary: employee.monthlySalary?.toString().replace(".", ",") ?? "",
                active: employee.active,
              }}
            />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader className="flex-wrap">
          <CardTitle>{t("totals", { year })}</CardTitle>
          <span
            className={cn(
              "text-sm",
              cap && yearOvertime > cap ? "font-medium text-red-700" : "text-slate-500",
            )}
          >
            {t(cap ? "overtimeCap" : "overtime", { h: hours(yearOvertime, false), cap: cap ?? 0 })}
          </span>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <Th>{tc("month")}</Th>
              <Th>{tc("days")}</Th>
              <Th>{tc("normalHours")}</Th>
              <Th>{tc("ot25")}</Th>
              <Th>{tc("ot50")}</Th>
              <Th>{tc("ot100")}</Th>
              <Th>{tc("absences")}</Th>
              <Th>{tc("toReview")}</Th>
            </tr>
          </thead>
          <tbody>
            {months.length === 0 && <EmptyRow cols={8}>{t("noneYear", { year })}</EmptyRow>}
            {[...months, ...(months.length > 1 ? [null] : [])].map((m) => {
              const s = m ? sum(rows.filter((r) => r.day.startsWith(m))) : total;
              return (
                <tr key={m ?? "total"} className={m ? undefined : "bg-slate-50 font-medium"}>
                  <Td>
                    {m ? (
                      <Link
                        className="text-brand-600 first-letter:uppercase hover:underline"
                        href={{ query: { month: m } }}
                      >
                        {monthName(m, locale)}
                      </Link>
                    ) : (
                      tc("total")
                    )}
                  </Td>
                  <Td className="tabular">{s.days}</Td>
                  <Td className="tabular">{hours(s.normal, false)}</Td>
                  {s.overtime.map((v, i) => (
                    <Td key={i} className="tabular">
                      {hours(v)}
                    </Td>
                  ))}
                  <Td>{s.absences}</Td>
                  <Td className="tabular text-amber-700">{s.pending || ""}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      <p className="mt-3 text-xs text-slate-500">{t("totalsHelp", { date: frDate(employee.updatedAt) })}</p>
    </>
  );
}
