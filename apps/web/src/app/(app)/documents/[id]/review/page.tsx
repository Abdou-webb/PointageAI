import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { closedOn, closedPeriods, prisma } from "@pointage/db";
import { addDays, can } from "@pointage/shared";
import { AutoRefresh } from "@/components/auto-refresh";
import { StatusBadge } from "@/components/status-badge";
import { PageHeader } from "@/components/ui/card";
import { absenceLabel, errorText } from "@/lib/error-text";
import { documentState } from "@/lib/entries";
import { canSeeSite, currentUser } from "@/lib/session";
import { frDate, isoDay } from "@/lib/utils";
import { ReviewWorkspace } from "./review-workspace";
import { SheetSummary } from "./sheet-summary";

export const metadata = { title: "Validation" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations("review");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const { id } = await params;
  const user = await currentUser();
  const doc = await prisma.document.findUnique({
    where: { id },
    include: { site: true, period: true, template: { select: { name: true } } },
  });
  if (!doc || !canSeeSite(user, doc.siteId)) notFound();
  // le pointeur suit sa fiche ; les lignes et la liste des employés ne quittent pas le serveur
  if (!can(user.role, "entry:review")) return <SheetSummary doc={doc} />;

  const [state, lastJob, employees, codes] = await Promise.all([
    documentState(id),
    prisma.extractionJob.findFirst({
      where: { documentId: id },
      orderBy: { createdAt: "desc" },
      include: {
        results: { orderBy: { page: "asc" }, select: { page: true, raw: true, avgConfidence: true } },
      },
    }),
    prisma.employee.findMany({
      where: { active: true },
      select: { id: true, matricule: true, fullName: true },
      orderBy: { matricule: "asc" },
    }),
    prisma.absenceCode.findMany({ orderBy: { code: "asc" } }),
  ]);

  const pages =
    doc.source === "SCAN" && lastJob?.status === "DONE"
      ? lastJob.results
          .filter((r) => r.page > 0)
          .map((r) => {
            const raw = r.raw as {
              width?: number;
              height?: number;
              preview_key?: string | null;
              grid_detected?: boolean;
            };
            return {
              page: r.page,
              width: raw.width ?? 1,
              height: raw.height ?? 1,
              hasPreview: !!raw.preview_key,
              gridDetected: !!raw.grid_detected,
            };
          })
      : [];

  // une fiche papier couvre sept jours, un classeur la période entière
  const from = isoDay(doc.sheetDate ?? doc.period.startDate);
  const to = doc.sheetDate ? addDays(from, 6) : isoDay(doc.period.endDate);
  const closed = await closedPeriods(prisma, new Date(from), new Date(to));
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1))
    days.push({ date: d, closed: closedOn(closed, new Date(d)) });

  // le jour fait foi : une fiche à cheval sur deux mois reste modifiable pour le mois ouvert
  const open = doc.period.status === "OPEN";
  const editable = open || state.rows.some((r) => !r.closedPeriod);

  return (
    <>
      <PageHeader title={doc.filename}>
        <StatusBadge status={doc.status} />
      </PageHeader>
      <p className="-mt-4 mb-4 text-sm text-slate-500">
        {doc.site.name} · {doc.period.label}
        {doc.sheetDate && <> · {tc("weekOf", { date: frDate(doc.sheetDate) })}</>}
        {doc.template && <> · {t("model", { name: doc.template.name })}</>}
        {lastJob && (
          <> · {t("engine", { name: `${lastJob.engine} ${lastJob.engineVersion ?? ""}`.trim() })}</>
        )}
        {!editable && <span className="ms-2 font-medium text-amber-700">{t("readOnly")}</span>}
      </p>
      {doc.status === "REJECTED" && doc.rejectReason && (
        <p className="mb-4 rounded-md bg-slate-100 p-3 text-sm text-slate-700">
          {t("refused", { reason: doc.rejectReason })}
        </p>
      )}
      {doc.status === "FAILED" && (
        <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">
          {t("failed", { error: errorText(locale, doc.error ?? lastJob?.error ?? "") })}
        </p>
      )}
      {(doc.status === "PROCESSING" || doc.status === "UPLOADED") && (
        <AutoRefresh documentId={doc.id} label={t("reading")} />
      )}

      <ReviewWorkspace
        documentId={doc.id}
        source={doc.source}
        pages={pages}
        initial={state}
        employees={employees}
        absenceCodes={codes.map((c) => ({ code: c.code, label: absenceLabel(c, locale) }))}
        days={days}
        threshold={Number(process.env.OCR_REVIEW_THRESHOLD ?? 0.85)}
        editable={editable}
        canAdd={["TO_REVIEW", "VALIDATED", "FAILED"].includes(doc.status) && days.some((d) => !d.closed)}
        canReprocess={open && doc.source === "SCAN"}
        canRefuse={
          ["TO_REVIEW", "FAILED"].includes(doc.status) && !state.rows.some((r) => r.status === "VALIDATED")
        }
      />
    </>
  );
}
