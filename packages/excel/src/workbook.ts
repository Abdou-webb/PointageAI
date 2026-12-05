import * as XLSX from "xlsx";

export interface SheetData {
  name: string;
  rows: unknown[][];
  /** décalage de la plage utilisée (pour retrouver le n° de ligne Excel) */
  rowOffset: number;
  colOffset: number;
}

export function readWorkbook(buf: Buffer | Uint8Array, filename: string): SheetData[] {
  if (/\.csv$/i.test(filename))
    return [{ name: "CSV", rows: parseCsv(decodeText(buf)), rowOffset: 0, colOffset: 0 }];

  const wb = XLSX.read(buf, { type: "buffer", cellDates: true, cellNF: false, cellText: false });
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name]!;
    fillMerges(ws);
    const range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : { s: { r: 0, c: 0 } };
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: true,
      defval: null,
      blankrows: true,
    });
    return { name, rows: trimRows(rows), rowOffset: range.s.r, colOffset: range.s.c };
  }).filter((s) => s.rows.length > 0);
}

// recopie la valeur de la cellule haut-gauche dans toute la zone fusionnée
function fillMerges(ws: XLSX.WorkSheet) {
  for (const m of ws["!merges"] ?? []) {
    const src = ws[XLSX.utils.encode_cell(m.s)];
    if (!src) continue;
    for (let r = m.s.r; r <= m.e.r; r++) {
      for (let c = m.s.c; c <= m.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        if (!ws[addr]) ws[addr] = { ...src };
      }
    }
  }
}

function trimRows<T>(rows: T[][]): T[][] {
  let end = rows.length;
  while (end > 0 && rows[end - 1]!.every((c) => c == null || c === "")) end--;
  return rows.slice(0, end);
}

function decodeText(buf: Buffer | Uint8Array) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  // export Excel FR en Windows-1252 : on retente si des caractères de remplacement apparaissent
  if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(bytes);
  return text.replace(/^\uFEFF/, "");
}

/** CSV minimal RFC 4180, séparateur deviné (; prioritaire, courant en France/Maroc). */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].reduce((a, b) => (count(firstLine, b) > count(firstLine, a) ? b : a), ";");

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return trimRows(rows.map((r) => r.map((c) => c.trim())));
}

const count = (s: string, ch: string) => s.split(ch).length - 1;
