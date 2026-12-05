import { z } from "zod";
import { parseDuration, parseTime, type ExcelField, type ExcelMapping } from "@pointage/shared";
import { dayOfMonth, parseDateCell, parseNumber } from "./convert";
import { columnLetter } from "./detect";
import type { SheetData } from "./workbook";

export interface ImportContext {
  periodStart: string;
  periodEnd: string;
  /** matricule normalisé -> id employé */
  employees: ReadonlyMap<string, string>;
  absenceCodes: ReadonlySet<string>;
  /** durée attribuée à un "P" dans une grille, si la société le souhaite */
  presentMinutes?: number | null;
}

export interface ParsedRow {
  sheet: string;
  row: number;
  matricule: string;
  employeeId: string;
  fullName: string | null;
  date: string;
  timeIn: number | null;
  timeOut: number | null;
  nightShift: boolean;
  breakMinutes: number;
  declaredMinutes: number | null;
  normalMinutes: number | null;
  overtimeMinutes: number | null;
  absenceCode: string | null;
  manualHours: boolean;
}

export interface RowError {
  sheet: string;
  row: number;
  column?: string;
  field?: string;
  message: string;
}

export interface ImportPreview {
  layout: ExcelMapping["layout"];
  valid: ParsedRow[];
  errors: RowError[];
  totalRows: number;
}

export const normMatricule = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/\.0$/, "");

const DEFAULT_CODE_MAP: Record<string, string> = {
  P: "P",
  X: "P",
  A: "A",
  ABS: "A",
  AJ: "AJ",
  CP: "CP",
  C: "CP",
  CONGE: "CP",
  M: "M",
  MAL: "M",
  AT: "AT",
  F: "F",
  JF: "F",
  CE: "CE",
};

const isBlank = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

// Validation finale d'une ligne candidate : structure + cohérence métier.
function rowSchema(ctx: ImportContext) {
  return z
    .object({
      matricule: z.string().min(1, "matricule manquant"),
      employeeId: z.string({ required_error: "employé inconnu" }).min(1, "employé inconnu"),
      date: z
        .string({ required_error: "date illisible", invalid_type_error: "date illisible" })
        .refine((d) => d >= ctx.periodStart && d <= ctx.periodEnd, "date hors de la période ouverte"),
      timeIn: z.number().nullable(),
      timeOut: z.number().nullable(),
      breakMinutes: z.number().min(0, "pause illisible").max(240, "pause supérieure à 4 h"),
      declaredMinutes: z
        .number()
        .min(0)
        .max(16 * 60, "plus de 16 h déclarées sur une journée")
        .nullable(),
      absenceCode: z
        .string()
        .nullable()
        .refine((c) => c == null || ctx.absenceCodes.has(c), "code absence inconnu"),
    })
    .superRefine((r, issue) => {
      if ((r.timeIn == null) !== (r.timeOut == null)) {
        issue.addIssue({
          code: "custom",
          path: [r.timeIn == null ? "timeIn" : "timeOut"],
          message: "heure manquante",
        });
      }
      if (r.timeIn != null && r.timeOut != null) {
        let span = r.timeOut - r.timeIn;
        if (span <= 0) span += 1440;
        if (r.timeIn === r.timeOut)
          issue.addIssue({ code: "custom", path: ["timeOut"], message: "entrée = sortie" });
        else if (span > 16 * 60)
          issue.addIssue({ code: "custom", path: ["timeOut"], message: "poste de plus de 16 h" });
        else if (span <= r.breakMinutes)
          issue.addIssue({
            code: "custom",
            path: ["breakMinutes"],
            message: "pause plus longue que le poste",
          });
      }
    });
}

const PATH_TO_FIELD: Record<string, ExcelField> = {
  matricule: "matricule",
  employeeId: "matricule",
  date: "date",
  timeIn: "time_in",
  timeOut: "time_out",
  breakMinutes: "break",
  declaredMinutes: "normal_hours",
  absenceCode: "absence",
};

