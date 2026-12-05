import { defineConfig, devices } from "@playwright/test";

// Parcours E2E contre une stack complète (docker compose --profile full up + seed).
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1, // les scénarios partagent la même base de recette
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    locale: "fr-FR",
    timezoneId: "Africa/Casablanca",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /upload\.spec/ },
  ],
});
