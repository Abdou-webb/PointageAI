import { expect, test } from "@playwright/test";
import { login, PASSWORD } from "./helpers";

test("identifiants invalides refusés", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("rh@pointage.local");
  await page.getByLabel("Mot de passe").fill(PASSWORD + "x");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("Identifiants incorrects.")).toBeVisible();
});

test("une page protégée renvoie vers la connexion", async ({ page }) => {
  await page.goto("/periods");
  await expect(page).toHaveURL(/\/login\?callbackUrl=/);
});

test("le pointeur ne voit pas les écrans RH", async ({ page }) => {
  await login(page, "pointeur@pointage.local");
  await expect(page.getByRole("link", { name: "Déposer" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Périodes de paie" })).toHaveCount(0);
  await page.goto("/audit");
  await expect(page).toHaveURL(/denied=1/);
});

test("l'API refuse un rôle non autorisé", async ({ page }) => {
  await login(page, "pointeur@pointage.local");
  const res = await page.request.get("/api/exports/inexistant");
  expect(res.status()).toBe(403);
});

test("bascule en arabe (RTL)", async ({ page }) => {
  await login(page, "rh@pointage.local");
  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "Français" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});
