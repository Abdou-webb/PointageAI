export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Lundi de la semaine qui contient ce jour. */
export function mondayOf(iso: string) {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, -((dow + 6) % 7));
}

/**
 * Période de paie d'une fiche hebdomadaire, parmi les périodes ouvertes : celle du premier
 * jour, sinon celle du dernier (semaine à cheval dont le premier mois est déjà clos).
 */
export function periodForWeek<T extends { start: string; end: string }>(periods: T[], firstDay: string) {
  const holding = (day: string) => periods.find((p) => p.start <= day && day <= p.end);
  return holding(firstDay) ?? holding(addDays(firstDay, 6)) ?? null;
}
