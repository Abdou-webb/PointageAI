import { z } from "zod";

// Gabarit d'une fiche papier. Toutes les coordonnées sont en fractions (0..1)
// pour ne pas dépendre de la résolution du scan. Le service OCR Python
// lit exactement la même structure (app/layout.py).

export const SCAN_FIELDS = [
  "matricule",
  "full_name",
  "time_in",
  "time_out",
  "break",
  "absence",
  "overtime",
  "signature",
  "ignore",
] as const;
export type ScanField = (typeof SCAN_FIELDS)[number];

export const boxSchema = z
  .object({
    x0: z.number().min(0).max(1),
    y0: z.number().min(0).max(1),
    x1: z.number().min(0).max(1),
    y1: z.number().min(0).max(1),
  })
  .refine((b) => b.x1 > b.x0 && b.y1 > b.y0, "boîte vide");

export const scanColumnSchema = z.object({
  key: z.string().min(1),
  field: z.enum(SCAN_FIELDS),
  /** décalage en jours depuis la date de la fiche (0 = premier jour) */
  day: z.number().int().min(0).max(30).optional(),
  /** bornes horizontales relatives au tableau */
  x0: z.number().min(0).max(1),
  x1: z.number().min(0).max(1),
});

export const scanLayoutSchema = z.object({
  version: z.literal(1).default(1),
  table: boxSchema,
  headerRows: z.number().int().min(0).max(5).default(1),
  rowCount: z.number().int().min(1).max(80),
  columns: z.array(scanColumnSchema).min(1),
  nightShift: z.boolean().default(false),
});

export type ScanLayout = z.infer<typeof scanLayoutSchema>;
export type ScanColumn = z.infer<typeof scanColumnSchema>;

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/**
 * Gabarit de la fiche hebdo standard proposée aux chantiers :
 * matricule | nom | 7 x (entrée, sortie) | absence | signature
 */
export function weeklyStandardLayout(rowCount = 20): ScanLayout {
  const cols: ScanColumn[] = [
    { key: "matricule", field: "matricule", x0: 0, x1: 0.08 },
    { key: "full_name", field: "full_name", x0: 0.08, x1: 0.24 },
  ];
  const start = 0.24;
  const w = (0.9 - start) / 14;
  DAYS.forEach((d, i) => {
    cols.push({
      key: `time_in_${d}`,
      field: "time_in",
      day: i,
      x0: start + 2 * i * w,
      x1: start + (2 * i + 1) * w,
    });
    cols.push({
      key: `time_out_${d}`,
      field: "time_out",
      day: i,
      x0: start + (2 * i + 1) * w,
      x1: start + (2 * i + 2) * w,
    });
  });
  cols.push({ key: "absence", field: "absence", x0: 0.9, x1: 0.95 });
  cols.push({ key: "signature", field: "signature", x0: 0.95, x1: 1 });
  return {
    version: 1,
    table: { x0: 0.04, y0: 0.14, x1: 0.96, y1: 0.94 },
    headerRows: 2,
    rowCount,
    columns: cols,
    nightShift: false,
  };
}

// QR imprimé sur les fiches générées par l'application : PTG1|<modèle>|<site>|<lundi>
export const qrPayload = (templateId: string, siteId: string, week: string) =>
  `PTG1|${templateId}|${siteId}|${week}`;

export function parseQrPayload(text: string | null | undefined) {
  const m = /^PTG1\|([^|]+)\|([^|]+)\|(\d{4}-\d{2}-\d{2})$/.exec(text?.trim() ?? "");
  return m ? { templateId: m[1]!, siteId: m[2]!, week: m[3]! } : null;
}
