import { parseTime, type OcrCell, type OcrResponse, type ScanLayout } from "@pointage/shared";

export interface CellRef {
  text: string;
  raw: string;
  confidence: number;
  bbox: [number, number, number, number];
  valid: boolean;
}

interface DayCells {
  time_in?: CellRef;
  time_out?: CellRef;
  absence?: CellRef;
  break?: CellRef;
}

export interface AssembledRow {
  page: number;
  row: number;
  matricule?: CellRef;
  name?: CellRef;
  /** colonnes sans jour (absence, pause de la semaine...) */
  absence?: CellRef;
  break?: CellRef;
  signed: boolean;
  days: Map<number, DayCells>;
}

const ref = (c: OcrCell): CellRef => ({
  text: c.text,
  raw: c.raw_text,
  confidence: c.confidence,
  bbox: c.bbox,
  valid: c.valid,
});

/** Regroupe les cases renvoyées par le service OCR par ligne d'employé. */
export function assembleRows(res: OcrResponse, layout: ScanLayout): AssembledRow[] {
  const colByKey = new Map(layout.columns.map((c) => [c.key, c]));
  const rows = new Map<string, AssembledRow>();

  for (const page of res.pages) {
    for (const cell of page.cells) {
      const col = colByKey.get(cell.col);
      if (!col) continue;
      const k = `${page.page}:${cell.row}`;
      let row = rows.get(k);
      if (!row) {
        row = { page: page.page, row: cell.row, signed: false, days: new Map() };
        rows.set(k, row);
      }
      const hasContent = cell.text !== "" || cell.raw_text !== "";
      switch (col.field) {
        case "matricule":
          if (hasContent) row.matricule = ref(cell);
          break;
        case "full_name":
          if (hasContent) row.name = ref(cell);
          break;
        case "signature":
          row.signed = cell.text === "1";
          break;
        case "time_in":
        case "time_out":
        case "absence":
        case "break": {
          if (!hasContent) break;
          if (col.day == null) {
            if (col.field === "absence" || col.field === "break") row[col.field] = ref(cell);
            break;
          }
          const day = row.days.get(col.day) ?? {};
          day[col.field] = ref(cell);
          row.days.set(col.day, day);
          break;
        }
        default:
          break;
      }
    }
  }
  return [...rows.values()].sort((a, b) => a.page - b.page || a.row - b.row);
}

export interface EntryDraft {
  page: number;
  row: number;
  rawMatricule: string | null;
  rawName: string | null;
  workDate: string;
  timeIn: number | null;
  timeOut: number | null;
  nightShift: boolean;
  breakMinutes: number;
  absenceCode: string | null;
  fieldConfidence: Record<string, number>;
  bbox: Record<string, unknown>;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const MAX_SHIFT = 16 * 60;

/** Une ligne x un jour renseigné -> un brouillon de pointage. */
export function toDrafts(rows: AssembledRow[], layout: ScanLayout, sheetDate: string): EntryDraft[] {
  const drafts: EntryDraft[] = [];

  for (const row of rows) {
    for (const [day, cells] of [...row.days.entries()].sort((a, b) => a[0] - b[0])) {
      const timeIn = cells.time_in?.valid ? parseTime(cells.time_in.text) : null;
      const timeOut = cells.time_out?.valid ? parseTime(cells.time_out.text) : null;
      const absence = cells.absence ?? (timeIn == null && timeOut == null ? row.absence : undefined);
      const brk = cells.break ?? row.break;

      const conf: Record<string, number> = {};
      const bbox: Record<string, unknown> = { page: row.page };
      const note = (name: string, c?: CellRef) => {
        if (!c) return;
        conf[name] = c.confidence;
        bbox[name] = c.bbox;
      };
      note("matricule", row.matricule);
      note("full_name", row.name);
      note("time_in", cells.time_in);
      note("time_out", cells.time_out);
      note("absence", absence);
      note("break", brk);
      conf.signature = row.signed ? 1 : 0;

      // une seule des deux heures lue : l'autre est à saisir
      if (cells.time_in && !cells.time_out) conf.time_out = 0;
      if (cells.time_out && !cells.time_in) conf.time_in = 0;

      let nightShift = false;
      if (timeIn != null && timeOut != null) {
        let span = timeOut - timeIn;
        if (span < 0 && layout.nightShift) span += 1440;
        if (span <= 0 || span > MAX_SHIFT) {
          // incohérent : on garde la lecture, mais elle part forcément en revue
          conf.time_in = Math.min(conf.time_in ?? 1, 0.5) * 0.8;
          conf.time_out = Math.min(conf.time_out ?? 1, 0.5) * 0.8;
        }
        nightShift = layout.nightShift && timeOut < timeIn;
      }

      drafts.push({
        page: row.page,
        row: row.row,
        rawMatricule: row.matricule?.text || row.matricule?.raw || null,
        rawName: row.name?.text || row.name?.raw || null,
        workDate: addDays(sheetDate, day),
        timeIn,
        timeOut,
        nightShift,
        // le service OCR renvoie déjà la pause en minutes
        breakMinutes: brk?.valid ? Math.max(0, Math.round(Number(brk.text)) || 0) : 0,
        absenceCode: absence?.valid ? absence.text : null,
        fieldConfidence: conf,
        bbox,
      });
    }
  }
  return drafts;
}

/** Confiance globale = maillon le plus faible (la signature n'entre pas dans le calcul). */
export function entryConfidence(fieldConfidence: Record<string, number>) {
  const vals = Object.entries(fieldConfidence)
    .filter(([k]) => k !== "signature")
    .map(([, v]) => v);
  return vals.length ? Math.min(...vals) : 0;
}
