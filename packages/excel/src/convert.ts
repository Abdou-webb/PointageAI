import { isoDate } from "@pointage/shared";

// 0 = 1899-12-30 (bug historique du 29/02/1900 inclus)
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

export function excelSerialToDate(serial: number): Date {
  return new Date(EXCEL_EPOCH + Math.round(serial) * 86_400_000);
}

/** Lit une date de cellule et la rend en AAAA-MM-JJ. Formats marocains jj/mm/aaaa prioritaires. */
export function parseDateCell(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    // SheetJS crée les dates en heure locale : on relit les composantes locales
    return isoDate(new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())));
  }
  if (typeof v === "number") {
    if (v < 20000 || v > 80000) return null; // ~1954 .. ~2119
    return isoDate(excelSerialToDate(v));
  }
  const s = String(v).trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return build(y, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  if (/^\d{5}$/.test(s)) return parseDateCell(Number(s));
  return null;
}

function build(y: number, mo: number, d: number) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null; // 31/02
  return isoDate(dt);
}

export function dayOfMonth(year: number, month: number, day: number): string | null {
  return build(year, month, day);
}

/** Nombre décimal avec virgule ou point ; null si ce n'est pas un nombre. */
export function parseNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v == null) return null;
  const s = String(v).trim().replace(/\s/g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}
