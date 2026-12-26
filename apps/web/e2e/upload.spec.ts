import { expect, test } from "@playwright/test";
import { dailyCsv, login } from "./helpers";

// Parcours complet Excel : dépôt -> association des colonnes -> aperçu -> validation.
test("import d'un fichier du siège jusqu'à la validation", async ({ page }) => {
  await login(page, "rh@pointage.local");
  await page.goto("/upload");
  await page.getByLabel("Période").selectOption({ label: "Novembre 2026" });

  // jour différent à chaque run : la base de recette garde les pointages validés précédemment
  const day = `${String(1 + (Date.now() % 27)).padStart(2, "0")}/11/2026`;
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: `siege-${Date.now()}.csv`,
    mimeType: "text/csv",
    buffer: dailyCsv([
      ["S3001", day, "08:30", "17:30"],
      ["S3002", day, "09:00", "18:00"],
      ["S9999", day, "09:00", "18:00"],
    ]),
  });

  // format déjà reconnu (modèle officiel) ou écran d'association
  const open = page.getByRole("link", { name: "Ouvrir" }).first();
  await expect(open).toBeVisible({ timeout: 30_000 });
  await open.click();

  // attendre l'un des deux écrans avant de tester lequel s'affiche (isVisible n'attend pas)
  const mapping = page.getByRole("heading", { name: "Associer les colonnes" });
  await expect(mapping.or(page.getByText("Lignes valides", { exact: true }))).toBeVisible({
    timeout: 30_000,
  });
  if (await mapping.isVisible()) {
    await page.getByRole("button", { name: "Enregistrer le modèle et analyser" }).click();
    await expect(page.getByText("Lignes valides", { exact: true })).toBeVisible({ timeout: 30_000 });
  }

  await expect(page.getByText("employé inconnu")).toBeVisible();
  await page.getByRole("button", { name: /Confirmer l'import de 2 ligne/ }).click();
  await expect(page).toHaveURL(/\/review$/);

  await page.getByRole("button", { name: "Tout valider" }).click();
  const result = page.getByText(/ligne\(s\) validée\(s\)/);
  await expect(result).toBeVisible();
  // base neuve : 2 validées ; jour déjà utilisé par un run précédent : le contrôle
  // anti-doublon entre documents doit refuser, et dire pourquoi
  if (!(await result.textContent())?.startsWith("2 ligne")) {
    await expect(page.getByText(/déjà validé dans/).first()).toBeVisible();
  }
});

test("le dépôt depuis un téléphone propose la prise de photo", async ({ page }) => {
  await login(page, "pointeur@pointage.local");
  await page.goto("/upload");
  await expect(page.getByRole("button", { name: "Photographier la fiche" })).toBeVisible();
  await expect(page.locator('input[capture="environment"]')).toHaveCount(1);
});
