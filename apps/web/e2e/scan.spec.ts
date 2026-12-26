import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// Fiche hebdo standard générée par apps/ocr-service/scripts/make_synthetic_sheet.py (--rows 20 --seed 7).
// Le test passe par le vrai service OCR : compter ~10-20 s de traitement.
const SAMPLE = fileURLToPath(new URL("./fixtures/fiche_synth_007.png", import.meta.url));

test("scan d'une fiche papier : OCR, rapprochement, validation", async ({ page }) => {
  test.setTimeout(150_000);
  await login(page, "rh@pointage.local");
  await page.goto("/upload");
  await page.getByLabel("Période").selectOption({ label: "Novembre 2026" });
  await page.getByLabel("Site").selectOption({ label: "Chantier Anfa Park" });
  await page.getByLabel("Modèle de fiche").selectOption({ label: "Fiche hebdo standard" });
  await page.getByLabel("Premier jour de la fiche").fill("2026-11-23");

  await page.locator('input[type="file"][multiple]').setInputFiles(SAMPLE);
  // la photo attend l'accord de l'utilisateur avant de partir
  await page.getByRole("button", { name: /^Envoyer/ }).click();

  const duplicate = page.getByText("Ce fichier a déjà été déposé.");
  const open = page.getByRole("link", { name: "Ouvrir" }).first();
  await expect(open.or(duplicate)).toBeVisible({ timeout: 120_000 });
  test.skip(await duplicate.isVisible(), "fiche déjà déposée lors d'un run précédent (empreinte identique)");
  await open.click();

  await expect(page).toHaveURL(/\/review$/);
  // les 4 employés de la fiche sont reconnus par leur matricule
  for (const m of ["C1001", "C1002", "C1003", "C1004"]) {
    await expect(page.locator("select option:checked", { hasText: m }).first()).toBeAttached();
  }
  // l'aperçu redressé et les zones lues sont affichés
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();

  await page.getByRole("button", { name: "Tout valider" }).click();
  await expect(page.getByText(/ligne\(s\) validée\(s\)/)).toBeVisible();
});
