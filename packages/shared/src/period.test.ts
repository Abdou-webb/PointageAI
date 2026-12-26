import { describe, expect, it } from "vitest";
import { mondayOf, periodForWeek } from "./period";

const dec = { id: "dec", start: "2026-12-01", end: "2026-12-31" };
const jan = { id: "jan", start: "2027-01-01", end: "2027-01-31" };

describe("mondayOf", () => {
  it("ramène n'importe quel jour au lundi", () => {
    expect(mondayOf("2026-12-28")).toBe("2026-12-28");
    expect(mondayOf("2027-01-03")).toBe("2026-12-28");
  });
});

describe("periodForWeek", () => {
  it("prend la période du premier jour", () => {
    expect(periodForWeek([jan, dec], "2026-12-28")?.id).toBe("dec");
  });
  it("décembre clos : la semaine à cheval passe en janvier", () => {
    expect(periodForWeek([jan], "2026-12-28")?.id).toBe("jan");
  });
  it("aucune période ouverte pour cette semaine", () => {
    expect(periodForWeek([jan], "2026-12-14")).toBeNull();
  });
});
