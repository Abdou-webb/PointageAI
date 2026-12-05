import { prisma } from "@pointage/db";
import { getObject } from "@pointage/storage";
import { canSeeSite, requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Fichier source, ou ?preview=<page> pour l'aperçu redressé produit par l'OCR. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await requirePermission("document:read");
  } catch {
    return new Response("accès refusé", { status: 403 });
  }
  const { id } = await params;
  const doc = await prisma.document.findUnique({
    where: { id },
    select: { storageKey: true, filename: true, mimeType: true, siteId: true, purgedAt: true },
  });
  if (!doc || !canSeeSite(user, doc.siteId)) return new Response("introuvable", { status: 404 });

  let key = doc.storageKey;
  let type = doc.mimeType;
  const page = new URL(req.url).searchParams.get("preview");
  if (page) {
    const result = await prisma.extractionResult.findFirst({
      where: { page: Number(page), job: { documentId: id, status: "DONE" } },
      orderBy: { job: { finishedAt: "desc" } },
      select: { raw: true },
    });
    const previewKey = (result?.raw as { preview_key?: string } | null)?.preview_key;
    if (!previewKey) return new Response("aperçu indisponible", { status: 404 });
    key = previewKey;
    type = "image/jpeg";
  } else if (doc.purgedAt) {
    return new Response("fichier purgé (durée de conservation dépassée)", { status: 410 });
  }

  const body = await getObject(key).catch(() => null);
  if (!body) return new Response("fichier absent du stockage", { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `inline; filename="${encodeURIComponent(doc.filename)}"`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
