import Link from "next/link";
import { prisma } from "@pointage/db";
import { can } from "@pointage/shared";
import { StatusBadge } from "@/components/status-badge";
import { Card, PageHeader } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDate, frDateTime } from "@/lib/utils";
import { NewPeriodButton, PeriodActions } from "./period-actions";

export const metadata = { title: "Périodes de paie" };

export default async function PeriodsPage() {
  const user = await currentUser();
  const periods = await prisma.payPeriod.findMany({
    orderBy: { startDate: "desc" },
    take: 24,
    include: {
      exports: {
        orderBy: { createdAt: "desc" },
        take: 3,
        include: { creator: { select: { name: true, email: true } } },
      },
    },
  });

  const counts = await Promise.all(
    periods.map((p) =>
      prisma.timesheetEntry.groupBy({
        by: ["status"],
        where: { workDate: { gte: p.startDate, lte: p.endDate } },
        _count: true,
      }),
    ),
  );

  return (
    <>
      <PageHeader title="Périodes de paie">{can(user.role, "period:lock") && <NewPeriodButton />}</PageHeader>
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>Période</Th>
              <Th>Du — au</Th>
              <Th>À valider</Th>
              <Th>Validés</Th>
              <Th>Statut</Th>
              <Th>Exports</Th>
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody>
            {periods.length === 0 && <EmptyRow cols={7}>Aucune période.</EmptyRow>}
            {periods.map((p, i) => {
              const c = (s: string) => counts[i]!.find((x) => x.status === s)?._count ?? 0;
              return (
                <tr key={p.id}>
                  <Td className="font-medium">
                    <Link className="text-brand-600 hover:underline" href={`/periods/${p.id}`}>
                      {p.label}
                    </Link>
                  </Td>
                  <Td className="tabular text-slate-600">
                    {frDate(p.startDate)} — {frDate(p.endDate)}
                  </Td>
                  <Td className={`tabular ${c("TO_REVIEW") ? "font-medium text-amber-700" : ""}`}>
                    {c("TO_REVIEW")}
                  </Td>
                  <Td className="tabular">{c("VALIDATED")}</Td>
                  <Td>
                    <StatusBadge status={p.status} />
                  </Td>
                  <Td className="text-xs">
                    {p.exports.map((e) => (
                      <a
                        key={e.id}
                        href={`/api/exports/${e.id}`}
                        className="block text-brand-600 hover:underline"
                      >
                        {e.format.toUpperCase()} · {frDateTime(e.createdAt)} · {e.rowCount} sal.
                      </a>
                    ))}
                  </Td>
                  <Td>
                    <PeriodActions
                      periodId={p.id}
                      status={p.status}
                      canLock={can(user.role, "period:lock")}
                      canReopen={can(user.role, "period:reopen")}
                      canExport={can(user.role, "export:create")}
                    />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        Seuls les pointages validés sont exportés. Une période verrouillée n&apos;accepte plus aucune
        modification ; sa réouverture est tracée dans le journal d&apos;audit.
      </p>
    </>
  );
}
