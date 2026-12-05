import { describe, expect, it } from "vitest";
import { AGRICOLE, NON_AGRICOLE, resolveConfig } from "./config";
import { checkAnnualOvertime, computeEntries, hourlyRate, type WorkEntry } from "./compute";
import { splitDayNight, weekKey } from "./time";

const h = (hh: number, mm = 0) => hh * 60 + mm;

// semaine de référence : lundi 30/11/2026 -> dimanche 06/12/2026
const MON = "2026-11-30";
const TUE = "2026-12-01";
const WED = "2026-12-02";
const THU = "2026-12-03";
const FRI = "2026-12-04";
const SAT = "2026-12-05";
const SUN = "2026-12-06";

let seq = 0;
const entry = (date: string, from: number, to: number, extra: Partial<WorkEntry> = {}): WorkEntry => ({
  id: `e${++seq}`,
  date,
  timeIn: from,
  timeOut: to,
  ...extra,
});

describe("splitDayNight", () => {
  it("18h-23h = 3h jour + 2h nuit", () => {
    const segs = splitDayNight(h(18), h(23), h(6), h(21));
    expect(segs).toEqual([
      { start: h(18), end: h(21), night: false },
      { start: h(21), end: h(23), night: true },
    ]);
  });

  it("20h-7h le lendemain", () => {
    const segs = splitDayNight(h(20), h(7) + 1440, h(6), h(21));
    expect(segs.map((s) => [s.end - s.start, s.night])).toEqual([
      [60, false],
      [540, true],
      [60, false],
    ]);
  });

  it("plage vide", () => {
    expect(splitDayNight(h(8), h(8), h(6), h(21))).toEqual([]);
  });
});

describe("weekKey", () => {
  it("rattache le dimanche à la semaine commencée le lundi", () => {
    expect(weekKey(SUN)).toBe(MON);
    expect(weekKey(MON)).toBe(MON);
  });
});