export function applyMapping(sheets: SheetData[], mapping: ExcelMapping, ctx: ImportContext): ImportPreview {
  const valid: ParsedRow[] = [];
  const errors: RowError[] = [];
  const seen = new Set<string>();
  const schema = rowSchema(ctx);
  const codeMap = { ...DEFAULT_CODE_MAP, ...(mapping.codeMap ?? {}) };
  let totalRows = 0;

  const fieldCol: Partial<Record<ExcelField, number>> = {};
  for (const [col, field] of Object.entries(mapping.columns)) {
    if (field !== "ignore" && fieldCol[field] == null) fieldCol[field] = Number(col);
  }

  const targets = mapping.sheet ? sheets.filter((s) => s.name === mapping.sheet) : sheets;
  const [year, month] = ctx.periodStart.split("-").map(Number) as [number, number];

  for (const sheet of targets) {
    const excelRow = (i: number) => i + sheet.rowOffset + 1;
    const letter = (field: ExcelField) =>
      fieldCol[field] != null ? columnLetter(fieldCol[field]! + sheet.colOffset) : undefined;

    const push = (
      candidate: Omit<ParsedRow, "sheet" | "row" | "employeeId"> & { employeeId?: string },
      i: number,
      dayCol?: number,
    ) => {
      const res = schema.safeParse(candidate);
      if (!res.success) {
        for (const iss of res.error.issues) {
          const key = String(iss.path[0] ?? "");
          const field = PATH_TO_FIELD[key];
          const column =
            dayCol != null &&
            (key === "declaredMinutes" || key === "absenceCode" || key === "timeIn" || key === "timeOut")
              ? columnLetter(dayCol + sheet.colOffset)
              : field
                ? letter(field)
                : undefined;
          errors.push({ sheet: sheet.name, row: excelRow(i), column, field, message: iss.message });
        }
        return;
      }
      const dup = `${candidate.matricule}|${candidate.date}|${candidate.timeIn ?? ""}`;
      if (seen.has(dup)) {
        errors.push({ sheet: sheet.name, row: excelRow(i), message: "ligne en double dans le fichier" });
        return;
      }
      seen.add(dup);
      valid.push({ ...candidate, employeeId: candidate.employeeId!, sheet: sheet.name, row: excelRow(i) });
    };

    for (let i = mapping.headerRow + 1; i < sheet.rows.length; i++) {
      const row = sheet.rows[i] ?? [];
      const get = (f: ExcelField) => (fieldCol[f] != null ? row[fieldCol[f]!] : undefined);
      if (row.every(isBlank)) continue;

      const matricule = normMatricule(get("matricule"));
      // lignes de total / sous-titres sans matricule ni date : on ignore sans bruit
      if (!matricule && isBlank(get("date"))) continue;
      totalRows++;

      const base = {
        matricule,
        employeeId: ctx.employees.get(matricule),
        fullName: isBlank(get("full_name")) ? null : String(get("full_name")).trim(),
        timeIn: null as number | null,
        timeOut: null as number | null,
        nightShift: false,
        breakMinutes: 0,
        declaredMinutes: null as number | null,
        normalMinutes: null as number | null,
        overtimeMinutes: null as number | null,
        absenceCode: null as string | null,
        manualHours: false,
      };

      if (mapping.layout === "daily") {
        const timeIn = parseTime(get("time_in"));
        const timeOut = parseTime(get("time_out"));
        const brk = get("break");
        // pause : "60" = minutes, "1" / "1,5" / "1h" = heures
        const brkNum = parseNumber(brk);
        const breakMinutes = isBlank(brk)
          ? 0
          : brkNum != null && brkNum > 12
            ? brkNum
            : (parseDuration(brk) ?? -1);
        const code = cellCode(get("absence"), codeMap);
        const hours = parseDuration(get("normal_hours"));
        if (!isBlank(get("time_in")) && timeIn == null) {
          errors.push({
            sheet: sheet.name,
            row: excelRow(i),
            column: letter("time_in"),
            field: "time_in",
            message: "heure d'entrée illisible",
          });
          continue;
        }
        if (!isBlank(get("time_out")) && timeOut == null) {
          errors.push({
            sheet: sheet.name,
            row: excelRow(i),
            column: letter("time_out"),
            field: "time_out",
            message: "heure de sortie illisible",
          });
          continue;
        }
        // matricule + date sans rien d'autre (jour non travaillé laissé vide) : rien à enregistrer
        if (timeIn == null && timeOut == null && !code && hours == null) continue;
        push(
          {
            ...base,
            date: parseDateCell(get("date")) as string,
            timeIn,
            timeOut,
            nightShift: timeIn != null && timeOut != null && timeOut < timeIn,
            breakMinutes,
            declaredMinutes: timeIn == null && hours != null ? hours : null,
            absenceCode: code,
          },
          i,
        );
      } else if (mapping.layout === "totals") {
        const normal = parseDuration(get("normal_hours"));
        const ot = parseDuration(get("overtime_hours"));
        push(
          {
            ...base,
            date: ctx.periodStart,
            normalMinutes: normal ?? 0,
            overtimeMinutes: ot ?? 0,
            manualHours: true,
          },
          i,
        );
      } else {
        for (const [col, day] of Object.entries(mapping.dayColumns ?? {})) {
          const v = row[Number(col)];
          if (isBlank(v)) continue;
          const date = dayOfMonth(year, month, day);
          if (!date) continue; // 31 d'un mois de 30 jours
          const cell = parseGridCell(v, codeMap, ctx.presentMinutes ?? null);
          if (!cell) {
            errors.push({
              sheet: sheet.name,
              row: excelRow(i),
              column: columnLetter(Number(col) + sheet.colOffset),
              message: `valeur « ${String(v)} » non reconnue`,
            });
            continue;
          }
          push({ ...base, date, ...cell }, i, Number(col));
        }
      }
    }
  }

  const merged = mergeSplitShifts(valid);
  for (const c of merged.conflicts) {
    errors.push({
      sheet: c.sheet,
      row: c.row,
      message: "autre ligne incompatible pour cet employé le même jour",
    });
  }

  // une grille produit la même erreur (employé inconnu...) pour chaque jour de la ligne
  const uniq = new Map(errors.map((e) => [`${e.sheet}|${e.row}|${e.column ?? ""}|${e.message}`, e]));
  return {
    layout: mapping.layout,
    valid: merged.rows,
    errors: [...uniq.values()].filter(dedupeRowLevel()),
    totalRows,
  };
}

