"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { SCAN_FIELDS, weeklyStandardLayout, type ScanField, type ScanLayout } from "@pointage/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import { saveScanTemplate } from "../actions";

const DAYS = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"];
const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const FIELD_LABEL: Record<ScanField, string> = {
  matricule: "Matricule",
  full_name: "Nom",
  time_in: "Entrée",
  time_out: "Sortie",
  break: "Pause",
  absence: "Absence",
  overtime: "HS déclarées",
  signature: "Signature",
  ignore: "Ignorer",
};

interface Segment {
  field: ScanField;
  day: number | null;
}

const toEditor = (l: ScanLayout) => ({
  cuts: [l.columns[0]?.x0 ?? 0, ...l.columns.map((c) => c.x1)],
  segments: l.columns.map((c): Segment => ({ field: c.field, day: c.day ?? null })),
});

function keyFor(s: Segment, used: Set<string>) {
  const base = s.day != null ? `${s.field}_${DAY_KEYS[s.day] ?? `d${s.day}`}` : s.field;
  let k = base;
  for (let i = 2; used.has(k); i++) k = `${base}_${i}`;
  used.add(k);
  return k;
}

type Mode = "table" | "cut";

export function TemplateEditor({
  id,
  name: initialName,
  initial,
}: {
  id: string | null;
  name: string;
  initial: ScanLayout;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [table, setTable] = useState(initial.table);
  const [headerRows, setHeaderRows] = useState(initial.headerRows);
  const [rowCount, setRowCount] = useState(initial.rowCount);
  const [nightShift, setNightShift] = useState(initial.nightShift);
  const [{ cuts, segments }, setCols] = useState(toEditor(initial));
  const [image, setImage] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("cut");
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const surface = useRef<HTMLDivElement>(null);

  const rel = (e: React.PointerEvent) => {
    const r = surface.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const onDown = (e: React.PointerEvent) => {
    const p = rel(e);
    if (mode === "table") {
      setDrag(p);
      return;
    }
    // découpe : clic dans le tableau = nouvelle frontière de colonne
    if (p.x <= table.x0 || p.x >= table.x1 || p.y < table.y0 || p.y > table.y1) return;
    const fx = (p.x - table.x0) / (table.x1 - table.x0);
    const idx = cuts.findIndex((c) => c > fx);
    if (idx <= 0 || cuts.some((c) => Math.abs(c - fx) < 0.008)) return;
    setCols({
      cuts: [...cuts.slice(0, idx), fx, ...cuts.slice(idx)],
      segments: [...segments.slice(0, idx), { ...segments[idx - 1]! }, ...segments.slice(idx)],
    });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = rel(e);
    setTable({
      x0: Math.min(drag.x, p.x),
      y0: Math.min(drag.y, p.y),
      x1: Math.max(drag.x, p.x),
      y1: Math.max(drag.y, p.y),
    });
  };

  const removeCut = (i: number) => {
    // fusionne la colonne i avec la précédente
    setCols({ cuts: cuts.filter((_, j) => j !== i), segments: segments.filter((_, j) => j !== i) });
  };

  const setSeg = (i: number, s: Partial<Segment>) =>
    setCols({ cuts, segments: segments.map((x, j) => (j === i ? { ...x, ...s } : x)) });

  const layout = (): ScanLayout => {
    const used = new Set<string>();
    return {
      version: 1,
      table,
      headerRows,
      rowCount,
      nightShift,
      columns: segments.map((s, i) => ({
        key: keyFor(s, used),
        field: s.field,
        ...(s.day != null ? { day: s.day } : {}),
        x0: cuts[i]!,
        x1: cuts[i + 1]!,
      })),
    };
  };

  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveScanTemplate(id, name, layout());
      if (!res.ok) return setError(res.error);
      router.push("/settings/templates");
      router.refresh();
    });

  const tw = table.x1 - table.x0;
  const th = table.y1 - table.y0;
  const nRows = headerRows + rowCount;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant={mode === "table" ? "default" : "outline"}
              onClick={() => setMode("table")}
            >
              Tracer le tableau
            </Button>
            <Button size="sm" variant={mode === "cut" ? "default" : "outline"} onClick={() => setMode("cut")}>
              Découper les colonnes
            </Button>
          </div>
          <label className="cursor-pointer text-sm text-brand-600 hover:underline">
            Image d&apos;une fiche exemple
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setImage(URL.createObjectURL(f));
              }}
            />
          </label>
        </CardHeader>
        <CardContent>
          <div
            ref={surface}
            dir="ltr"
            className={cn(
              "relative w-full touch-none select-none border border-slate-300 bg-white",
              mode === "table" ? "cursor-crosshair" : "cursor-col-resize",
            )}
            style={{ aspectRatio: "210 / 297" }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={() => setDrag(null)}
          >
            {image && (
              <img
                src={image}
                alt=""
                className="pointer-events-none absolute inset-0 h-full w-full object-fill opacity-70"
              />
            )}
            <div
              className="absolute border-2 border-brand-600"
              style={{
                left: `${table.x0 * 100}%`,
                top: `${table.y0 * 100}%`,
                width: `${tw * 100}%`,
                height: `${th * 100}%`,
              }}
            >
              {Array.from({ length: nRows - 1 }, (_, i) => (
                <div
                  key={i}
                  className={cn(
                    "absolute inset-x-0 border-t",
                    i + 1 === headerRows ? "border-brand-600" : "border-slate-300/80",
                  )}
                  style={{ top: `${((i + 1) / nRows) * 100}%` }}
                />
              ))}
              <div
                className="absolute inset-x-0 top-0 bg-brand-100/50"
                style={{ height: `${(headerRows / nRows) * 100}%` }}
              />
              {cuts.slice(1, -1).map((c, i) => (
                <div
                  key={i}
                  className="absolute inset-y-0 border-s border-brand-500"
                  style={{ left: `${c * 100}%` }}
                />
              ))}
              {segments.map((s, i) => (
                <span
                  key={i}
                  className="absolute top-0 truncate px-0.5 text-[9px] font-medium text-brand-700"
                  style={{ left: `${cuts[i]! * 100}%`, width: `${(cuts[i + 1]! - cuts[i]!) * 100}%` }}
                >
                  {FIELD_LABEL[s.field].slice(0, 5)}
                  {s.day != null ? ` ${DAYS[s.day] ?? s.day}` : ""}
                </span>
              ))}
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            « Tracer » : glisser pour encadrer le tableau. « Découper » : cliquer dans le tableau pour ajouter
            une séparation de colonne. La fiche imprimée depuis l&apos;application suit exactement ce tracé.
          </p>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardContent className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <Label>Nom du modèle</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ex. Fiche hebdo chantier"
              />
            </div>
            <div>
              <Label>Lignes d&apos;en-tête</Label>
              <Input
                type="number"
                min={0}
                max={5}
                value={headerRows}
                onChange={(e) => setHeaderRows(Number(e.target.value))}
              />
            </div>
            <div>
              <Label>Lignes employés</Label>
              <Input
                type="number"
                min={1}
                max={80}
                value={rowCount}
                onChange={(e) => setRowCount(Number(e.target.value))}
              />
            </div>
            <label className="col-span-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={nightShift} onChange={(e) => setNightShift(e.target.checked)} />
              Fiche de poste de nuit (sortie le lendemain)
            </label>
            <Button
              variant="outline"
              size="sm"
              className="col-span-2"
              onClick={() => {
                const std = weeklyStandardLayout(rowCount);
                setTable(std.table);
                setHeaderRows(std.headerRows);
                setCols(toEditor(std));
              }}
            >
              Repartir de la fiche hebdo standard
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Colonnes ({segments.length})</CardTitle>
          </CardHeader>
          <div className="max-h-[50vh] overflow-auto">
            <table className="w-full text-sm">
              <tbody>
                {segments.map((s, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="px-3 py-1 text-xs tabular text-slate-400">{i + 1}</td>
                    <td className="py-1">
                      <Select
                        className="h-8"
                        value={s.field}
                        onChange={(e) => setSeg(i, { field: e.target.value as ScanField })}
                      >
                        {SCAN_FIELDS.map((f) => (
                          <option key={f} value={f}>
                            {FIELD_LABEL[f]}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-2 py-1">
                      <Select
                        className="h-8 w-24"
                        value={s.day ?? ""}
                        onChange={(e) =>
                          setSeg(i, { day: e.target.value === "" ? null : Number(e.target.value) })
                        }
                      >
                        <option value="">—</option>
                        {DAYS.map((d, j) => (
                          <option key={j} value={j}>
                            {d}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="pe-2">
                      {i > 0 && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Fusionner avec la colonne précédente"
                          onClick={() => removeCut(i)}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button onClick={save} disabled={pending} className="w-full">
          Enregistrer le modèle
        </Button>
      </div>
    </div>
  );
}
