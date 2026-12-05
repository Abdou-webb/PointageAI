import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { DEFAULT_ABSENCE_CODES, type ExcelMapping } from "@pointage/shared";
import {
  applyMapping,
  buildOfficialTemplate,
  buildPayrollCsv,
  columnLetter,
  detectLayout,
  headerFingerprint,
  inspectSheets,
  isMappingComplete,
  parseCsv,
  parseDateCell,
  readWorkbook,
  suggestMapping,
  type ImportContext,
} from "./index";

const ctx: ImportContext = {
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  employees: new Map([
    ["E001", "emp1"],
    ["E002", "emp2"],
  ]),
  absenceCodes: new Set(DEFAULT_ABSENCE_CODES.map((c) => c.code)),
};

function xlsxFrom(aoa: unknown[][], merges?: XLSX.Range[], sheets = 1): Buffer {
  const wb = XLSX.utils.book_new();
  for (let i = 0; i < sheets; i++) {
    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    if (merges) ws["!merges"] = merges;
    XLSX.utils.book_append_sheet(wb, ws, `Feuil${i + 1}`);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function run(buf: Buffer | string, filename = "f.xlsx") {
  const sheets = readWorkbook(typeof buf === "string" ? Buffer.from(buf, "utf8") : buf, filename);
  const insp = inspectSheets(sheets)[0]!;
  const mapping = suggestMapping(insp);
  return { insp, mapping, preview: applyMapping(sheets, mapping, ctx) };
}

describe("conversions", () => {
  it("dates", () => {
    expect(parseDateCell("05/11/2026")).toBe("2026-11-05");
    expect(parseDateCell("5-11-26")).toBe("2026-11-05");
    expect(parseDateCell("2026-11-05")).toBe("2026-11-05");
    expect(parseDateCell(46331)).toBe("2026-11-05");
    expect(parseDateCell("31/02/2026")).toBeNull();
  });

  it("lettres de colonne", () => {
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(25)).toBe("Z");
    expect(columnLetter(26)).toBe("AA");
  });

  it("CSV avec point-virgule et guillemets", () => {
    expect(parseCsv('a;b;"c;d"\r\n1;"x ""y""";3\n')).toEqual([
      ["a", "b", "c;d"],
      ["1", 'x "y"', "3"],
    ]);
  });
});

describe("détection", () => {
  it("format journalier", () => {
    const d = detectLayout(["Matricule", "Nom", "Date", "Entrée", "Sortie"]);
    expect(d.layout).toBe("daily");
    expect(Object.values(d.columns)).toEqual(["matricule", "full_name", "date", "time_in", "time_out"]);
  });

  it("grille mensuelle", () => {
    const d = detectLayout(["Mat.", "Nom & prénom", ...Array.from({ length: 30 }, (_, i) => i + 1)]);
    expect(d.layout).toBe("monthly_grid");
    expect(Object.keys(d.dayColumns)).toHaveLength(30);
  });

  it("totaux", () => {
    expect(detectLayout(["Matricule", "Heures normales", "HS"]).layout).toBe("totals");
  });

  it("empreinte identique d'un mois à l'autre", () => {
    const nov = ["Matricule", "Nom", ...Array.from({ length: 30 }, (_, i) => i + 1)];
    const dec = ["MATRICULE ", "nom", ...Array.from({ length: 31 }, (_, i) => i + 1)];
    expect(headerFingerprint(nov)).not.toBe(headerFingerprint(dec)); // 30 vs 31 colonnes
    expect(headerFingerprint(nov)).toBe(headerFingerprint(["matricule", "Nom", ...Array(30).fill(5)]));
  });
});

describe("import", () => {
  it("ligne par jour, en-tête sous un titre", () => {
    const buf = xlsxFrom([
      ["Pointage service comptabilité — novembre 2026"],
      [],
      ["Matricule", "Nom", "Date", "Heure entrée", "Heure sortie", "Pause"],
      ["E001", "Alaoui Karim", "03/11/2026", "08:30", "17:30", 60],
      ["E002", "Bennani Salma", new Date(2026, 10, 3), 0.375, 0.708333, "1h"],
      ["E003", "Inconnu", "03/11/2026", "8h", "17h", ""],
      ["E001", "Alaoui Karim", "03/12/2026", "8h", "17h", ""],
      ["E001", "Alaoui Karim", "04/11/2026", "8h", "", ""],
      ["", "Total", "", "", "", ""],
    ]);
    const { insp, preview } = run(buf);
    expect(insp.headerRow).toBe(2);
    expect(preview.valid).toHaveLength(2);
    expect(preview.valid[0]).toMatchObject({
      employeeId: "emp1",
      date: "2026-11-03",
      timeIn: 510,
      timeOut: 1050,
      breakMinutes: 60,
    });
    expect(preview.valid[1]).toMatchObject({
      employeeId: "emp2",
      timeIn: 540,
      timeOut: 1020,
      breakMinutes: 60,
    });
    expect(preview.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 6, column: "A", message: "employé inconnu" }),
        expect.objectContaining({ row: 7, column: "C", message: "date hors de la période ouverte" }),
        expect.objectContaining({ row: 8, column: "E", message: "heure manquante" }),
      ]),
    );
  });

  it("grille mensuelle dépivotée, codes dans les cases", () => {
    const days = Array.from({ length: 30 }, (_, i) => i + 1);
    const row1 = [
      "E001",
      "Alaoui",
      ...days.map((d) => (d === 1 ? "CP" : d === 2 ? 8 : d === 3 ? "8,5" : d === 4 ? "8h-17h" : null)),
    ];
    const row2 = ["E002", "Bennani", ...days.map((d) => (d === 10 ? "M" : d === 11 ? "??" : null))];
    const { mapping, preview } = run(xlsxFrom([["Matricule", "Nom", ...days], row1, row2]));
    expect(mapping.layout).toBe("monthly_grid");
    expect(isMappingComplete(mapping)).toBe(true);
    const e1 = preview.valid.filter((r) => r.employeeId === "emp1");
    expect(e1.map((r) => [r.date, r.absenceCode, r.declaredMinutes, r.timeIn])).toEqual([
      ["2026-11-01", "CP", null, null],
      ["2026-11-02", null, 480, null],
      ["2026-11-03", null, 510, null],
      ["2026-11-04", null, null, 480],
    ]);
    expect(preview.valid.find((r) => r.employeeId === "emp2")?.absenceCode).toBe("M");
    expect(preview.errors).toEqual([expect.objectContaining({ row: 3, column: "M" })]);
  });

  it("totaux seulement", () => {
    const { preview } = run(
      xlsxFrom([
        ["Matricule", "Heures normales", "HS"],
        ["E001", 191, "12,5"],
      ]),
    );
    expect(preview.valid[0]).toMatchObject({
      manualHours: true,
      normalMinutes: 191 * 60,
      overtimeMinutes: 750,
      date: "2026-11-01",
    });
  });

  it("cellules fusionnées dans l'en-tête", () => {
    const buf = xlsxFrom(
      [
        ["Matricule", "Nom", "Date", "Horaires", null],
        [null, null, null, "Entrée", "Sortie"],
        ["E001", "A", "02/11/2026", "08:00", "12:00"],
      ],
      [
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
        { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
      ],
    );
    const { insp, preview } = run(buf);
    expect(insp.headerRow).toBe(1);
    expect(preview.valid).toHaveLength(1);
    expect(preview.valid[0]?.timeOut).toBe(720);
  });

  it("CSV export Excel français", () => {
    const csv = "\uFEFFMatricule;Nom;Date;Entrée;Sortie\r\nE001;Alaoui;02/11/2026;22:00;06:00\r\n";
    const { preview } = run(csv, "siege.csv");
    expect(preview.valid[0]).toMatchObject({ nightShift: true, timeIn: 1320, timeOut: 360 });
  });

  it("plusieurs onglets au même format", () => {
    const sheets = readWorkbook(
      xlsxFrom(
        [
          ["Matricule", "Date", "Entrée", "Sortie"],
          ["E001", "02/11/2026", "8:00", "16:00"],
        ],
        undefined,
        2,
      ),
      "f.xlsx",
    );
    expect(sheets).toHaveLength(2);
  });

  it("journée en deux temps fusionnée, interruption comptée en pause", () => {
    const { preview } = run(
      xlsxFrom([
        ["Matricule", "Date", "Entrée", "Sortie"],
        ["E001", "02/11/2026", "14:00", "18:00"],
        ["E001", "02/11/2026", "08:00", "12:00"],
        ["E002", "02/11/2026", "08:00", "12:00"],
        ["E002", "02/11/2026", "", ""],
      ]),
    );
    const e1 = preview.valid.find((r) => r.employeeId === "emp1");
    expect(e1).toMatchObject({ timeIn: 480, timeOut: 1080, breakMinutes: 120 });
    expect(preview.valid.filter((r) => r.employeeId === "emp2")).toHaveLength(1);
  });

  it("doublons dans le fichier", () => {
    const { preview } = run(
      xlsxFrom([
        ["Matricule", "Date", "Entrée", "Sortie"],
        ["E001", "02/11/2026", "8:00", "16:00"],
        ["E001", "02/11/2026", "8:00", "16:00"],
      ]),
    );
    expect(preview.valid).toHaveLength(1);
    expect(preview.errors[0]?.message).toMatch(/double/);
  });
});