describe("computeEntries", () => {
  it("45h du lundi au vendredi -> 1h à 25 % le vendredi", () => {
    const week = [MON, TUE, WED, THU, FRI].map((d) => entry(d, h(8), h(17)));
    const { entries, totals } = computeEntries(week, NON_AGRICOLE);
    expect(totals.normalHours).toBe(44);
    expect(totals.overtime).toEqual({ 25: 1, 50: 0, 100: 0 });
    expect(entries.at(-1)?.overtime[25]).toBe(1);
    expect(entries.at(-1)?.normalHours).toBe(8);
  });

  it("déduit la pause des heures de jour", () => {
    const { entries } = computeEntries([entry(MON, h(8), h(17), { breakMinutes: 60 })], NON_AGRICOLE);
    expect(entries[0]?.workedMinutes).toBe(480);
    expect(entries[0]?.dayMinutes).toBe(480);
  });

  it("poste de nuit 22h-6h compté au jour de début", () => {
    const { entries } = computeEntries([entry(TUE, h(22), h(6), { nightShift: true })], NON_AGRICOLE);
    expect(entries[0]).toMatchObject({ date: TUE, nightMinutes: 480, dayMinutes: 0, normalHours: 8 });
  });

  it("sortie avant entrée sans poste de nuit = incohérence", () => {
    const { entries, alerts } = computeEntries([entry(TUE, h(17), h(8))], NON_AGRICOLE);
    expect(entries[0]?.invalid).toBe(true);
    expect(alerts).toContainEqual(expect.objectContaining({ kind: "invalid_shift" }));
  });

  it("dépassement à cheval jour/nuit un jour ouvrable", () => {
    // 43h déjà faites, puis 18h-23h le vendredi
    const week = [
      ...[MON, TUE, WED, THU].map((d) => entry(d, h(8), h(17))), // 36h
      entry(FRI, h(8), h(15)), // 43h
      entry(FRI, h(18), h(23)),
    ];
    const { entries } = computeEntries(week, NON_AGRICOLE);
    const last = entries.at(-1)!;
    expect(last.normalHours).toBe(1);
    expect(last.overtime).toEqual({ 25: 2, 50: 2, 100: 0 });
  });

  it("HS le dimanche : 50 % de jour, 100 % de nuit", () => {
    const week = [
      ...[MON, TUE, WED, THU].map((d) => entry(d, h(8), h(17))),
      entry(FRI, h(8), h(16)), // 44h pile
      entry(SAT, h(8), h(11)),
      entry(SUN, h(10), h(14)),
      entry(SUN, h(22), h(2), { nightShift: true }),
    ];
    const { entries, totals } = computeEntries(week, NON_AGRICOLE);
    expect(entries.find((e) => e.date === SAT)?.overtime[25]).toBe(3);
    const sunday = entries.filter((e) => e.date === SUN);
    expect(sunday[0]?.overtime[50]).toBe(4);
    expect(sunday[1]?.overtime[100]).toBe(4);
    expect(totals.overtime).toEqual({ 25: 3, 50: 4, 100: 4 });
  });

  it("travail le dimanche sous les 44h : pas d'HS", () => {
    const { totals } = computeEntries([entry(SUN, h(8), h(12))], NON_AGRICOLE);
    expect(totals).toEqual({ normalHours: 4, overtime: { 25: 0, 50: 0, 100: 0 } });
  });

  it("jour férié traité comme repos si paramétré", () => {
    const cfg = resolveConfig(NON_AGRICOLE, { holidayWork: "rest" });
    const week = [
      ...[MON, TUE, WED, THU].map((d) => entry(d, h(8), h(17))),
      entry(FRI, h(8), h(16)),
      entry(SAT, h(9), h(11)),
    ];
    const { totals } = computeEntries(week, cfg, new Set([SAT]));
    expect(totals.overtime).toEqual({ 25: 0, 50: 2, 100: 0 });
  });

  it("les semaines sont indépendantes", () => {
    const twoWeeks = [MON, TUE, WED, THU, FRI, "2026-12-07"].map((d) => entry(d, h(7), h(16)));
    const { totals } = computeEntries(twoWeeks, NON_AGRICOLE);
    expect(totals.overtime[25]).toBe(1);
    expect(totals.normalHours).toBe(53);
  });

  it("agricole : 48h et nuit à partir de 20h", () => {
    const week = [MON, TUE, WED, THU, FRI].map((d) => entry(d, h(7), h(16), { breakMinutes: 0 }));
    week.push(entry(SAT, h(17), h(22)));
    const { entries } = computeEntries(week, AGRICOLE);
    const sat = entries.at(-1)!;
    // 45h + 3h normales, puis 20h-22h hors budget et de nuit
    expect(sat.normalHours).toBe(3);
    expect(sat.overtime[50]).toBe(2);
  });

  it("absences sans horaires ignorées dans le calcul", () => {
    const { entries } = computeEntries(
      [{ id: "a", date: MON, timeIn: null, timeOut: null, absenceCode: "CP" }],
      NON_AGRICOLE,
    );
    expect(entries[0]?.workedMinutes).toBe(0);
  });

  it("durée déclarée sans horaires (grille mensuelle)", () => {
    const week = [MON, TUE, WED, THU, FRI].map((d, i) => ({
      id: `g${i}`,
      date: d,
      timeIn: null,
      timeOut: null,
      declaredMinutes: 9 * 60,
    }));
    const { totals } = computeEntries(week, NON_AGRICOLE);
    expect(totals).toEqual({ normalHours: 44, overtime: { 25: 1, 50: 0, 100: 0 } });
  });

  it("alertes journée > 10h et semaine > 60h", () => {
    const week = [MON, TUE, WED, THU, FRI, SAT].map((d) => entry(d, h(6), h(17)));
    const { alerts } = computeEntries(week, NON_AGRICOLE);
    expect(alerts.filter((a) => a.kind === "daily_hours")).toHaveLength(6);
    expect(alerts).toContainEqual({ kind: "weekly_hours", week: MON, hours: 66 });
  });
});

describe("divers", () => {
  it("taux horaire = salaire / 191", () => {
    expect(hourlyRate(5730, NON_AGRICOLE)).toBe(30);
  });

  it("contingent annuel désactivé tant qu'aucun plafond", () => {
    expect(checkAnnualOvertime(500, NON_AGRICOLE)).toBeNull();
    const cfg = resolveConfig(NON_AGRICOLE, { alerts: { annualOvertimeCap: 100 } });
    expect(checkAnnualOvertime(120, cfg)).toEqual({ kind: "annual_overtime", hours: 120, cap: 100 });
  });
});
