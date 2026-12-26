/** Total d'un employé sur une période de paie. */
export interface HoursTotal {
  matricule: string;
  fullName: string;
  hours: number;
}

export interface HoursVariance {
  matricule: string;
  fullName: string;
  /** gone : payé le mois précédent, rien ce mois-ci ; new : l'inverse */
  kind: "gone" | "new" | "less" | "more";
  before: number;
  after: number;
}

/**
 * Écarts à relire avant la clôture. Un écart compte s'il dépasse à la fois une journée et 20 % :
 * en dessous, c'est la variation normale d'un mois à l'autre.
 */
export function hoursVariance(
  current: HoursTotal[],
  previous: HoursTotal[],
  { minHours = 8, minRatio = 0.2 } = {},
): HoursVariance[] {
  const before = new Map(previous.map((p) => [p.matricule, p]));
  const after = new Map(current.map((c) => [c.matricule, c]));
  const out: HoursVariance[] = [];
  for (const matricule of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(matricule)?.hours ?? 0;
    const a = after.get(matricule)?.hours ?? 0;
    const diff = Math.abs(a - b);
    if (!diff) continue;
    const kind = !a ? "gone" : !b ? "new" : a < b ? "less" : "more";
    if ((kind === "less" || kind === "more") && (diff < minHours || diff < b * minRatio)) continue;
    const who = after.get(matricule) ?? before.get(matricule)!;
    out.push({ matricule, fullName: who.fullName, kind, before: b, after: a });
  }
  return out.sort(
    (x, y) =>
      Math.abs(y.after - y.before) - Math.abs(x.after - x.before) || x.matricule.localeCompare(y.matricule),
  );
}
