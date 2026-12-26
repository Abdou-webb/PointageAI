import { shiftBounds } from "./time";

/** Ce qu'une ligne de pointage « réclame » pour un employé, un jour donné. */
export interface DayClaim {
  /** YYYY-MM-DD */
  date: string;
  timeIn: number | null;
  timeOut: number | null;
  nightShift?: boolean;
  declaredMinutes?: number | null;
  manualHours?: boolean;
  absenceCode?: string | null;
}

const DAY = 1440;
const dayIndex = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

function interval(c: DayClaim): [number, number] | null {
  if (c.timeIn == null || c.timeOut == null) return null;
  const b = shiftBounds(c.timeIn, c.timeOut, !!c.nightShift);
  if (!b) return null;
  const base = dayIndex(c.date) * DAY;
  return [base + b[0], base + b[1]];
}

// « P » sans horaires ne porte ni heures ni absence : le compter deux fois est sans effet
const counts = (c: DayClaim) =>
  !!c.declaredMinutes || !!c.manualHours || (!!c.absenceCode && c.absenceCode !== "P");

/**
 * Deux lignes du même employé peuvent-elles être payées toutes les deux ?
 * Oui pour deux postes disjoints (matin sur un chantier, après-midi sur un autre).
 * Non si les horaires se recouvrent, même de quelques minutes et même à cheval sur minuit,
 * ou si l'une des deux n'a pas d'horaires (durée déclarée, absence) le même jour.
 */
export function claimsConflict(a: DayClaim, b: DayClaim): boolean {
  const ia = interval(a);
  const ib = interval(b);
  if (ia && ib) return ia[0] < ib[1] && ib[0] < ia[1];
  if (a.date !== b.date) return false;
  return (!!ia || counts(a)) && (!!ib || counts(b));
}
