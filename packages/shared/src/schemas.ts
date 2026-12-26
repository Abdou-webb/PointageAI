import { z } from "zod";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const SCAN_MIME = ["application/pdf", "image/jpeg", "image/png", "image/tiff", "image/webp"] as const;
export const EXCEL_MIME = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
] as const;

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date attendue au format AAAA-MM-JJ");

const ACCEPTED_MIME: readonly string[] = [...SCAN_MIME, ...EXCEL_MIME];

/** Type MIME d'après l'extension quand le navigateur n'en fournit pas (fréquent pour .csv / .xls). */
export function guessMime(filename: string, declared?: string | null): string | null {
  if (declared && ACCEPTED_MIME.includes(declared)) return declared;
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const byExt: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    tif: "image/tiff",
    tiff: "image/tiff",
    webp: "image/webp",
    csv: "text/csv",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
  return byExt[ext] ?? null;
}

export const isSpreadsheetMime = (mime: string) => (EXCEL_MIME as readonly string[]).includes(mime);

/** Champs envoyés avec le fichier (formulaire multipart de l'écran de dépôt). */
export const uploadMetaSchema = z.object({
  siteId: z.string().min(1),
  periodId: z.string().min(1),
  templateId: z.string().optional(),
  sheetDate: isoDateSchema.optional(),
});

export const ENTRY_EDITABLE_FIELDS = [
  "employeeId",
  "workDate",
  "timeIn",
  "timeOut",
  "breakMinutes",
  "nightShift",
  "absenceCode",
] as const;
export type EntryEditableField = (typeof ENTRY_EDITABLE_FIELDS)[number];

export const entryPatchSchema = z.discriminatedUnion("field", [
  z.object({ entryId: z.string(), field: z.literal("employeeId"), value: z.string().nullable() }),
  z.object({ entryId: z.string(), field: z.literal("workDate"), value: isoDateSchema }),
  z.object({
    entryId: z.string(),
    field: z.literal("timeIn"),
    value: z.number().int().min(0).max(1439).nullable(),
  }),
  z.object({
    entryId: z.string(),
    field: z.literal("timeOut"),
    value: z.number().int().min(0).max(1439).nullable(),
  }),
  z.object({
    entryId: z.string(),
    field: z.literal("breakMinutes"),
    value: z.number().int().min(0).max(480),
  }),
  z.object({ entryId: z.string(), field: z.literal("nightShift"), value: z.boolean() }),
  z.object({ entryId: z.string(), field: z.literal("absenceCode"), value: z.string().max(8).nullable() }),
]);
export type EntryPatch = z.infer<typeof entryPatchSchema>;

const minuteOfDay = z.number().int().min(0).max(1439).nullable();

/** Jours d'un employé saisis à la main sur une fiche. */
export const newLineSchema = z.object({
  employeeId: z.string().min(1, "Choisissez un employé."),
  days: z
    .array(
      z.object({
        workDate: isoDateSchema,
        timeIn: minuteOfDay,
        timeOut: minuteOfDay,
        breakMinutes: z.number().int().min(0).max(480),
        nightShift: z.boolean(),
        absenceCode: z.string().max(8).nullable(),
      }),
    )
    .min(1, "Remplissez au moins un jour.")
    .max(31)
    .refine((d) => new Set(d.map((x) => x.workDate)).size === d.length, "Un même jour est saisi deux fois."),
});
export type NewLine = z.infer<typeof newLineSchema>;

export const employeeCsvRowSchema = z.object({
  matricule: z.string().trim().min(1, "matricule obligatoire").max(32, "matricule trop long"),
  full_name: z.string().trim().min(2, "nom obligatoire").max(120, "nom trop long"),
  cin: z.string().trim().max(16, "CIN trop longue").optional(),
  cnss: z.string().trim().max(16, "CNSS trop longue").optional(),
  site: z.string().trim().min(1, "site obligatoire"),
  contract_type: z.string().trim().optional(),
  monthly_salary: z.coerce
    .number({ invalid_type_error: "salaire invalide" })
    .nonnegative("salaire invalide")
    .optional(),
});

const optionalId = z
  .string()
  .trim()
  .max(16, "16 caractères au plus pour la CIN et la CNSS.")
  .transform((v) => v || null);

/** Fiche employé saisie à l'écran. */
export const employeeInputSchema = z.object({
  matricule: z.string().trim().min(1, "Matricule obligatoire.").max(32, "Matricule trop long."),
  fullName: z.string().trim().min(2, "Nom obligatoire.").max(120, "Nom trop long."),
  cin: optionalId,
  cnss: optionalId,
  siteId: z.string().min(1, "Choisissez un site."),
  contractType: z
    .string()
    .trim()
    .max(60, "Type de contrat trop long.")
    .transform((v) => v || null),
  monthlySalary: z.number().nonnegative("Salaire invalide.").max(9_999_999, "Salaire invalide.").nullable(),
  active: z.boolean(),
});
export type EmployeeInput = z.input<typeof employeeInputSchema>;

export const DEFAULT_ABSENCE_CODES = [
  { code: "P", label: "Présent", labelAr: "حاضر", paid: true },
  { code: "A", label: "Absence injustifiée", labelAr: "غياب غير مبرر", paid: false },
  { code: "AJ", label: "Absence justifiée non payée", labelAr: "غياب مبرر", paid: false },
  { code: "CP", label: "Congé payé", labelAr: "عطلة مؤدى عنها", paid: true },
  { code: "M", label: "Maladie", labelAr: "مرض", paid: false },
  { code: "AT", label: "Accident du travail", labelAr: "حادثة شغل", paid: false },
  { code: "F", label: "Jour férié", labelAr: "يوم عطلة", paid: true },
  { code: "CE", label: "Congé exceptionnel", labelAr: "رخصة استثنائية", paid: true },
] as const;
