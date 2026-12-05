import { prisma } from "@pointage/db";
import { buildOfficialTemplate } from "@pointage/excel";
import { requirePermission, siteScope } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Modèle Excel officiel, pré-rempli avec les matricules visibles par l'utilisateur. */
export async function GET() {
  let user;
  try {
    user = await requirePermission("document:upload");
  } catch {
    return new Response("accès refusé", { status: 403 });
  }
  const [employees, codes] = await Promise.all([
    prisma.employee.findMany({
      where: { active: true, ...siteScope(user) },
      select: { matricule: true, fullName: true },
      orderBy: { matricule: "asc" },
    }),
    prisma.absenceCode.findMany({ select: { code: true, label: true }, orderBy: { code: "asc" } }),
  ]);
  const buf = await buildOfficialTemplate(employees, codes);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="modele-pointage.xlsx"',
    },
  });
}
