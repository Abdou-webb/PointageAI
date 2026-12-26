import type { LegalAlert } from "@pointage/db";
import { frDate } from "./utils";

const h = (n: number) => `${String(n).replace(".", ",")} h`;

export function alertText(a: LegalAlert) {
  const over = `${h(a.hours)} (plafond ${h(a.limit)})`;
  if (a.kind === "daily_hours") return `${over} le ${frDate(a.when)}`;
  if (a.kind === "weekly_hours") return `${over} la semaine du ${frDate(a.when)}`;
  return `${over} d'heures supplémentaires en ${a.when}`;
}
