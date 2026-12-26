import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** noms de jours et de mois dans la langue de l'écran ; les chiffres restent latins */
const intl = (locale: string) => (locale === "ar" ? "ar-MA" : "fr-MA");

export function frDate(d: Date | string, opts: Intl.DateTimeFormatOptions = {}, locale = "fr") {
  const date = typeof d === "string" ? new Date(`${d.slice(0, 10)}T00:00:00Z`) : d;
  return date.toLocaleDateString(intl(locale), {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...opts,
  });
}

/** « novembre 2026 » à partir de 2026-11 */
export const monthName = (month: string, locale: string, opts: Intl.DateTimeFormatOptions = {}) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(intl(locale), {
    timeZone: "UTC",
    month: "long",
    ...opts,
  });

/** les sept jours, à partir du dimanche (0) ou du lundi (1) */
export const dayNames = (locale: string, weekday: "short" | "long", from: 0 | 1 = 1) =>
  Array.from({ length: 7 }, (_, i) =>
    // le 7 janvier 2024 est un dimanche
    new Date(Date.UTC(2024, 0, 7 + from + i)).toLocaleDateString(intl(locale), { timeZone: "UTC", weekday }),
  );

export function frDateTime(d: Date) {
  return d.toLocaleString("fr-MA", { timeZone: "Africa/Casablanca", dateStyle: "short", timeStyle: "short" });
}

/** 8.5 -> "8,50" ; 0 -> "" pour alléger les grilles */
export function hours(v: number | string | { toNumber(): number } | null | undefined, blankZero = true) {
  const n = v == null ? 0 : typeof v === "object" ? v.toNumber() : Number(v);
  if (blankZero && n === 0) return "";
  return n.toFixed(2).replace(".", ",");
}

export const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)} %`);

/** date du jour au Maroc, AAAA-MM-JJ */
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Casablanca" });

/** lundi de la semaine courante, AAAA-MM-JJ */
export function currentMonday() {
  const d = new Date();
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
