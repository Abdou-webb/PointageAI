import { z } from "zod";

export const EXCEL_FIELDS = [
  "matricule",
  "full_name",
  "date",
  "time_in",
  "time_out",
  "break",
  "normal_hours",
  "overtime_hours",
  "absence",
  "ignore",
] as const;
export type ExcelField = (typeof EXCEL_FIELDS)[number];

export const EXCEL_FIELD_LABELS: Record<ExcelField, string> = {
  matricule: "Matricule",
  full_name: "Nom complet",
  date: "Date",
  time_in: "Heure d'entrée",
  time_out: "Heure de sortie",
  break: "Pause (min ou h)",
  normal_hours: "Heures normales",
  overtime_hours: "Heures sup.",
  absence: "Code absence",
  ignore: "— Ignorer —",
};

export const EXCEL_LAYOUTS = ["daily", "monthly_grid", "totals"] as const;
export type ExcelLayout = (typeof EXCEL_LAYOUTS)[number];

/**
 * Mapping enregistré dans sheet_templates.column_mapping.
 * columns : index de colonne (0-based, en chaîne) -> champ.
 * Pour une grille mensuelle, les colonnes jour sont repérées par dayColumns.
 */
export const excelMappingSchema = z.object({
  sheet: z.string().optional(),
  headerRow: z.number().int().min(0),
  layout: z.enum(EXCEL_LAYOUTS),
  columns: z.record(z.enum(EXCEL_FIELDS)),
  dayColumns: z.record(z.number().int().min(1).max(31)).optional(),
  /** correspondance des codes trouvés dans les cellules -> absence_codes */
  codeMap: z.record(z.string()).optional(),
});
export type ExcelMapping = z.infer<typeof excelMappingSchema>;
