import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import type { ImportPreview, SheetInspection } from "@pointage/excel";
import { excelMappingSchema, formatTime, type ExcelMapping } from "@pointage/shared";
import { AutoRefresh } from "@/components/auto-refresh";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDate } from "@/lib/utils";
import { ConfirmButton } from "./confirm-button";
import { MappingForm } from "./mapping-form";
import { errorText } from "@/lib/error-text";

export const metadata = { title: "Import Excel" };

export default async function MappingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const t = await getTranslations("import");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  await currentUser();
  const { id } = await params;
  const { edit } = await searchParams;

  const doc = await prisma.document.findUnique({ where: { id }, include: { template: true, period: true } });
  if (!doc || doc.source !== "EXCEL") notFound();

  const job = await prisma.extractionJob.findFirst({
    where: { documentId: id },
    orderBy: { createdAt: "desc" },
    include: { results: true },
  });
  const inspection = job?.results.find((r) => r.page === 0)?.raw as
    { sheets: SheetInspection[]; suggestion: ExcelMapping } | undefined;
  const preview = job?.results.find((r) => r.page === 1)?.raw as
    (ImportPreview & { mapping: ExcelMapping }) | undefined;

  const showForm = doc.status === "MAPPING_REQUIRED" || (edit === "1" && inspection);
  const saved = doc.template?.columnMapping ? excelMappingSchema.safeParse(doc.template.columnMapping) : null;

  return (
    <>
      <PageHeader title={t("title", { name: doc.filename })}>
        <StatusBadge status={doc.status} />
      </PageHeader>

      {(doc.status === "PROCESSING" || doc.status === "UPLOADED") && (
        <AutoRefresh documentId={doc.id} label={t("reading")} />
      )}
      {doc.status === "FAILED" && (
        <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {t("failed", { error: errorText(locale, doc.error ?? "") })}
        </p>
      )}

      {showForm && inspection && (
        <MappingForm
          documentId={id}
          sheets={inspection.sheets}
          initial={saved?.success ? saved.data : inspection.suggestion}
          templateName={doc.template?.name ?? ""}
        />
      )}

      {!showForm && doc.status === "PREVIEW" && preview && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardContent>
                <p className="text-sm text-slate-500">{t("validLines")}</p>
                <p className="text-3xl font-semibold text-emerald-700">{preview.valid.length}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-sm text-slate-500">{t("errors")}</p>
                <p className={`text-3xl font-semibold ${preview.errors.length ? "text-red-600" : ""}`}>
                  {preview.errors.length}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-sm text-slate-500">{t("format")}</p>
                <p className="text-lg font-semibold">
                  {
                    {
                      daily: t("daily"),
                      monthly_grid: t("monthly_grid"),
                      totals: t("totals"),
                    }[preview.layout]
                  }
                </p>
                <p className="text-xs text-slate-500">{t("model", { name: doc.template?.name ?? "" })}</p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <ConfirmButton documentId={id} count={preview.valid.length} />
            <Link href={`/imports/${id}/mapping?edit=1`} className="text-sm text-brand-600 hover:underline">
              {t("editMapping")}
            </Link>
            {preview.layout === "totals" && (
              <span className="text-xs text-amber-700">{t("totalsWarning")}</span>
            )}
          </div>

          {preview.errors.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("rejected")}</CardTitle>
                <span className="text-xs text-slate-500">{t("rejectedHelp")}</span>
              </CardHeader>
              <Table>
                <thead>
                  <tr>
                    <Th>{t("sheet")}</Th>
                    <Th>{t("line")}</Th>
                    <Th>{t("cell")}</Th>
                    <Th>{t("problem")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {preview.errors.slice(0, 200).map((e, i) => (
                    <tr key={i}>
                      <Td>{e.sheet}</Td>
                      <Td className="tabular">{e.row}</Td>
                      <Td className="font-mono text-xs">{e.column ? `${e.column}${e.row}` : "—"}</Td>
                      <Td className="text-red-700">{errorText(locale, e.message)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{t("preview")}</CardTitle>
              <span className="text-xs text-slate-500">{t("first50")}</span>
            </CardHeader>
            <Table>
              <thead>
                <tr>
                  <Th>{t("line")}</Th>
                  <Th>{tc("matricule")}</Th>
                  <Th>{tc("date")}</Th>
                  <Th>{tc("in")}</Th>
                  <Th>{tc("out")}</Th>
                  <Th>{tc("break")}</Th>
                  <Th>{t("declared")}</Th>
                  <Th>{tc("absence")}</Th>
                </tr>
              </thead>
              <tbody>
                {preview.valid.slice(0, 50).map((r, i) => (
                  <tr key={i}>
                    <Td className="tabular text-slate-400">{r.row}</Td>
                    <Td>{r.matricule}</Td>
                    <Td className="tabular">{frDate(r.date)}</Td>
                    <Td className="tabular">{formatTime(r.timeIn)}</Td>
                    <Td className="tabular">
                      {formatTime(r.timeOut)}
                      {r.nightShift && <span className="ms-1 text-xs text-slate-400">{tc("nightTag")}</span>}
                    </Td>
                    <Td className="tabular">{r.breakMinutes || ""}</Td>
                    <Td className="tabular">
                      {r.declaredMinutes
                        ? `${(r.declaredMinutes / 60).toFixed(2)} ${tc("h")}`
                        : r.manualHours
                          ? `${((r.normalMinutes ?? 0) / 60).toFixed(2)} ${tc("h")}`
                          : ""}
                    </Td>
                    <Td>{r.absenceCode}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      )}

      {doc.status !== "MAPPING_REQUIRED" && doc.status !== "PREVIEW" && doc.status !== "PROCESSING" && (
        <p className="text-sm">
          {t("done")}{" "}
          <Link className="text-brand-600 hover:underline" href={`/documents/${id}/review`}>
            {t("goReview")}
          </Link>
        </p>
      )}
    </>
  );
}
