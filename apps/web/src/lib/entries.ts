import "server-only";
import type { Prisma } from "@pointage/db";

export const entryInclude = {
  employee: { select: { id: true, matricule: true, fullName: true } },
} satisfies Prisma.TimesheetEntryInclude;

type EntryWithEmployee = Prisma.TimesheetEntryGetPayload<{ include: typeof entryInclude }>;

export interface EntryRow {
  id: string;
  employeeId: string | null;
  employeeLabel: string | null;
  rawMatricule: string | null;
  rawName: string | null;
  workDate: string;
  timeIn: number | null;
  timeOut: number | null;
  nightShift: boolean;
  breakMinutes: number;
  declaredMinutes: number | null;
  absenceCode: string | null;
  normalHours: number;
  overtime25: number;
  overtime50: number;
  overtime100: number;
  confidence: number;
  fieldConfidence: Record<string, number>;
  bbox: Record<string, unknown>;
  rowIndex: number | null;
  status: "TO_REVIEW" | "VALIDATED" | "REJECTED";
}

/** Sérialisable vers un Client Component (pas de Decimal ni de Date). */
export function toRow(e: EntryWithEmployee): EntryRow {
  return {
    id: e.id,
    employeeId: e.employeeId,
    employeeLabel: e.employee ? `${e.employee.matricule} · ${e.employee.fullName}` : null,
    rawMatricule: e.rawMatricule,
    rawName: e.rawName,
    workDate: e.workDate.toISOString().slice(0, 10),
    timeIn: e.timeIn,
    timeOut: e.timeOut,
    nightShift: e.nightShift,
    breakMinutes: e.breakMinutes,
    declaredMinutes: e.declaredMinutes,
    absenceCode: e.absenceCode,
    normalHours: e.normalHours.toNumber(),
    overtime25: e.overtime25.toNumber(),
    overtime50: e.overtime50.toNumber(),
    overtime100: e.overtime100.toNumber(),
    confidence: e.confidence,
    fieldConfidence: (e.fieldConfidence ?? {}) as Record<string, number>,
    bbox: (e.bbox ?? {}) as Record<string, unknown>,
    rowIndex: e.rowIndex,
    status: e.status,
  };
}

export const entryOrder: Prisma.TimesheetEntryOrderByWithRelationInput[] = [
  { rowIndex: "asc" },
  { workDate: "asc" },
  { createdAt: "asc" },
];

/** Pourquoi une ligne ne peut pas être validée en l'état (null = OK). */
export function validationProblem(e: {
  employeeId: string | null;
  timeIn: number | null;
  timeOut: number | null;
  nightShift: boolean;
  absenceCode: string | null;
  declaredMinutes: number | null;
  manualHours?: boolean;
}): string | null {
  if (!e.employeeId) return "employé non rapproché";
  if ((e.timeIn == null) !== (e.timeOut == null)) return "entrée ou sortie manquante";
  if (e.timeIn != null && e.timeOut != null) {
    if (e.timeOut === e.timeIn) return "entrée = sortie";
    if (e.timeOut < e.timeIn && !e.nightShift)
      return "sortie avant l'entrée : cocher « nuit » si c'est un poste de nuit";
  }
  if (e.timeIn == null && !e.absenceCode && !e.declaredMinutes && !e.manualHours) return "ligne vide";
  return null;
}
