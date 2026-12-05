import type PgBoss from "pg-boss";
import { prisma } from "@pointage/db";
import {
  applyMapping,
  inspectSheets,
  normMatricule,
  readWorkbook,
  suggestMapping,
  type ImportContext,
} from "@pointage/excel";
import { excelMappingSchema, type DocumentJob } from "@pointage/shared";
import { getObject } from "@pointage/storage";
import { log, Unrecoverable } from "../env";
import { report, sha256 } from "../progress";

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Parsing d'un classeur. Ne touche pas aux pointages : produit un aperçu
 * (valides / rejetées) que l'utilisateur confirme depuis l'écran d'import.
 */
export async function processExcel(job: PgBoss.Job<DocumentJob>) {
  const { documentId } = job.data;
  const doc = await prisma.document.findUniqueOrThrow({
    where: { id: documentId },
    include: { period: true, template: true },
  });

  const run = await prisma.extractionJob.create({
    data: {
      documentId,
      engine: "sheetjs",
      engineVersion: "0.20.3",
      status: "RUNNING",
      startedAt: new Date(),
    },
  });
  await report(documentId, "PROCESSING", "lecture du classeur");

  try {
    const buf = await getObject(doc.storageKey);
    if (sha256(buf) !== doc.sha256)
      throw new Unrecoverable("empreinte du fichier différente de celle annoncée");

    const sheets = readWorkbook(buf, doc.filename);
    const inspections = inspectSheets(sheets);
    if (!inspections.length) throw new Unrecoverable("aucune ligne d'en-tête reconnue dans le classeur");
    const first = inspections[0]!;

    // modèle choisi à l'upload, sinon reconnu par l'empreinte des en-têtes
    const template =
      doc.template ?? (await prisma.sheetTemplate.findUnique({ where: { fingerprint: first.fingerprint } }));
    const saved = template?.columnMapping ? excelMappingSchema.safeParse(template.columnMapping) : null;

    await prisma.extractionResult.create({
      data: {
        jobId: run.id,
        page: 0,
        raw: JSON.parse(
          JSON.stringify({ kind: "inspection", sheets: inspections, suggestion: suggestMapping(first) }),
        ),
      },
    });

    if (!saved?.success) {
      await prisma.extractionJob.update({
        where: { id: run.id },
        data: { status: "DONE", finishedAt: new Date() },
      });
      await report(documentId, "MAPPING_REQUIRED", "format inconnu : associer les colonnes");
      return { status: "mapping_required" };
    }

    if (template && !doc.templateId) {
      await prisma.document.update({ where: { id: documentId }, data: { templateId: template.id } });
    }

    const [employees, codes] = await Promise.all([
      prisma.employee.findMany({ where: { active: true }, select: { id: true, matricule: true } }),
      prisma.absenceCode.findMany({ select: { code: true } }),
    ]);
    const ctx: ImportContext = {
      periodStart: day(doc.period.startDate),
      periodEnd: day(doc.period.endDate),
      employees: new Map(employees.map((e) => [normMatricule(e.matricule), e.id])),
      absenceCodes: new Set(codes.map((c) => c.code)),
    };

    const sameFormat = saved.data.sheet
      ? sheets
      : sheets.filter((s) => inspections.find((i) => i.name === s.name)?.fingerprint === first.fingerprint);
    const preview = applyMapping(sameFormat, saved.data, ctx);

    await prisma.extractionResult.create({
      data: {
        jobId: run.id,
        page: 1,
        raw: JSON.parse(JSON.stringify({ kind: "preview", mapping: saved.data, ...preview })),
        avgConfidence: 1,
      },
    });
    await prisma.extractionJob.update({
      where: { id: run.id },
      data: { status: "DONE", finishedAt: new Date() },
    });
    await report(
      documentId,
      "PREVIEW",
      `${preview.valid.length} lignes valides, ${preview.errors.length} erreurs`,
    );
    log.info({ documentId, valid: preview.valid.length, errors: preview.errors.length }, "excel parsé");
    return { status: "preview", valid: preview.valid.length, errors: preview.errors.length };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await prisma.extractionJob.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), error: message },
    });
    throw e;
  }
}
