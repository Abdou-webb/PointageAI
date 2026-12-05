import Link from "next/link";
import { notFound } from "next/navigation";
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

export const metadata = { title: "Import Excel" };

export default async function MappingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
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
      <PageHeader title={`Import — ${doc.filename}`}>
        <StatusBadge status={doc.status} />
      </PageHeader>

      {(doc.status === "PROCESSING" || doc.status === "UPLOADED") && (
        <AutoRefresh documentId={doc.id} label="Analyse du classeur en cours…" />
      )}
      {doc.status === "FAILED" && (
        <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">Échec : {doc.error}</p>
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
                <p className="text-sm text-slate-500">Lignes valides</p>
                <p className="text-3xl font-semibold text-emerald-700">{preview.valid.length}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-sm text-slate-500">Erreurs</p>
                <p className={`text-3xl font-semibold ${preview.errors.length ? "text-red-600" : ""}`}>
                  {preview.errors.length}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-sm text-slate-500">Format</p>
                <p className="text-lg font-semibold">
                  {
                    {
                      daily: "Ligne par jour",
                      monthly_grid: "Grille mensuelle",
                      totals: "Totaux par période",
                    }[preview.layout]
                  }
                </p>
                <p className="text-xs text-slate-500">modèle « {doc.template?.name} »</p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <ConfirmButton documentId={id} count={preview.valid.length} />
            <Link href={`/imports/${id}/mapping?edit=1`} className="text-sm text-brand-600 hover:underline">
              Modifier l&apos;association des colonnes
            </Link>
            {preview.layout === "totals" && (
              <span className="text-xs text-amber-700">
                Fichier de totaux : les HS sont comptées à 25 % faute de détail par jour.
              </span>
            )}
          </div>

          {preview.errors.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Lignes rejetées</CardTitle>
                <span className="text-xs text-slate-500">
                  à corriger dans le fichier puis redéposer, ou à saisir à la validation
                </span>
              </CardHeader>
              <Table>
                <thead>
                  <tr>
                    <Th>Onglet</Th>
                    <Th>Ligne</Th>
                    <Th>Cellule</Th>
                    <Th>Problème</Th>
                  </tr>
                </thead>
                <tbody>
                  {preview.errors.slice(0, 200).map((e, i) => (
                    <tr key={i}>
                      <Td>{e.sheet}</Td>
                      <Td className="tabular">{e.row}</Td>
                      <Td className="font-mono text-xs">{e.column ? `${e.column}${e.row}` : "—"}</Td>
                      <Td className="text-red-700">{e.message}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Aperçu des lignes valides</CardTitle>
              <span className="text-xs text-slate-500">50 premières</span>
            </CardHeader>
            <Table>
              <thead>
                <tr>
                  <Th>Ligne</Th>
                  <Th>Matricule</Th>
                  <Th>Date</Th>
                  <Th>Entrée</Th>
                  <Th>Sortie</Th>
                  <Th>Pause</Th>
                  <Th>Durée décl.</Th>
                  <Th>Absence</Th>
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
                      {r.nightShift && <span className="ms-1 text-xs text-slate-400">(nuit)</span>}
                    </Td>
                    <Td className="tabular">{r.breakMinutes || ""}</Td>
                    <Td className="tabular">
                      {r.declaredMinutes
                        ? `${(r.declaredMinutes / 60).toFixed(2)} h`
                        : r.manualHours
                          ? `${((r.normalMinutes ?? 0) / 60).toFixed(2)} h`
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
          Import déjà confirmé.{" "}
          <Link className="text-brand-600 hover:underline" href={`/documents/${id}/review`}>
            Aller à la validation
          </Link>
        </p>
      )}
    </>
  );
}
