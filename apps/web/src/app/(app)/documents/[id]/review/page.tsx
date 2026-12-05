import { notFound } from "next/navigation";
import { prisma } from "@pointage/db";
import { can } from "@pointage/shared";
import { AutoRefresh } from "@/components/auto-refresh";
import { StatusBadge } from "@/components/status-badge";
import { PageHeader } from "@/components/ui/card";
import { entryInclude, entryOrder, toRow } from "@/lib/entries";
import { canSeeSite, currentUser } from "@/lib/session";
import { frDate } from "@/lib/utils";
import { ReviewWorkspace } from "./review-workspace";

export const metadata = { title: "Validation" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  const doc = await prisma.document.findUnique({
    where: { id },
    include: { site: true, period: true, template: { select: { name: true } } },
  });
  if (!doc || !canSeeSite(user, doc.siteId)) notFound();

  const [entries, lastJob, employees, codes] = await Promise.all([
    prisma.timesheetEntry.findMany({ where: { documentId: id }, include: entryInclude, orderBy: entryOrder }),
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

  const editable = can(user.role, "entry:review") && doc.period.status === "OPEN";

  return (
    <>
      <PageHeader title={doc.filename}>
        <StatusBadge status={doc.status} />
      </PageHeader>
      <p className="-mt-4 mb-4 text-sm text-slate-500">
        {doc.site.name} · {doc.period.label}
        {doc.sheetDate && <> · semaine du {frDate(doc.sheetDate)}</>}
        {doc.template && <> · modèle « {doc.template.name} »</>}
        {lastJob && (
          <>
            {" "}
            · moteur {lastJob.engine} {lastJob.engineVersion}
          </>
        )}
        {doc.period.status !== "OPEN" && (
          <span className="ms-2 font-medium text-amber-700">Période verrouillée : lecture seule</span>
        )}
      </p>
      {doc.status === "FAILED" && (
        <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">
          Échec du traitement : {doc.error ?? lastJob?.error}
        </p>
      )}
      {(doc.status === "PROCESSING" || doc.status === "UPLOADED") && (
        <AutoRefresh documentId={doc.id} label="Lecture de la fiche en cours…" />
      )}

      <ReviewWorkspace
        documentId={doc.id}
        source={doc.source}
        pages={pages}
        initialRows={entries.map(toRow)}
        employees={employees}
        absenceCodes={codes.map((c) => ({ code: c.code, label: c.label }))}
        threshold={Number(process.env.OCR_REVIEW_THRESHOLD ?? 0.85)}
        editable={editable}
        canReprocess={editable && doc.source === "SCAN"}
      />
    </>
  );
}
