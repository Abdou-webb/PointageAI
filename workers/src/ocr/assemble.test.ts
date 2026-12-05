import { describe, expect, it } from "vitest";
import { weeklyStandardLayout, type OcrResponse, type ScanLayout } from "@pointage/shared";
import { assembleRows, entryConfidence, toDrafts } from "./assemble";

const layout = weeklyStandardLayout(5);
const cell = (row: number, col: string, text: string, confidence = 0.95, valid = true, raw = text) => ({
  row,
  col,
  text,
  raw_text: raw,
  confidence,
  bbox: [0, 0, 10, 10] as [number, number, number, number],
  valid,
});

const response = (cells: ReturnType<typeof cell>[]): OcrResponse => ({
  engine: "indra-ocr",
  engine_version: "1.2.0",
  pages: [{ page: 1, width: 2480, height: 3508, grid_detected: true, cells }],
});

describe("assemblage OCR -> pointages", () => {
  it("une ligne de fiche donne un pointage par jour renseigné", () => {
    const res = response([
      cell(0, "matricule", "C1001"),
      cell(0, "full_name", "EL AMRANI YOUSSEF"),
      cell(0, "time_in_mon", "08:00"),
      cell(0, "time_out_mon", "17:00", 0.7),
      cell(0, "time_in_wed", "07:30"),
      cell(0, "time_out_wed", "16:30"),
      cell(0, "signature", "1"),
    ]);
    const drafts = toDrafts(assembleRows(res, layout), layout, "2026-11-30");
    expect(drafts.map((d) => [d.workDate, d.timeIn, d.timeOut])).toEqual([
      ["2026-11-30", 480, 1020],
      ["2026-12-02", 450, 990],
    ]);
    expect(drafts[0]?.rawMatricule).toBe("C1001");
    expect(drafts[0]?.fieldConfidence).toMatchObject({ time_out: 0.7, signature: 1 });
    expect(entryConfidence(drafts[0]!.fieldConfidence)).toBe(0.7);
  });

  it("sortie manquante ou incohérente : confiance basse", () => {
    const res = response([
      cell(1, "matricule", "C1002"),
      cell(1, "time_in_mon", "08:00"),
      cell(1, "time_in_tue", "17:00"),
      cell(1, "time_out_tue", "08:00"),
    ]);
    const [mon, tue] = toDrafts(assembleRows(res, layout), layout, "2026-11-30");
    expect(mon?.fieldConfidence.time_out).toBe(0);
    expect(tue?.fieldConfidence.time_in).toBeLessThan(0.5);
    expect(tue?.nightShift).toBe(false);
  });

  it("valeur illisible : pas d'heure, mais la case reste signalée", () => {
    const res = response([
      cell(2, "matricule", "C1003"),
      cell(2, "time_in_fri", "", 0.3, false, "8?3"),
      cell(2, "time_out_fri", "16:00"),
    ]);
    const [fri] = toDrafts(assembleRows(res, layout), layout, "2026-11-30");
    expect(fri).toMatchObject({ workDate: "2026-12-04", timeIn: null, timeOut: 960 });
    expect(fri?.fieldConfidence.time_in).toBe(0.3);
  });

  it("poste de nuit déclaré dans le gabarit", () => {
    const night: ScanLayout = { ...layout, nightShift: true };
    const res = response([
      cell(0, "matricule", "U2001"),
      cell(0, "time_in_thu", "22:00"),
      cell(0, "time_out_thu", "06:00"),
    ]);
    const [thu] = toDrafts(assembleRows(res, night), night, "2026-11-30");
    expect(thu).toMatchObject({ nightShift: true, timeIn: 1320, timeOut: 360 });
    expect(thu?.fieldConfidence.time_in).toBe(0.95);
  });

  it("absence saisie sur un jour précis", () => {
    const withDayAbsence: ScanLayout = {
      ...layout,
      columns: layout.columns.map((c) => (c.key === "absence" ? { ...c, day: 4 } : c)),
    };
    const res = response([cell(3, "matricule", "C1004"), cell(3, "absence", "M", 0.9)]);
    const [d] = toDrafts(assembleRows(res, withDayAbsence), withDayAbsence, "2026-11-30");
    expect(d).toMatchObject({ workDate: "2026-12-04", absenceCode: "M", timeIn: null });
  });
});