describe("modèle officiel et export", () => {
  it("le modèle officiel est reconnu sans mapping manuel", async () => {
    const buf = await buildOfficialTemplate(
      [{ matricule: "E001", fullName: "Alaoui Karim" }],
      [...DEFAULT_ABSENCE_CODES],
    );
    const sheets = readWorkbook(buf, "modele.xlsx");
    const insp = inspectSheets(sheets).find((s) => s.name === "Pointage")!;
    const m: ExcelMapping = suggestMapping(insp);
    expect(m.layout).toBe("daily");
    expect(isMappingComplete(m)).toBe(true);
    expect(Object.values(m.columns)).toEqual([
      "matricule",
      "full_name",
      "date",
      "time_in",
      "time_out",
      "break",
      "absence",
    ]);
  });

  it("CSV paie au format FR", () => {
    const csv = buildPayrollCsv(
      [
        {
          matricule: "E001",
          fullName: "Alaoui; Karim",
          cin: "AB123",
          cnss: null,
          site: "Siège",
          daysWorked: 21,
          normalHours: 176.5,
          overtime25: 4,
          overtime50: 0,
          overtime100: 0,
          absences: { CP: 1 },
        },
      ],
      ["CP", "M"],
    );
    const [head, line] = csv.replace("\uFEFF", "").split("\r\n");
    expect(head?.split(";")).toHaveLength(12);
    expect(line).toBe('E001;"Alaoui; Karim";AB123;;Siège;21;176,5;4;0;0;1;0');
  });
});
