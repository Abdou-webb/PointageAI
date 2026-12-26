import type { Tx } from "./client";

export interface ClosedPeriod {
  label: string;
  startDate: Date;
  endDate: Date;
}

/** Périodes verrouillées ou exportées qui touchent l'intervalle [from, to]. */
export function closedPeriods(tx: Tx, from: Date, to: Date): Promise<ClosedPeriod[]> {
  return tx.payPeriod.findMany({
    where: { status: { not: "OPEN" }, startDate: { lte: to }, endDate: { gte: from } },
    select: { label: true, startDate: true, endDate: true },
  });
}

/** Idem pour une liste de jours, pas forcément contigus. */
export async function closedPeriodsFor(tx: Tx, days: Date[]) {
  if (!days.length) return [];
  const t = days.map((d) => d.getTime());
  return closedPeriods(tx, new Date(Math.min(...t)), new Date(Math.max(...t)));
}

/**
 * Libellé de la période close qui contient ce jour, sinon null. Le jour fait foi, pas la
 * période du document : une fiche du 28/12 au 03/01 porte des jours de deux mois de paie.
 */
export function closedOn(periods: ClosedPeriod[], day: Date): string | null {
  return periods.find((p) => p.startDate <= day && day <= p.endDate)?.label ?? null;
}
