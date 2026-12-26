import { addDays, mondayOf } from "./period";

/**
 * Où en est la fiche d'un site pour une semaine :
 * off (rien d'attendu), upcoming (semaine pas finie), missing, partial (employés sans ligne),
 * redo (fiche refusée, pas encore reprise), reading, review, validated.
 */
export type CoverageState =
  "off" | "upcoming" | "missing" | "partial" | "redo" | "reading" | "review" | "validated";

/** États qui demandent une action : la semaine est finie et des heures manquent. */
export const LATE_STATES: readonly CoverageState[] = ["missing", "partial", "redo"];

export interface CoverageInput {
  /** employés actifs du site */
  expected: number;
  /** ceux qui ont au moins une ligne non rejetée cette semaine */
  covered: number;
  /** au moins une de ces lignes reste à valider */
  pending: boolean;
  /** fiches du site pour cette semaine */
  docs: { reading: number; review: number; redo: number };
  /** au moins un jour ouvré dans la semaine */
  worked: boolean;
  /** la semaine est terminée */
  over: boolean;
}

export function coverageState(c: CoverageInput): CoverageState {
  if (!c.expected || (!c.worked && !c.covered)) return "off";
  if (c.covered >= c.expected) return c.pending ? "review" : "validated";
  if (c.docs.reading) return "reading";
  if (c.docs.redo) return "redo";
  // des lignes sans employé reconnu peuvent être celles qui manquent : la RH tranche d'abord
  if (c.docs.review) return "review";
  if (!c.over) return "upcoming";
  return c.covered ? "partial" : "missing";
}

/** Lundis des semaines qui touchent l'intervalle [from, to]. */
export function weeksOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let w = mondayOf(from); w <= to; w = addDays(w, 7)) out.push(w);
  return out;
}

/** Un jour de travail est attendu dans l'intervalle : du lundi au samedi, au vendredi pour les bureaux. */
export function hasWorkday(from: string, to: string, office: boolean, holidays: ReadonlySet<string>) {
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && !(office && dow === 6) && !holidays.has(d)) return true;
  }
  return false;
}
