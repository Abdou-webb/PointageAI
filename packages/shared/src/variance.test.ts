import { describe, expect, it } from "vitest";
import { hoursVariance } from "./variance";

const p = (matricule: string, hours: number) => ({ matricule, fullName: matricule, hours });

describe("hoursVariance", () => {
  it("signale les disparus et les nouveaux, les plus gros écarts d'abord", () => {
    const r = hoursVariance([p("C2", 40)], [p("C1", 180)]);
    expect(r.map((x) => [x.matricule, x.kind])).toEqual([
      ["C1", "gone"],
      ["C2", "new"],
    ]);
  });
  it("ignore la variation normale d'un mois à l'autre", () => {
    expect(hoursVariance([p("C1", 170)], [p("C1", 190)])).toEqual([]);
    // 30 % mais seulement 3 heures
    expect(hoursVariance([p("C1", 7)], [p("C1", 10)])).toEqual([]);
  });
  it("garde les vraies baisses et hausses", () => {
    expect(hoursVariance([p("C1", 120)], [p("C1", 190)])[0]).toMatchObject({
      kind: "less",
      before: 190,
      after: 120,
    });
    expect(hoursVariance([p("C1", 250)], [p("C1", 190)])[0]?.kind).toBe("more");
  });
  it("sans heures des deux côtés, rien à dire", () => {
    expect(hoursVariance([p("C1", 0)], [p("C1", 0)])).toEqual([]);
  });
});
