import { z } from "zod";

export const bboxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);

export const ocrCellSchema = z.object({
  row: z.number().int(),
  col: z.string(),
  /** valeur normalisée (08:30, matricule nettoyé...) ou "" */
  text: z.string(),
  raw_text: z.string(),
  /** confiance moteur x règles, entre 0 et 1 */
  confidence: z.number().min(0).max(1),
  bbox: bboxSchema,
  valid: z.boolean(),
});

export const ocrPageSchema = z.object({
  page: z.number().int().min(1),
  width: z.number(),
  height: z.number(),
  grid_detected: z.boolean(),
  skew: z.number().optional(),
  cells: z.array(ocrCellSchema),
  /** contenu du QR code de la fiche, s'il y en a un */
  qr: z.string().nullable().optional(),
  /** aperçu JPEG de la page redressée (repère des bbox), si demandé */
  image_jpeg_b64: z.string().optional(),
});

export const ocrResponseSchema = z.object({
  pages: z.array(ocrPageSchema),
  engine: z.string(),
  engine_version: z.string(),
  timings_ms: z.record(z.number()).optional(),
});

export type OcrCell = z.infer<typeof ocrCellSchema>;
export type OcrPage = z.infer<typeof ocrPageSchema>;
export type OcrResponse = z.infer<typeof ocrResponseSchema>;
