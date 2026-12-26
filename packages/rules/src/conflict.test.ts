import { describe, expect, it } from "vitest";
import { claimsConflict, type DayClaim } from "./conflict";

const h = (hh: number, mm = 0) => hh * 60 + mm;
const shift = (date: string, from: number, to: number, extra: Partial<DayClaim> = {}): DayClaim => ({
  date,
  timeIn: from,
  timeOut: to,
  ...extra,
});
const empty = (date: string, extra: Partial<DayClaim> = {}): DayClaim => ({
  date,
  timeIn: null,
  timeOut: null,
  ...extra,
});
const D = "2026-12-03";
const NEXT = "2026-12-04";

describe("claimsConflict", () => {
  it("même poste lu avec 5 minutes d'écart sur deux photos", () => {
    expect(claimsConflict(shift(D, h(8), h(17)), shift(D, h(8, 5), h(17)))).toBe(true);
  });

  it("matin sur un chantier, après-midi sur un autre : les deux comptent", () => {
    expect(claimsConflict(shift(D, h(8), h(12)), shift(D, h(12), h(17)))).toBe(false);
  });

  it("poste de nuit qui déborde sur le poste du lendemain", () => {
    const night = shift(D, h(22), h(6), { nightShift: true });
    expect(claimsConflict(night, shift(NEXT, h(5), h(13)))).toBe(true);
    expect(claimsConflict(night, shift(NEXT, h(6), h(14)))).toBe(false);
  });

  it("durée déclarée sans horaires et poste horodaté le même jour", () => {
    expect(claimsConflict(empty(D, { declaredMinutes: 480 }), shift(D, h(8), h(17)))).toBe(true);
    expect(claimsConflict(empty(D, { declaredMinutes: 480 }), shift(NEXT, h(8), h(17)))).toBe(false);
  });

  it("absence comptée deux fois, ou contredite par un poste", () => {
    expect(claimsConflict(empty(D, { absenceCode: "CP" }), empty(D, { absenceCode: "CP" }))).toBe(true);
    expect(claimsConflict(empty(D, { absenceCode: "CP" }), shift(D, h(8), h(17)))).toBe(true);
  });

  it("« P » sans horaires ne bloque rien", () => {
    expect(claimsConflict(empty(D, { absenceCode: "P" }), shift(D, h(8), h(17)))).toBe(false);
  });
});
