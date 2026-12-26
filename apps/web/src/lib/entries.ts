import "server-only";
import { closedOn, closedPeriodsFor, legalAlerts, prisma, type LegalAlert, type Prisma } from "@pointage/db";

const entryInclude = {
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
  /** libellé de la période close qui contient ce jour, null si le jour est ouvert */
  closedPeriod: string | null;
}

export interface EntryProblem {
  id: string;
  message: string;
  /** autre document en cause, pour l'ouvrir et comparer */
  documentId?: string;
}

export interface DocumentState {
  rows: EntryRow[];
  alerts: LegalAlert[];
}

/** Sérialisable vers un Client Component (pas de Decimal ni de Date). */
function toRow(e: EntryWithEmployee, closedPeriod: string | null): EntryRow {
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
    closedPeriod,
  };
}

const entryOrder: Prisma.TimesheetEntryOrderByWithRelationInput[] = [
  { rowIndex: "asc" },
  { workDate: "asc" },
  { createdAt: "asc" },
  // départage fixe : sinon une ligne peut changer de place après une correction
  { id: "asc" },
];

/** Lignes d'un document et alertes légales des employés concernés, pour l'écran de validation. */
export async function documentState(documentId: string): Promise<DocumentState> {
  const entries = await prisma.timesheetEntry.findMany({
    where: { documentId },
    include: entryInclude,
    orderBy: entryOrder,
  });
  const live = entries.filter((e) => e.status !== "REJECTED" && e.employeeId);
  const days = live.map((e) => +e.workDate);
  const [closed, alerts] = await Promise.all([
    closedPeriodsFor(
      prisma,
      entries.map((e) => e.workDate),
    ),
    live.length
      ? legalAlerts(prisma, {
          from: new Date(Math.min(...days)),
          to: new Date(Math.max(...days)),
          employeeIds: [...new Set(live.map((e) => e.employeeId!))],
        })
      : [],
  ]);
  return { rows: entries.map((e) => toRow(e, closedOn(closed, e.workDate))), alerts };
}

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
