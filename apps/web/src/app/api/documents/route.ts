import { createHash } from "node:crypto";
import { getLocale } from "next-intl/server";
import { logEvent, prisma } from "@pointage/db";
import { can, guessMime, isSpreadsheetMime, MAX_UPLOAD_BYTES, uploadMetaSchema } from "@pointage/shared";
import { putObject, storageKey } from "@pointage/storage";
import { errorText } from "@/lib/error-text";
import { logger } from "@/lib/logger";
import { enqueueDocument } from "@/lib/queue";
import { canSeeSite, requirePermission } from "@/lib/session";

export const runtime = "nodejs";

const field = (form: FormData, k: string) => {
  const v = form.get(k);
  return typeof v === "string" && v !== "" ? v : undefined;
};

const refuse = async (message: string, status: number, more?: { documentId: string }) =>
  Response.json({ error: errorText(await getLocale(), message), ...more }, { status });

/** Dépôt d'un scan ou d'un classeur (multipart) : stockage, enregistrement, mise en file. */
export async function POST(req: Request) {
  let user;
  try {
    user = await requirePermission("document:upload");
  } catch (e) {
    return refuse((e as Error).message, 403);
  }

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) return refuse("fichier trop volumineux (25 Mo max)", 413);

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File) || file.size === 0) return refuse("fichier manquant", 400);
  if (file.size > MAX_UPLOAD_BYTES) return refuse("fichier trop volumineux (25 Mo max)", 413);

  const mimeType = guessMime(file.name, file.type);
  if (!mimeType) return refuse("type de fichier non pris en charge", 415);

  const meta = uploadMetaSchema.safeParse({
    siteId: field(form, "siteId"),
    periodId: field(form, "periodId"),
    templateId: field(form, "templateId"),
    sheetDate: field(form, "sheetDate"),
  });
  if (!meta.success) return refuse(meta.error.issues[0]?.message ?? "", 400);
  const input = meta.data;

  if (!canSeeSite(user, input.siteId)) return refuse("site non autorisé", 403);
  const source = isSpreadsheetMime(mimeType) ? "EXCEL" : "SCAN";
  if (source === "EXCEL" && !can(user.role, "excel:import")) {
    return refuse("le pointeur dépose uniquement des photos ou scans de fiches", 403);
  }
  if (source === "SCAN" && (!input.templateId || !input.sheetDate)) {
    return refuse("modèle de fiche et date obligatoires pour un scan", 400);
  }

  const period = await prisma.payPeriod.findUnique({ where: { id: input.periodId } });
  if (!period || period.status !== "OPEN") return refuse("période fermée", 409);

  const buf = Buffer.from(await file.arrayBuffer());
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const dup = await prisma.document.findUnique({ where: { sha256 }, select: { id: true } });
  if (dup) return Response.json({ error: "duplicate", documentId: dup.id }, { status: 409 });

  const key = storageKey(source === "SCAN" ? "scan" : "excel", sha256, file.name);
  await putObject(key, buf);

  const doc = await prisma.$transaction(async (tx) => {
    const d = await tx.document.create({
      data: {
        source,
        filename: file.name.slice(0, 255),
        mimeType,
        sizeBytes: file.size,
        storageKey: key,
        sha256,
        siteId: input.siteId,
        periodId: input.periodId,
        templateId: input.templateId || null,
        sheetDate: input.sheetDate ? new Date(`${input.sheetDate}T00:00:00Z`) : null,
        uploadedBy: user.id,
      },
    });
    await logEvent(tx, user.id, "document", d.id, "upload", file.name);
    return d;
  });

  try {
    await enqueueDocument(source, doc.id);
  } catch (e) {
    logger.error({ err: e, documentId: doc.id }, "mise en file impossible");
    await prisma.document.update({
      where: { id: doc.id },
      data: { status: "FAILED", error: "file de traitement indisponible" },
    });
    return refuse("file de traitement indisponible", 503, { documentId: doc.id });
  }
  return Response.json({ documentId: doc.id, source }, { status: 201 });
}
