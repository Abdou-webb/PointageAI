import type PgBoss from "pg-boss";
import { matchEmployee, prisma, recomputeFor, type Prisma } from "@pointage/db";
import {
  ocrResponseSchema,
  parseQrPayload,
  scanLayoutSchema,
  type DocumentJob,
  type OcrResponse,
} from "@pointage/shared";
import { getObject, putObject } from "@pointage/storage";
import { env, log, Unrecoverable } from "../env";
import { assembleRows, entryConfidence, toDrafts } from "../ocr/assemble";
import { report, sha256 } from "../progress";

async function callOcrService(
  file: Buffer,
  filename: string,
  mimeType: string,
  layout: unknown,
  templateId: string,
) {
  const form = new FormData();
  form.append("file", new Blob([file], { type: mimeType }), filename);
  form.append("layout", JSON.stringify(layout));
  form.append("template_id", templateId);
  form.append("return_images", "true");

  const res = await fetch(`${env.ocrUrl}/ocr`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(env.ocrTimeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    // 4xx : fichier ou gabarit en cause, inutile de réessayer
    const message = `service OCR ${res.status} : ${detail.slice(0, 300)}`;
    throw res.status >= 400 && res.status < 500 ? new Unrecoverable(message) : new Error(message);
  }
  return ocrResponseSchema.parse(await res.json());
}

export async function processScan(job: PgBoss.Job<DocumentJob>) {
  const { documentId } = job.data;
  const doc = await prisma.document.findUniqueOrThrow({
    where: { id: documentId },
    include: { template: true },
  });
  if (!doc.template?.layout) throw new Unrecoverable("aucun gabarit de fiche associé au document");
  if (!doc.sheetDate) throw new Unrecoverable("date de la fiche manquante");
  const layout = scanLayoutSchema.parse(doc.template.layout);

  const run = await prisma.extractionJob.create({
    data: { documentId, engine: "indra-ocr", status: "RUNNING", startedAt: new Date() },
  });
  await report(documentId, "PROCESSING", "envoi au service OCR");

  try {
    const file = await getObject(doc.storageKey);
    if (sha256(file) !== doc.sha256)
      throw new Unrecoverable("empreinte du fichier différente de celle annoncée");

    const ocr: OcrResponse = await callOcrService(
      file,
      doc.filename,
      doc.mimeType,
      doc.template.layout,
      doc.template.id,
    );
    await report(documentId, "PROCESSING", "rapprochement des employés");

    // aperçus redressés sur disque (l'écran de validation y superpose les bbox)
    const previews = new Map<number, string>();
    for (const p of ocr.pages) {
      if (!p.image_jpeg_b64) continue;
      const key = `preview/${documentId}/${run.id}-p${p.page}.jpg`;
      await putObject(key, Buffer.from(p.image_jpeg_b64, "base64"));
      previews.set(p.page, key);
      delete p.image_jpeg_b64;
    }

    // JSON brut conservé tel quel, page par page : permet de retraiter plus tard
    await prisma.$transaction(
      ocr.pages.map((p) =>
        prisma.extractionResult.create({
          data: {
            jobId: run.id,
            page: p.page,
            raw: {
              ...p,
              engine: ocr.engine,
              engine_version: ocr.engine_version,
              preview_key: previews.get(p.page) ?? null,
            } as unknown as Prisma.InputJsonValue,
            avgConfidence: p.cells.length
              ? p.cells.reduce((s, c) => s + c.confidence, 0) / p.cells.length
              : null,
          },
        }),
      ),
    );

    // fiche imprimée par l'application : la semaine du QR fait foi sur la date saisie à l'upload
    let sheetDate = doc.sheetDate.toISOString().slice(0, 10);
    const qr = ocr.pages.map((p) => parseQrPayload(p.qr)).find(Boolean);
    if (qr) {
      if (qr.siteId !== doc.siteId)
        log.warn({ documentId, qr }, "QR d'un autre site que celui choisi au dépôt");
      if (qr.week !== sheetDate) {
        log.info({ documentId, declared: sheetDate, qr: qr.week }, "date de fiche corrigée d'après le QR");
        sheetDate = qr.week;
        await prisma.document.update({
          where: { id: documentId },
          data: { sheetDate: new Date(`${qr.week}T00:00:00Z`) },
        });
      }
    }

    const drafts = toDrafts(assembleRows(ocr, layout), layout, sheetDate);

    // un rapprochement par ligne de fiche, pas par jour
    const matches = new Map<string, Awaited<ReturnType<typeof matchEmployee>>>();
    for (const d of drafts) {
      const k = `${d.page}:${d.row}`;
      if (!matches.has(k)) {
        matches.set(
          k,
          await matchEmployee(prisma, { matricule: d.rawMatricule, name: d.rawName, siteId: doc.siteId }),
        );
      }
    }

    const used = new Set<string>();
    const rows: Prisma.TimesheetEntryCreateManyInput[] = drafts.map((d) => {
      const m = matches.get(`${d.page}:${d.row}`)!;
      // même employé deux fois sur la fiche le même jour : la 2e ligne reste à rapprocher à la main
      let employeeId = m.employeeId;
      const key = `${employeeId}|${d.workDate}`;
      if (employeeId && used.has(key)) employeeId = null;
      if (employeeId) used.add(key);

      const fieldConfidence = { ...d.fieldConfidence, employee: employeeId ? m.score : 0 };
      return {
        documentId,
        employeeId,
        rawMatricule: d.rawMatricule,
        rawName: d.rawName,
        workDate: new Date(`${d.workDate}T00:00:00Z`),
        timeIn: d.timeIn,
        timeOut: d.timeOut,
        nightShift: d.nightShift,
        breakMinutes: d.breakMinutes,
        absenceCode: d.absenceCode,
        confidence: entryConfidence(fieldConfidence),
        fieldConfidence,
        bbox: d.bbox as Prisma.InputJsonValue,
        rowIndex: d.row,
        status: "TO_REVIEW",
      };
    });

    await prisma.$transaction(
      async (tx) => {
        // retraitement : les lignes validées restent ; sans aucune validée, on repart de zéro
        const validated = await tx.timesheetEntry.count({ where: { documentId, status: "VALIDATED" } });
        await tx.timesheetEntry.deleteMany({
          where: { documentId, ...(validated ? { status: "TO_REVIEW" } : {}) },
        });
        const kept = await tx.timesheetEntry.findMany({
          where: { documentId },
          select: { rowIndex: true, employeeId: true, workDate: true },
        });
        const fresh = rows.filter(
          (r) =>
            !kept.some(
              (k) =>
                +k.workDate === +(r.workDate as Date) &&
                (k.rowIndex === r.rowIndex || (!!k.employeeId && k.employeeId === r.employeeId)),
            ),
        );
        await tx.timesheetEntry.createMany({ data: fresh });
        await recomputeFor(
          tx,
          rows.map((r) => ({ employeeId: r.employeeId ?? null, workDate: r.workDate as Date })),
        );
        await tx.extractionJob.update({
          where: { id: run.id },
          data: {
            status: "DONE",
            finishedAt: new Date(),
            engine: ocr.engine,
            engineVersion: ocr.engine_version,
          },
        });
      },
      { timeout: 60_000 },
    );

    const doubtful = rows.filter((r) => (r.confidence ?? 0) < env.reviewThreshold).length;
    await report(documentId, "TO_REVIEW", `${rows.length} pointages lus, ${doubtful} à vérifier`);
    log.info({ documentId, entries: rows.length, doubtful, timings: ocr.timings_ms }, "scan traité");
    return { entries: rows.length, doubtful };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await prisma.extractionJob.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), error: message },
    });
    throw e;
  }
}
