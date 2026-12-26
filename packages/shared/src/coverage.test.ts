import { describe, expect, it } from "vitest";
import { coverageState, hasWorkday, weeksOf, type CoverageInput } from "./coverage";

const none = { reading: 0, review: 0, redo: 0 };
const week = (o: Partial<CoverageInput> = {}): CoverageInput => ({
  expected: 5,
  covered: 0,
  pending: false,
  docs: none,
  worked: true,
  over: true,
  ...o,
});

describe("coverageState", () => {
  it("semaine finie sans rien : manquante ; en cours : pas encore", () => {
    expect(coverageState(week())).toBe("missing");
    expect(coverageState(week({ over: false }))).toBe("upcoming");
  });
  it("employés oubliés : incomplète, même si les lignes reçues sont validées", () => {
    expect(coverageState(week({ covered: 3 }))).toBe("partial");
  });
  it("tout le monde a une ligne", () => {
    expect(coverageState(week({ covered: 5, pending: true }))).toBe("review");
    expect(coverageState(week({ covered: 5 }))).toBe("validated");
    // une photo refusée ne compte plus une fois les lignes arrivées par ailleurs
    expect(coverageState(week({ covered: 5, docs: { ...none, redo: 1 } }))).toBe("validated");
  });
  it("fiche refusée ou en lecture", () => {
    expect(coverageState(week({ docs: { ...none, redo: 1 } }))).toBe("redo");
    expect(coverageState(week({ docs: { reading: 1, review: 0, redo: 1 } }))).toBe("reading");
  });
  it("fiche reçue mais employés non reconnus : chez la RH, pas manquante", () => {
    expect(coverageState(week({ docs: { ...none, review: 1 } }))).toBe("review");
  });
  it("rien d'attendu : site sans employé, ou semaine sans jour ouvré", () => {
    expect(coverageState(week({ expected: 0 }))).toBe("off");
    expect(coverageState(week({ worked: false }))).toBe("off");
  });
});

describe("semaines d'un mois", () => {
  it("compte les semaines à cheval", () => {
    expect(weeksOf("2026-12-01", "2026-12-31")).toEqual([
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
    ]);
  });
  it("un mois qui commence un dimanche n'attend pas de fiche pour ce seul jour", () => {
    expect(hasWorkday("2026-11-01", "2026-11-01", false, new Set())).toBe(false);
  });
  it("samedi travaillé sur chantier, pas au bureau ; férié chômé partout", () => {
    expect(hasWorkday("2026-08-01", "2026-08-02", false, new Set())).toBe(true);
    expect(hasWorkday("2026-08-01", "2026-08-02", true, new Set())).toBe(false);
    expect(hasWorkday("2026-11-18", "2026-11-18", false, new Set(["2026-11-18"]))).toBe(false);
  });
});
