import { expect, type Page } from "@playwright/test";

export const PASSWORD = process.env.SEED_PASSWORD ?? "pointage-dev";

export async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/**
 * Petit fichier "ligne par jour" généré à la volée. La colonne « Réf <horodatage> »
 * rend le format inconnu à chaque run : l'écran d'association est toujours testé.
 */
export function dailyCsv(rows: [string, string, string, string][]) {
  const run = Date.now();
  const head = `Matricule;Nom;Date;Entrée;Sortie;Réf ${run}`;
  const body = rows.map((r) => [r[0], "", ...r.slice(1), "x"].join(";")).join("\r\n");
  return Buffer.from(`${head}\r\n${body}\r\n`, "utf8");
}
