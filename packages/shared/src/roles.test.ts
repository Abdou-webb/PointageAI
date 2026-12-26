import { describe, expect, it } from "vitest";
import { can, passwordProblem, permissionForPath, ROLES } from "./roles";

describe("profils", () => {
  it("se limite à trois profils", () => {
    expect(ROLES).toEqual(["ADMIN", "RH", "POINTEUR"]);
  });

  it("le pointeur dépose des scans mais pas de fichier Excel", () => {
    expect(can("POINTEUR", "document:upload")).toBe(true);
    expect(can("POINTEUR", "excel:import")).toBe(false);
    expect(can("POINTEUR", "entry:review")).toBe(false);
    expect(can("POINTEUR", "export:create")).toBe(false);
  });

  it("la RH reprend la clôture et l'export de la paie", () => {
    expect(can("RH", "period:lock")).toBe(true);
    expect(can("RH", "export:create")).toBe(true);
    expect(can("RH", "period:reopen")).toBe(false);
  });

  it("le suivi des fiches, avec ses noms d'employés, est fermé au pointeur", () => {
    expect(permissionForPath("/tracking")).toBe("timesheet:read");
    expect(can("POINTEUR", "timesheet:read")).toBe(false);
  });

  it("seul l'administrateur gère les comptes", () => {
    expect(permissionForPath("/settings/users/abc")).toBe("user:manage");
    expect(can("ADMIN", "user:manage")).toBe(true);
    expect(can("RH", "user:manage")).toBe(false);
  });
});

describe("passwordProblem", () => {
  it("accepte un mot de passe correct", () => {
    expect(passwordProblem("Chantier2026x", "rh@pointage.local")).toBeNull();
  });

  it("refuse trop court, sans chiffre ou sans lettre", () => {
    expect(passwordProblem("abc123")).toMatch(/caractères/);
    expect(passwordProblem("motdepasselong")).toMatch(/chiffre/);
    expect(passwordProblem("12345678901")).toMatch(/lettre/);
  });

  it("refuse un mot de passe qui contient l'identifiant", () => {
    expect(passwordProblem("karim2026abc", "karim@pointage.local")).toMatch(/identifiant/);
  });
});
