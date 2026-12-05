import ExcelJS from "exceljs";

export interface TemplateEmployee {
  matricule: string;
  fullName: string;
}

const HEADERS = [
  "Matricule",
  "Nom et prénom",
  "Date",
  "Heure entrée",
  "Heure sortie",
  "Pause (min)",
  "Code absence",
];
const ROWS = 400;

/**
 * Modèle Excel officiel : mêmes libellés que ceux reconnus par detect.ts,
 * listes déroulantes pour le matricule et les codes, contrôles sur les heures.
 */
export async function buildOfficialTemplate(
  employees: TemplateEmployee[],
  codes: { code: string; label: string }[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pointage";

  const ws = wb.addWorksheet("Pointage", { views: [{ state: "frozen", ySplit: 1 }] });
  const ref = wb.addWorksheet("Listes", { state: "veryHidden" });

  ref.getColumn(1).values = ["Matricule", ...employees.map((e) => e.matricule)];
  ref.getColumn(2).values = ["Nom", ...employees.map((e) => e.fullName)];
  ref.getColumn(3).values = ["Code", ...codes.map((c) => c.code)];
  ref.getColumn(4).values = ["Libellé", ...codes.map((c) => c.label)];

  ws.columns = HEADERS.map((h, i) => ({ header: h, width: [12, 28, 12, 13, 13, 11, 14][i] }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E79" } };

  const nEmp = Math.max(employees.length, 1) + 1;
  const nCodes = Math.max(codes.length, 1) + 1;

  for (let r = 2; r <= ROWS + 1; r++) {
    ws.getCell(`A${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`Listes!$A$2:$A$${nEmp}`],
      showErrorMessage: true,
      errorTitle: "Matricule inconnu",
      error: "Choisir un matricule de la liste.",
    };
    // nom rempli automatiquement depuis le matricule
    ws.getCell(`B${r}`).value = {
      formula: `IF(A${r}="","",IFERROR(INDEX(Listes!$B:$B,MATCH(A${r},Listes!$A:$A,0)),"?"))`,
    };
    ws.getCell(`C${r}`).numFmt = "dd/mm/yyyy";
    ws.getCell(`C${r}`).dataValidation = {
      type: "date",
      operator: "greaterThan",
      allowBlank: true,
      formulae: [new Date(Date.UTC(2020, 0, 1))],
      showErrorMessage: true,
      error: "Date au format jj/mm/aaaa.",
    };
    for (const col of ["D", "E"]) {
      ws.getCell(`${col}${r}`).numFmt = "hh:mm";
      ws.getCell(`${col}${r}`).dataValidation = {
        type: "decimal",
        operator: "between",
        allowBlank: true,
        formulae: [0, 0.99999],
        showErrorMessage: true,
        error: "Heure au format hh:mm (ex. 08:30).",
      };
    }
    ws.getCell(`F${r}`).dataValidation = {
      type: "whole",
      operator: "between",
      allowBlank: true,
      formulae: [0, 240],
      showErrorMessage: true,
      error: "Pause en minutes, entre 0 et 240.",
    };
    ws.getCell(`G${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`Listes!$C$2:$C$${nCodes}`],
    };
  }

  const help = wb.addWorksheet("Aide");
  help.getColumn(1).width = 14;
  help.getColumn(2).width = 60;
  help.addRow(["Code", "Signification"]).font = { bold: true };
  for (const c of codes) help.addRow([c.code, c.label]);
  help.addRow([]);
  help.addRow(["", "Une ligne par employé et par jour. Laisser les heures vides en cas d'absence."]);
  help.addRow(["", "Poste de nuit : sortie inférieure à l'entrée (ex. 22:00 -> 06:00)."]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
