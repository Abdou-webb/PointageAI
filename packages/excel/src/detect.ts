import { createHash } from "node:crypto";
import type { ExcelField, ExcelLayout } from "@pointage/shared";

export function normHeader(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[°º#_.:()/\\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// libellés vus dans les fichiers du siège ; ordre = priorité
const KEYWORDS: [Exclude<ExcelField, "ignore">, string[]][] = [
  [
    "matricule",
    ["matricule", "mat", "matr", "n matricule", "code employe", "code salarie", "id employe", "id"],
  ],
  [
    "full_name",
    [
      "nom et prenom",
      "nom prenom",
      "prenom nom",
      "nom complet",
      "nom",
      "salarie",
      "employe",
      "collaborateur",
    ],
  ],
  ["date", ["date", "jour", "journee", "date pointage"]],
  ["time_in", ["heure entree", "h entree", "entree", "arrivee", "debut", "heure debut", "in"]],
  ["time_out", ["heure sortie", "h sortie", "sortie", "depart", "fin", "heure fin", "out"]],
  ["break", ["pause", "pause dejeuner", "repas", "coupure"]],
  ["overtime_hours", ["heures supplementaires", "heures sup", "h sup", "hs", "heure sup"]],
  [
    "normal_hours",
    ["heures normales", "h normales", "hn", "heures travaillees", "total heures", "nb heures", "heures"],
  ],
  ["absence", ["code absence", "absence", "motif", "code", "observation", "statut"]],
];

export function guessField(header: unknown): ExcelField {
  const h = normHeader(header);
  if (!h) return "ignore";
  for (const [field, words] of KEYWORDS) if (words.includes(h)) return field;
  // correspondance partielle : on exige un mot entier d'au moins 3 lettres
  for (const [field, words] of KEYWORDS) {
    if (words.some((w) => w.length >= 3 && new RegExp(`(^| )${w}( |$)`).test(h))) return field;
  }
  return "ignore";
}

function dayNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 31) return v;
  if (v instanceof Date) return v.getDate();
  const m = /^(?:j|jour )?0?([1-9]|[12]\d|3[01])$/.exec(normHeader(v));
  return m ? Number(m[1]) : null;
}

/** Ligne d'en-tête = celle qui reconnaît le plus de champs dans les 25 premières lignes. */
export function detectHeaderRow(rows: unknown[][]): number {
  let best = -1;
  let bestScore = 1;
  rows.slice(0, 25).forEach((row, i) => {
    const fields = new Set(row.map(guessField).filter((f) => f !== "ignore"));
    // jours distincts : une ligne de données "8, 8, 8..." ne doit pas passer pour un en-tête
    const days = new Set(row.map(dayNumber).filter((d) => d != null)).size;
    const score = fields.size + (days >= 28 ? 2 : 0);
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

export interface Detection {
  layout: ExcelLayout;
  columns: Record<string, ExcelField>;
  dayColumns: Record<string, number>;
}

export function detectLayout(headers: unknown[]): Detection {
  const columns: Record<string, ExcelField> = {};
  const dayColumns: Record<string, number> = {};
  const seen = new Set<ExcelField>();

  headers.forEach((h, i) => {
    const day = dayNumber(h);
    if (day != null) {
      dayColumns[String(i)] = day;
      return;
    }
    let f = guessField(h);
    // une colonne par champ : la première gagne
    if (f !== "ignore" && seen.has(f)) f = "ignore";
    seen.add(f);
    columns[String(i)] = f;
  });

  let layout: ExcelLayout = "daily";
  if (Object.keys(dayColumns).length >= 28) layout = "monthly_grid";
  else if (
    !seen.has("date") &&
    !seen.has("time_in") &&
    (seen.has("normal_hours") || seen.has("overtime_hours"))
  ) {
    layout = "totals";
  }
  if (layout !== "monthly_grid") {
    // "1", "2"... isolés dans un format journalier ne sont pas des jours
    for (const k of Object.keys(dayColumns)) columns[k] = "ignore";
    return { layout, columns, dayColumns: {} };
  }
  return { layout, columns, dayColumns };
}

/** Empreinte stable d'un format : en-têtes normalisés, numéros de jour neutralisés. */
export function headerFingerprint(headers: unknown[]): string {
  const norm = headers.map((h) => (dayNumber(h) != null ? "#" : normHeader(h))).join("|");
  return createHash("sha1").update(norm).digest("hex");
}

export function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
