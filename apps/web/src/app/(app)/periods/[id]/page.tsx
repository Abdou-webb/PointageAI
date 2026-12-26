import { AlertTriangle, CheckCircle2, CircleX, Info, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@pointage/db";
import { can, type HoursVariance } from "@pointage/shared";
import { CoverageBadge, WeekRange } from "@/components/sheet-card";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { alertText } from "@/lib/alert-text";
import { closingReview } from "@/lib/closing";
import { currentUser } from "@/lib/session";
import { cn, frDate, frDateTime, hours } from "@/lib/utils";
import { LockPeriod, PeriodActions } from "../period-actions";

export const metadata = { title: "Clôture" };

const KIND: Record<HoursVariance["kind"], string> = {
  gone: "plus aucune heure",
  new: "nouveau",
  less: "en baisse",
  more: "en hausse",
};

const TONE: Record<"ok" | "warn" | "block" | "info", { icon: LucideIcon; color: string }> = {
  ok: { icon: CheckCircle2, color: "text-emerald-600" },
  warn: { icon: AlertTriangle, color: "text-amber-600" },
  block: { icon: CircleX, color: "text-red-600" },
  info: { icon: Info, color: "text-slate-400" },
};

function Step({
  title,
  tone,
  children,
}: {
  title: string;
  tone: keyof typeof TONE;
  children: React.ReactNode;
}) {
  const { icon: Icon, color } = TONE[tone];
  return (
    <li>
      <Card>
        <CardContent className="flex gap-3">
          <Icon className={cn("mt-0.5 size-5 shrink-0", color)} />
          <div className="min-w-0 flex-1 space-y-2 text-sm text-slate-600">
            <h2 className="font-semibold text-slate-900">{title}</h2>
            {children}
          </div>
        </CardContent>
      </Card>
    </li>
  );
}

const link = "text-brand-600 hover:underline";

export default async function ClosingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  const { id } = await params;
  const period = await prisma.payPeriod.findUnique({
    where: { id },
    include: { exports: { orderBy: { createdAt: "desc" }, take: 10 } },
  });
  if (!period) notFound();
  const r = await closingReview(period);
  const open = period.status === "OPEN";
  const blocked = r.lines > 0 || r.unread.length > 0;

  return (
    <>
      <PageHeader
        title={`Clôture · ${period.label}`}
        description={`Du ${frDate(period.startDate)} au ${frDate(period.endDate)}`}
      >
        <StatusBadge status={period.status} />
        <Link href="/periods" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Toutes les périodes
        </Link>
      </PageHeader>

      <ol className="space-y-3">
        <Step
          title="1. Lignes et fiches en attente"
          tone={open ? (blocked ? "block" : "ok") : r.lines ? "warn" : "ok"}
        >
          {!blocked && <p>Aucune ligne ni fiche en attente.</p>}
          {r.lines > 0 && (
            <>
              <p>
                {r.lines} ligne(s) à valider ou à rejeter
                {open ? " avant de verrouiller." : ", arrivées après la clôture : elles ne sont pas payées."}
              </p>
              <ul className="space-y-1">
                {r.pending.map((d) => (
                  <li key={d.id}>
                    <Link className={link} href={`/documents/${d.id}/review`}>
                      {d.filename}
                    </Link>{" "}
                    · {d.site.name} · {d._count.entries} ligne(s)
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.unread.length > 0 && (
            <>
              <p>{r.unread.length} fiche(s) pas encore lues ou confirmées.</p>
              <ul className="space-y-1">
                {r.unread.map((d) => (
                  <li key={d.id}>
                    <Link
                      className={link}
                      href={
                        d.status === "MAPPING_REQUIRED" || d.status === "PREVIEW"
                          ? `/imports/${d.id}/mapping`
                          : `/documents/${d.id}/review`
                      }
                    >
                      {d.filename}
                    </Link>{" "}
                    · {d.site.name} <StatusBadge status={d.status} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </Step>

        <Step title="2. Fiches reçues" tone={r.gaps.length || !r.over ? "warn" : "ok"}>
          {!r.over && <p>Le mois n&apos;est pas terminé : il finit le {frDate(period.endDate)}.</p>}
          {r.gaps.length === 0 ? (
            <p>Chaque employé actif a au moins une ligne par semaine.</p>
          ) : (
            <ul className="space-y-1.5">
              {r.gaps.map((g) => (
                <li key={`${g.siteId}-${g.week}`} className="flex flex-wrap items-center gap-2">
                  <Link
                    className={link}
                    href={`/tracking?period=${period.id}&site=${g.siteId}&week=${g.week}`}
                  >
                    {g.siteName} · <WeekRange week={g.week} />
                  </Link>
                  <CoverageBadge state={g.state} />
                  <span className="text-xs tabular text-slate-500">
                    {g.covered}/{g.expected} employés
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Step>

        <Step
          title="3. Vérification des heures"
          tone={r.variance.length || r.alerts.length || r.unpaid.length ? "warn" : r.previous ? "ok" : "info"}
        >
          <p>
            {r.paid} employé(s) avec des lignes validées, {hours(r.hours, false)} h au total.
          </p>
          {r.unpaid.length > 0 && (
            <details>
              <summary className="cursor-pointer text-slate-900">
                {r.unpaid.length} employé(s) actif(s) sans aucune ligne validée ce mois-ci
              </summary>
              <ul className="mt-2 space-y-1 ps-4">
                {r.unpaid.map((e) => (
                  <li key={e.id}>
                    <Link className={link} href={`/employees/${e.id}`}>
                      {e.matricule} · {e.fullName}
                    </Link>{" "}
                    · {e.site.name}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {r.alerts.length > 0 && (
            <details>
              <summary className="cursor-pointer text-slate-900">
                {r.alerts.length} dépassement(s) des plafonds légaux
              </summary>
              <ul className="mt-2 space-y-1 ps-4">
                {r.alerts.map((a) => (
                  <li key={`${a.employeeId}-${a.kind}-${a.when}`}>
                    <Link className={link} href={`/employees/${a.employeeId}?month=${a.when.slice(0, 7)}`}>
                      {a.matricule} · {a.fullName}
                    </Link>{" "}
                    {alertText(a)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!r.previous && <p>Pas de mois précédent à comparer.</p>}
          {r.previous && r.variance.length === 0 && <p>Pas d&apos;écart notable avec {r.previous}.</p>}
          {r.variance.length > 0 && (
            <>
              <p>
                {r.variance.length} écart(s) avec {r.previous} de plus d&apos;une journée et de 20 % :
              </p>
              <Table>
                <thead>
                  <tr>
                    <Th>Employé</Th>
                    <Th>{r.previous}</Th>
                    <Th>{period.label}</Th>
                    <Th>Écart</Th>
                  </tr>
                </thead>
                <tbody>
                  {r.variance.map((v) => (
                    <tr key={v.matricule}>
                      <Td>
                        {v.matricule} · {v.fullName}
                      </Td>
                      <Td className="tabular">{hours(v.before, false)} h</Td>
                      <Td className="tabular">{hours(v.after, false)} h</Td>
                      <Td className="whitespace-nowrap tabular">
                        {v.after > v.before ? "+" : "−"}
                        {hours(Math.abs(v.after - v.before), false)} h
                        <span className="block text-xs text-slate-500">{KIND[v.kind]}</span>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </>
          )}
        </Step>

        <Step title="4. Verrouiller" tone={open ? "info" : "ok"}>
          {!open ? (
            <p>
              Période verrouillée{period.lockedAt && <> le {frDateTime(period.lockedAt)}</>}. Ses heures ne
              changent plus.
            </p>
          ) : (
            <>
              <p>
                {blocked
                  ? "Traitez d'abord les lignes et les fiches de l'étape 1."
                  : "Plus aucune modification ne sera possible sans réouverture par l'administrateur."}
              </p>
              {can(user.role, "period:lock") && (
                <LockPeriod periodId={period.id} blocked={blocked} gaps={r.gaps.length} />
              )}
            </>
          )}
        </Step>

        <Step title="5. Exporter vers la paie" tone={period.exports.length && !open ? "ok" : "info"}>
          {open && <p>Disponible une fois la période verrouillée.</p>}
          {!open && (
            <PeriodActions
              periodId={period.id}
              status={period.status}
              canLock={false}
              canReopen={can(user.role, "period:reopen")}
              canExport={can(user.role, "export:create")}
            />
          )}
          {period.exports.map((e) => (
            <a key={e.id} href={`/api/exports/${e.id}`} className={cn("block", link)}>
              {e.format.toUpperCase()} · {frDateTime(e.createdAt)} · {e.rowCount} salarié(s)
            </a>
          ))}
        </Step>
      </ol>
    </>
  );
}
