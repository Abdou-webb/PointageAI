import { logEvent, prisma } from "@pointage/db";
import { getObject } from "@pointage/storage";
import { requirePermission } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await requirePermission("export:create");
  } catch {
    return new Response("accès refusé", { status: 403 });
  }
  const { id } = await params;
  const exp = await prisma.export.findUnique({ where: { id }, include: { period: true } });
  if (!exp) return new Response("introuvable", { status: 404 });

  const body = await getObject(exp.storageKey);
  await logEvent(prisma, user.id, "export", exp.id, "download", exp.format);

  const isCsv = exp.format === "csv";
  const name = `pointage-${exp.period.label.toLowerCase().replace(/\s+/g, "-")}.${isCsv ? "csv" : "xlsx"}`;
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": isCsv
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