function dedupeRowLevel() {
  const seen = new Set<string>();
  return (e: RowError) => {
    if (e.field !== "matricule") return true;
    const k = `${e.sheet}|${e.row}|${e.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
}

/**
 * Une ligne de pointage = un employé, un jour. Les journées en deux temps
 * (8h-12h puis 14h-18h) sont fusionnées : entrée la plus tôt, sortie la plus
 * tard, et l'interruption est comptée en pause.
 */
export function mergeSplitShifts(rows: ParsedRow[]): { rows: ParsedRow[]; conflicts: ParsedRow[] } {
  const byDay = new Map<string, ParsedRow[]>();
  for (const r of rows) {
    const k = `${r.employeeId}|${r.date}`;
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  const out: ParsedRow[] = [];
  const conflicts: ParsedRow[] = [];
  for (const group of byDay.values()) {
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }
    const timed = group.every((r) => r.timeIn != null && r.timeOut != null && !r.nightShift);
    if (!timed) {
      // absence + heures, ou poste de nuit : on garde la première, le reste est signalé
      out.push(group[0]!);
      conflicts.push(...group.slice(1));
      continue;
    }
    const sorted = [...group].sort((a, b) => a.timeIn! - b.timeIn!);
    let gaps = 0;
    for (let i = 1; i < sorted.length; i++) gaps += Math.max(0, sorted[i]!.timeIn! - sorted[i - 1]!.timeOut!);
    out.push({
      ...sorted[0]!,
      timeOut: Math.max(...sorted.map((r) => r.timeOut!)),
      breakMinutes: sorted.reduce((s, r) => s + r.breakMinutes, 0) + gaps,
    });
  }
  return { rows: out, conflicts };
}

function cellCode(v: unknown, codeMap: Record<string, string>): string | null {
  if (isBlank(v)) return null;
  const k = String(v).trim().toUpperCase();
  return codeMap[k] ?? k;
}

// case d'une grille mensuelle : "8", "7,5", "P", "CP", "8-17", "08h00-17h00"
function parseGridCell(
  v: unknown,
  codeMap: Record<string, string>,
  presentMinutes: number | null,
): Pick<ParsedRow, "timeIn" | "timeOut" | "nightShift" | "declaredMinutes" | "absenceCode"> | null {
  const empty = { timeIn: null, timeOut: null, nightShift: false, declaredMinutes: null, absenceCode: null };
  const num = parseNumber(v);
  if (num != null) return num >= 0 && num <= 24 ? { ...empty, declaredMinutes: Math.round(num * 60) } : null;

  const s = String(v).trim();
  const range = /^(.+?)\s*[-–àa]\s*(.+)$/.exec(s);
  if (range && /\d/.test(s)) {
    const a = parseTime(range[1]);
    const b = parseTime(range[2]);
    if (a != null && b != null) return { ...empty, timeIn: a, timeOut: b, nightShift: b < a };
  }
  const code = codeMap[s.toUpperCase()];
  if (!code) return null;
  if (code === "P" && presentMinutes) return { ...empty, declaredMinutes: presentMinutes };
  return { ...empty, absenceCode: code };
}
