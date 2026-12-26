import { AlertTriangle, CalendarRange, ClipboardCheck, Columns3, Gauge, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { can } from "@pointage/shared";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser, siteScope } from "@/lib/session";
import { frDate, frDateTime, pct } from "@/lib/utils";
import { Attention } from "./attention";
import { PointeurHome } from "./pointeur-home";

export const metadata = { title: "Tableau de bord" };

const TONES = {
  default: { value: "text-slate-900", icon: "bg-brand-50 text-brand-600" },
  warn: { value: "text-amber-700", icon: "bg-amber-50 text-amber-600" },
  bad: { value: "text-red-700", icon: "bg-red-50 text-red-600" },
};

function Stat({
  label,
  value,
  icon: Icon,
  href,
  tone = "default",
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  href?: string;
  tone?: keyof typeof TONES;
}) {
  const body = (
    <Card className={`h-full ${href ? "transition-colors hover:border-brand-300" : ""}`}>
      <CardContent className="flex h-full flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-slate-500">{label}</p>
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${TONES[tone].icon}`}>
            <Icon className="size-4" />
          </span>
        </div>
        {/* un libellé (périodes) passe à la ligne au lieu d'être coupé */}
        <p
          className={`mt-auto font-semibold tabular ${TONES[tone].value} ${typeof value === "number" || value.length <= 6 ? "text-2xl" : "text-base leading-snug"}`}
        >
          {value}
        </p>
      </CardContent>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const tc = await getTranslations("common");
  const user = await currentUser();
  const t = await getTranslations("dashboard");
  const { denied } = await searchParams;
  if (user.role === "POINTEUR") return <PointeurHome user={user} denied={!!denied} />;

  const scope = siteScope(user);
  const since = new Date(Date.now() - 30 * 86_400_000);

  const [byStatus, conf, periods, recent] = await Promise.all([
    prisma.document.groupBy({ by: ["status"], where: scope, _count: true }),
    prisma.timesheetEntry.aggregate({
      where: { createdAt: { gte: since }, document: { source: "SCAN", ...scope } },
      _avg: { confidence: true },
    }),
    prisma.payPeriod.findMany({ where: { status: "OPEN" }, orderBy: { startDate: "asc" } }),
    prisma.document.findMany({
      where: scope,
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { site: { select: { name: true } } },
    }),
  ]);
  const count = (s: string) => byStatus.find((b) => b.status === s)?._count ?? 0;
  const canRead = can(user.role, "document:read");

  return (
    <>
      <PageHeader title={t("title")} />
      {denied && (
        <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          {t("denied")}
        </p>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat
          label={t("toReview")}
          icon={ClipboardCheck}
          value={count("TO_REVIEW")}
          href={canRead ? "/documents?status=TO_REVIEW" : undefined}
          tone={count("TO_REVIEW") ? "warn" : "default"}
        />
        <Stat
          label={t("mapping")}
          icon={Columns3}
          value={count("MAPPING_REQUIRED") + count("PREVIEW")}
          href={canRead ? "/documents?status=MAPPING_REQUIRED" : undefined}
        />
        <Stat
          label={t("failed")}
          icon={AlertTriangle}
          value={count("FAILED")}
          href={canRead ? "/documents?status=FAILED" : undefined}
          tone={count("FAILED") ? "bad" : "default"}
        />
        <Stat label={t("avgConfidence")} icon={Gauge} value={pct(conf._avg.confidence)} />
        <Stat
          label={t("openPeriods")}
          icon={CalendarRange}
          value={periods.map((p) => p.label).join(", ") || "—"}
          href="/periods"
        />
      </div>

      <Attention />

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t("recent")}</CardTitle>
        </CardHeader>
        <Table>
          <thead>
            <tr>
              <Th>{tc("file")}</Th>
              <Th>{tc("site")}</Th>
              <Th>{t("sentOn")}</Th>
              <Th>{tc("status")}</Th>
            </tr>
          </thead>
          <tbody>
            {recent.length === 0 && <EmptyRow cols={4}>{t("noDocs")}</EmptyRow>}
            {recent.map((d) => (
              <tr key={d.id}>
                <Td className="max-w-xs truncate">
                  {canRead ? (
                    <Link className="text-brand-600 hover:underline" href={`/documents/${d.id}/review`}>
                      {d.filename}
                    </Link>
                  ) : (
                    d.filename
                  )}
                  {d.sheetDate && (
                    <span className="ms-2 text-xs text-slate-400">
                      {tc("weekOf", { date: frDate(d.sheetDate) })}
                    </span>
                  )}
                </Td>
                <Td>{d.site.name}</Td>
                <Td className="tabular">{frDateTime(d.createdAt)}</Td>
                <Td>
                  <StatusBadge status={d.status} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
