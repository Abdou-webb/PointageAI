import type { ExcelMapping } from "@pointage/shared";
import { detectHeaderRow, detectLayout, headerFingerprint, type Detection } from "./detect";
import { applyMapping, type ImportContext } from "./map";
import { readWorkbook, type SheetData } from "./workbook";

export * from "./detect";
export * from "./convert";
export * from "./map";
export * from "./workbook";
export * from "./template";
export * from "./export";

export interface SheetInspection {
  name: string;
  headerRow: number;
  headers: string[];
  fingerprint: string;
  detection: Detection;
  sample: unknown[][];
}

/** Première passe : on ne sait pas encore quel mapping appliquer. */
export function inspectSheets(sheets: SheetData[]): SheetInspection[] {
  return sheets.flatMap((s) => {
    const headerRow = detectHeaderRow(s.rows);
    if (headerRow < 0) return [];
    const headers = (s.rows[headerRow] ?? []).map((h) => (h == null ? "" : String(h)));
    return [
      {
        name: s.name,
        headerRow,
        headers,
        fingerprint: headerFingerprint(s.rows[headerRow] ?? []),
        detection: detectLayout(s.rows[headerRow] ?? []),
        sample: s.rows.slice(headerRow + 1, headerRow + 6),
      },
    ];
  });
}

/** Mapping proposé automatiquement à partir de la détection. */
export function suggestMapping(insp: SheetInspection): ExcelMapping {
  return {
    headerRow: insp.headerRow,
    layout: insp.detection.layout,
    columns: insp.detection.columns,
    dayColumns: insp.detection.layout === "monthly_grid" ? insp.detection.dayColumns : undefined,
  };
}

/** Un mapping auto n'est accepté sans écran que s'il couvre l'essentiel. */
export function isMappingComplete(m: ExcelMapping) {
  const fields = new Set(Object.values(m.columns));
  if (!fields.has("matricule")) return false;
  if (m.layout === "daily")
    return (
      fields.has("date") && (fields.has("time_in") || fields.has("normal_hours") || fields.has("absence"))
    );
  if (m.layout === "monthly_grid") return Object.keys(m.dayColumns ?? {}).length >= 28;
  return fields.has("normal_hours") || fields.has("overtime_hours");
}

export function parseWorkbook(
  buf: Buffer | Uint8Array,
  filename: string,
  mapping: ExcelMapping,
  ctx: ImportContext,
) {
  const sheets = readWorkbook(buf, filename);
  // plusieurs onglets au même format (un par mois / par employé) : on les prend tous
  const fp = mapping.sheet ? null : inspectSheets(sheets)[0]?.fingerprint;
  const targets = fp ? sheets.filter((s) => inspectSheets([s])[0]?.fingerprint === fp) : sheets;
  return applyMapping(targets, mapping, ctx);
}
