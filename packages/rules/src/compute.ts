import type { OvertimeRate, RuleConfig } from "./config";
import { shiftBounds, splitDayNight, toHours, weekday, weekKey, type Segment } from "./time";

export interface WorkEntry {
  id: string;
  /** YYYY-MM-DD, jour de début du poste */
  date: string;
  timeIn: number | null;
  timeOut: number | null;
  breakMinutes?: number;
  nightShift?: boolean;
  absenceCode?: string | null;
  /** durée sans horaires (grille mensuelle) : comptée comme heures de jour */
  declaredMinutes?: number | null;
}

export interface EntryResult {
  id: string;
  date: string;
  workedMinutes: number;
  dayMinutes: number;
  nightMinutes: number;
  normalHours: number;
  overtime: Record<OvertimeRate, number>;
  /** poste incohérent (sortie <= entrée sans poste de nuit) */
  invalid: boolean;
}

export type Alert =
  | { kind: "daily_hours"; date: string; hours: number }
  | { kind: "weekly_hours"; week: string; hours: number }
  | { kind: "annual_overtime"; hours: number; cap: number }
  | { kind: "invalid_shift"; entryId: string; date: string };

export interface ComputeResult {
  entries: EntryResult[];
  alerts: Alert[];
  totals: { normalHours: number; overtime: Record<OvertimeRate, number> };
}

// la pause est retirée des tranches de jour d'abord (déjeuner), puis de nuit
function removeBreak(segments: Segment[], breakMinutes: number): Segment[] {
  let left = breakMinutes;
  const out = segments.map((s) => ({ ...s }));
  for (const pass of [false, true]) {
    for (const s of out) {
      if (left <= 0) break;
      if (s.night !== pass) continue;
      const take = Math.min(left, s.end - s.start);
      s.end -= take;
      left -= take;
    }
  }
  return out.filter((s) => s.end > s.start);
}

const zeroOt = (): Record<OvertimeRate, number> => ({ 25: 0, 50: 0, 100: 0 });

/**
 * Calcule heures normales et HS pour les pointages d'un même employé.
 * Les HS se comptent à la semaine : chaque minute au-delà de la durée légale
 * cumulée (ordre chronologique) part dans le panier de majoration selon
 * jour/nuit et jour ouvrable/repos.
 */
export function computeEntries(
  entries: WorkEntry[],
  cfg: RuleConfig,
  holidays: ReadonlySet<string> = new Set(),
): ComputeResult {
  const sorted = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.timeIn ?? 0) - (b.timeIn ?? 0),
  );

  const results: EntryResult[] = [];
  const alerts: Alert[] = [];
  const weekUsed = new Map<string, number>();
  const weekWorked = new Map<string, number>();
  const dayWorked = new Map<string, number>();

  for (const e of sorted) {
    const res: EntryResult = {
      id: e.id,
      date: e.date,
      workedMinutes: 0,
      dayMinutes: 0,
      nightMinutes: 0,
      normalHours: 0,
      overtime: zeroOt(),
      invalid: false,
    };
    results.push(res);

    let segments: Segment[];
    if (e.timeIn != null && e.timeOut != null) {
      const bounds = shiftBounds(e.timeIn, e.timeOut, !!e.nightShift);
      if (!bounds) {
        res.invalid = true;
        alerts.push({ kind: "invalid_shift", entryId: e.id, date: e.date });
        continue;
      }
      segments = removeBreak(
        splitDayNight(bounds[0], bounds[1], cfg.dayStart, cfg.nightStart),
        e.breakMinutes ?? 0,
      );
    } else if (e.declaredMinutes && e.declaredMinutes > 0) {
      segments = [{ start: cfg.dayStart, end: cfg.dayStart + e.declaredMinutes, night: false }];
    } else {
      continue;
    }

    const isRest =
      weekday(e.date) === cfg.weeklyRestDay || (cfg.holidayWork === "rest" && holidays.has(e.date));
    const wk = weekKey(e.date, cfg.weekStartsOn);
    let used = weekUsed.get(wk) ?? 0;
    const budget = cfg.weeklyLegalHours * 60;
    let normal = 0;
    const ot = zeroOt();

    for (const s of segments) {
      const len = s.end - s.start;
      if (s.night) res.nightMinutes += len;
      else res.dayMinutes += len;

      const asNormal = Math.max(0, Math.min(len, budget - used));
      normal += asNormal;
      used += asNormal;
      const extra = len - asNormal;
      if (extra > 0) {
        const rate = isRest
          ? s.night
            ? cfg.rates.nightRest
            : cfg.rates.dayRest
          : s.night
            ? cfg.rates.nightWorkday
            : cfg.rates.dayWorkday;
        ot[rate] += extra;
      }
    }

    weekUsed.set(wk, used);
    res.workedMinutes = res.dayMinutes + res.nightMinutes;
    res.normalHours = toHours(normal);
    res.overtime = { 25: toHours(ot[25]), 50: toHours(ot[50]), 100: toHours(ot[100]) };

    weekWorked.set(wk, (weekWorked.get(wk) ?? 0) + res.workedMinutes);
    dayWorked.set(e.date, (dayWorked.get(e.date) ?? 0) + res.workedMinutes);
  }

  for (const [date, m] of dayWorked) {
    if (m > cfg.alerts.maxDailyHours * 60) alerts.push({ kind: "daily_hours", date, hours: toHours(m) });
  }
  for (const [week, m] of weekWorked) {
    if (m > cfg.alerts.maxWeeklyHours * 60) alerts.push({ kind: "weekly_hours", week, hours: toHours(m) });
  }

  const totals = { normalHours: 0, overtime: zeroOt() };
  for (const r of results) {
    totals.normalHours += r.normalHours;
    totals.overtime[25] += r.overtime[25];
    totals.overtime[50] += r.overtime[50];
    totals.overtime[100] += r.overtime[100];
  }
  totals.normalHours = Math.round(totals.normalHours * 100) / 100;
  for (const k of [25, 50, 100] as const) totals.overtime[k] = Math.round(totals.overtime[k] * 100) / 100;

  return { entries: results, alerts, totals };
}

/** À appeler avec le cumul d'HS de l'année civile, période en cours incluse. */
export function checkAnnualOvertime(yearOvertimeHours: number, cfg: RuleConfig): Alert | null {
  const cap = cfg.alerts.annualOvertimeCap;
  if (cap == null || yearOvertimeHours <= cap) return null;
  return { kind: "annual_overtime", hours: yearOvertimeHours, cap };
}

export function hourlyRate(monthlySalary: number, cfg: Pick<RuleConfig, "hourlyDivisor">) {
  return Math.round((monthlySalary / cfg.hourlyDivisor) * 100) / 100;
}
