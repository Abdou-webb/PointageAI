export type OvertimeRate = 25 | 50 | 100;

export interface RuleConfig {
  /** durée légale hebdo au-delà de laquelle on compte des HS */
  weeklyLegalHours: number;
  /** début de la plage de jour, en minutes depuis minuit */
  dayStart: number;
  /** début de la plage de nuit */
  nightStart: number;
  /** jour de repos hebdomadaire, 0 = dimanche (convention Date.getUTCDay) */
  weeklyRestDay: number;
  /** premier jour de la semaine de calcul, 1 = lundi */
  weekStartsOn: number;
  rates: {
    dayWorkday: OvertimeRate;
    nightWorkday: OvertimeRate;
    dayRest: OvertimeRate;
    nightRest: OvertimeRate;
  };
  /**
   * Traitement des heures travaillées un jour férié. Pas tranché avec la paie :
   * "workday" = comme un jour ouvrable, "rest" = majorations du repos hebdo.
   */
  holidayWork: "workday" | "rest";
  alerts: {
    maxDailyHours: number;
    maxWeeklyHours: number;
    /** contingent annuel d'HS, null tant que le juriste RH n'a pas fixé le plafond */
    annualOvertimeCap: number | null;
  };
  /** diviseur salaire mensuel -> taux horaire */
  hourlyDivisor: number;
}

// Code du travail, art. 184 et 201 — secteur non agricole
export const NON_AGRICOLE: RuleConfig = {
  weeklyLegalHours: 44,
  dayStart: 6 * 60,
  nightStart: 21 * 60,
  weeklyRestDay: 0,
  weekStartsOn: 1,
  rates: { dayWorkday: 25, nightWorkday: 50, dayRest: 50, nightRest: 100 },
  holidayWork: "workday",
  alerts: { maxDailyHours: 10, maxWeeklyHours: 60, annualOvertimeCap: null },
  hourlyDivisor: 191,
};

// 2 496 h/an soit 48 h/semaine, nuit de 20 h à 5 h
export const AGRICOLE: RuleConfig = {
  ...NON_AGRICOLE,
  weeklyLegalHours: 48,
  dayStart: 5 * 60,
  nightStart: 20 * 60,
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export function resolveConfig(
  base: RuleConfig,
  ...overrides: (DeepPartial<RuleConfig> | null | undefined)[]
) {
  let out: RuleConfig = { ...base, rates: { ...base.rates }, alerts: { ...base.alerts } };
  for (const o of overrides) {
    if (!o) continue;
    out = {
      ...out,
      ...o,
      rates: { ...out.rates, ...(o.rates ?? {}) },
      alerts: { ...out.alerts, ...(o.alerts ?? {}) },
    } as RuleConfig;
  }
  return out;
}
