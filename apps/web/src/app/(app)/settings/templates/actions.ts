"use server";

import { revalidatePath } from "next/cache";
import { logEvent, prisma } from "@pointage/db";
import { scanLayoutSchema, type ScanLayout } from "@pointage/shared";
import { BusinessError, runAction } from "@/lib/action";
import { requirePermission } from "@/lib/session";

export async function saveScanTemplate(id: string | null, name: string, layout: ScanLayout) {
  return runAction("saveScanTemplate", async () => {
    const user = await requirePermission("template:manage");
    if (name.trim().length < 3) throw new BusinessError("Nom du modèle trop court");
    const parsed = scanLayoutSchema.parse(layout);

    const keys = parsed.columns.map((c) => c.key);
    if (new Set(keys).size !== keys.length) throw new BusinessError("Deux colonnes ont la même clé");
    if (!parsed.columns.some((c) => c.field === "matricule" || c.field === "full_name")) {
      throw new BusinessError("Il faut au moins une colonne Matricule ou Nom pour identifier l'employé");
    }
    for (const c of parsed.columns) {
      if ((c.field === "time_in" || c.field === "time_out") && c.day == null)
        throw new BusinessError(`Colonne « ${c.key} » : jour manquant`);
    }

    const tpl = id
      ? await prisma.sheetTemplate.update({ where: { id }, data: { name: name.trim(), layout: parsed } })
      : await prisma.sheetTemplate.create({ data: { name: name.trim(), kind: "SCAN", layout: parsed } });
    await logEvent(prisma, user.id, "sheet_template", tpl.id, "layout", JSON.stringify(parsed));
    revalidatePath("/settings/templates");
    return tpl.id;
  });
}
