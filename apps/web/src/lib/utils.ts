import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function frDate(d: Date | string, opts: Intl.DateTimeFormatOptions = {}) {
  const date = typeof d === "string" ? new Date(`${d.slice(0, 10)}T00:00:00Z`) : d;
  return date.toLocaleDateString("fr-MA", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...opts,
  });
}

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
