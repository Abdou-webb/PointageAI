import ExcelJS from "exceljs";

export interface PayrollRow {
  matricule: string;
  fullName: string;
  cin: string | null;
  cnss: string | null;
  site: string;
  daysWorked: number;
  normalHours: number;
  overtime25: number;
  overtime50: number;
  overtime100: number;
  /** code absence -> nombre de jours */
  absences: Record<string, number>;
}

export interface ExportMeta {
  company: string;
  period: string;
  start: string;
  end: string;
}

// Colonnes provisoires : à caler sur le fichier réel de la RH du siège dès qu'on l'a.
function columns(codes: string[]) {
  return [
    { key: "matricule", header: "Matricule" },
    { key: "fullName", header: "Nom et prénom" },
    { key: "cin", header: "CIN" },
    { key: "cnss", header: "N° CNSS" },
    { key: "site", header: "Site" },
    { key: "daysWorked", header: "Jours travaillés" },
    { key: "normalHours", header: "Heures normales" },
    { key: "overtime25", header: "HS 25%" },
    { key: "overtime50", header: "HS 50%" },
    { key: "overtime100", header: "HS 100%" },
    ...codes.map((c) => ({ key: `abs_${c}`, header: `Abs. ${c} (j)` })),
  ];
}

function flatten(r: PayrollRow, codes: string[]): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = { ...r, absences: null };
  for (const c of codes) out[`abs_${c}`] = r.absences[c] ?? 0;
  return out;
}

const frNumber = (v: unknown) => (typeof v === "number" ? String(v).replace(".", ",") : String(v ?? ""));
const csvCell = (s: string) => (/[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** CSV pour Excel FR : séparateur ;, virgule décimale, BOM UTF-8. */
export function buildPayrollCsv(rows: PayrollRow[], absenceCodes: string[]): string {
  const cols = columns(absenceCodes);
  const lines = [cols.map((c) => csvCell(c.header)).join(";")];
  for (const r of rows) {
    const flat = flatten(r, absenceCodes);
    lines.push(cols.map((c) => csvCell(frNumber(flat[c.key]))).join(";"));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export async function buildPayrollXlsx(
  rows: PayrollRow[],
  absenceCodes: string[],
  meta: ExportMeta,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Paie", { views: [{ state: "frozen", ySplit: 3 }] });
  const cols = columns(absenceCodes);

  ws.addRow([`${meta.company} — pointage ${meta.period} (${meta.start} au ${meta.end})`]).font = {
    bold: true,
    size: 12,
  };
  ws.addRow([]);
  const head = ws.addRow(cols.map((c) => c.header));
  head.font = { bold: true };
  head.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9E1F2" } };
    c.border = { bottom: { style: "thin" } };
  });

  for (const r of rows) {
    const flat = flatten(r, absenceCodes);
    ws.addRow(cols.map((c) => flat[c.key] ?? ""));
  }

  const first = 4;
  const last = 3 + rows.length;
  if (rows.length) {
    const total = ws.addRow(cols.map((_, i) => (i === 0 ? "Total" : "")));
    total.font = { bold: true };
    cols.forEach((c, i) => {
      if (i < 5) return;
      const L = ws.getColumn(i + 1).letter;
      total.getCell(i + 1).value = { formula: `SUM(${L}${first}:${L}${last})` };
    });
  }

  cols.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = Math.max(10, c.header.length + 2);
    if (i >= 6 && i <= 9) col.numFmt = "0.00";
  });
  ws.getColumn(2).width = 28;

  return Buffer.from(await wb.xlsx.writeBuffer());
}
