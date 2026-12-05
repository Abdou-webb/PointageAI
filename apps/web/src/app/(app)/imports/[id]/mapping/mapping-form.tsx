"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { SheetInspection } from "@pointage/excel";
import {
  EXCEL_FIELD_LABELS,
  EXCEL_FIELDS,
  type ExcelField,
  type ExcelLayout,
  type ExcelMapping,
} from "@pointage/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import { saveMapping } from "./actions";

const LAYOUT_LABEL: Record<ExcelLayout, string> = {
  daily: "Une ligne par employé et par jour",
  monthly_grid: "Grille mensuelle (colonnes 1 à 31)",
  totals: "Totaux par période (heures normales, HS)",
};

function cellText(v: unknown) {
  if (v == null) return "";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 10);
  return String(v);
}

export function MappingForm({
  documentId,
  sheets,
  initial,
  templateName,
}: {
  documentId: string;
  sheets: SheetInspection[];
  initial: ExcelMapping;
  templateName: string;
}) {
  const router = useRouter();
  const [sheetName, setSheetName] = useState(sheets[0]?.name ?? "");
  const [layout, setLayout] = useState<ExcelLayout>(initial.layout);
  const [columns, setColumns] = useState<Record<string, ExcelField>>(initial.columns);
  const [name, setName] = useState(templateName);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const sheet = sheets.find((s) => s.name === sheetName) ?? sheets[0]!;
  const dayColumns = layout === "monthly_grid" ? sheet.detection.dayColumns : {};
  const used = useMemo(() => {
    const counts = new Map<ExcelField, number>();
    for (const f of Object.values(columns)) if (f !== "ignore") counts.set(f, (counts.get(f) ?? 0) + 1);
    return counts;
  }, [columns]);

  const submit = () =>
    start(async () => {
      setError(null);
      const mapping: ExcelMapping = {
        headerRow: sheet.headerRow,
        layout,
        columns: Object.fromEntries(Object.entries(columns).filter(([k]) => !(k in dayColumns))),
        dayColumns: layout === "monthly_grid" ? dayColumns : undefined,
        sheet:
          sheets.length > 1 && sheets.some((s) => s.fingerprint !== sheet.fingerprint)
            ? sheet.name
            : undefined,
      };
      const res = await saveMapping(documentId, name, sheet.name, mapping);
      if (!res.ok) setError(res.error);
      else router.refresh();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Associer les colonnes</CardTitle>
        <span className="text-xs text-slate-500">
          Le format sera reconnu automatiquement aux prochains dépôts.
        </span>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-3">
          {sheets.length > 1 && (
            <div>
              <Label>Onglet</Label>
              <Select value={sheetName} onChange={(e) => setSheetName(e.target.value)}>
                {sheets.map((s) => (
                  <option key={s.name}>{s.name}</option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <Label>Organisation du fichier</Label>
            <Select value={layout} onChange={(e) => setLayout(e.target.value as ExcelLayout)}>
              {Object.entries(LAYOUT_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Nom du modèle</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Siège — compta" />
          </div>
        </div>

        <p className="text-sm text-slate-600">
          En-tête détecté ligne {sheet.headerRow + 1}. Choisissez le champ correspondant à chaque colonne ;
          les colonnes inutiles restent sur « Ignorer ».
        </p>

        <div className="overflow-x-auto rounded-md border border-slate-200">
          <table className="text-sm">
            <thead>
              <tr>
                {sheet.headers.map((h, i) => (
                  <th
                    key={i}
                    className="min-w-36 border-b border-e border-slate-200 bg-slate-50 p-2 text-start align-top"
                  >
                    <div className="mb-1 truncate text-xs font-semibold text-slate-700" title={h}>
                      {h || <span className="text-slate-400">(vide)</span>}
                    </div>
                    {String(i) in dayColumns ? (
                      <span className="text-xs text-brand-600">jour {dayColumns[String(i)]}</span>
                    ) : (
                      <select
                        className={cn(
                          "w-full rounded border border-slate-300 bg-white px-1 py-1 text-xs",
                          (columns[String(i)] ?? "ignore") !== "ignore" && "border-brand-500 bg-brand-50",
                          (used.get(columns[String(i)]!) ?? 0) > 1 && "border-red-500 bg-red-50",
                        )}
                        value={columns[String(i)] ?? "ignore"}
                        onChange={(e) =>
                          setColumns((c) => ({ ...c, [String(i)]: e.target.value as ExcelField }))
                        }
                      >
                        {EXCEL_FIELDS.map((f) => (
                          <option key={f} value={f}>
                            {EXCEL_FIELD_LABELS[f]}
                          </option>
                        ))}
                      </select>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.sample.map((row, r) => (
                <tr key={r}>
                  {sheet.headers.map((_, c) => (
                    <td
                      key={c}
                      className="max-w-48 truncate border-b border-e border-slate-100 p-2 text-xs text-slate-600"
                    >
                      {cellText((row as unknown[])[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {[...used.entries()].some(([, n]) => n > 1) && (
          <p className="text-sm text-red-600">Un même champ est associé à plusieurs colonnes.</p>
        )}
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button onClick={submit} disabled={pending || [...used.values()].some((n) => n > 1)}>
          Enregistrer le modèle et analyser
        </Button>
      </CardContent>
    </Card>
  );
}
