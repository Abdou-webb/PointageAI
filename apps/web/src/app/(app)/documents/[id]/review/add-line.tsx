"use client";

import { Copy, Plus, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { NewLine } from "@pointage/shared";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form";
import type { DocumentState, EntryRow } from "@/lib/entries";
import { cn, frDate } from "@/lib/utils";
import { addEntries } from "./actions";
import { TimeInput } from "./time-input";

export interface SheetDay {
  date: string;
  /** période close qui contient ce jour */
  closed: string | null;
}

interface Draft {
  timeIn: number | null;
  timeOut: number | null;
  breakMinutes: number;
  absenceCode: string | null;
}

const EMPTY: Draft = { timeIn: null, timeOut: null, breakMinutes: 0, absenceCode: null };
const filled = (d: Draft) => d.timeIn != null || d.timeOut != null || !!d.absenceCode;
const isSunday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;

/** Employé oublié par la lecture : ses jours se saisissent en une fois, comme sur la feuille. */
export function AddLine({
  documentId,
  days,
  employees,
  absenceCodes,
  rows,
  onAdded,
}: {
  documentId: string;
  days: SheetDay[];
  employees: { id: string; matricule: string; fullName: string }[];
  absenceCodes: { code: string; label: string }[];
  rows: EntryRow[];
  onAdded: (state: DocumentState, message: string) => void;
}) {
  const t = useTranslations("review");
  const tc = useTranslations("common");
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [employeeId, setEmployeeId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const taken = new Set(rows.filter((r) => r.employeeId === employeeId).map((r) => r.workDate));
  const usable = days.filter((d) => !d.closed && !taken.has(d.date));
  const draft = (date: string) => drafts[date] ?? EMPTY;
  const set = (date: string, patch: Partial<Draft>) =>
    setDrafts((all) => ({ ...all, [date]: { ...(all[date] ?? EMPTY), ...patch } }));
  const ready = usable.filter((d) => filled(draft(d.date)));

  const copyFirst = () => {
    const model = ready[0] && draft(ready[0].date);
    if (!model) return;
    setDrafts((all) => ({
      ...all,
      ...Object.fromEntries(
        usable.filter((d) => !filled(draft(d.date)) && !isSunday(d.date)).map((d) => [d.date, model]),
      ),
    }));
  };

  const save = () => {
    // une heure illisible n'est pas retenue : sans ce contrôle, le jour disparaîtrait sans prévenir
    if (dialog.current?.querySelector('[aria-invalid="true"]')) return setError(t("badTime"));
    start(async () => {
      setError(null);
      const line: NewLine = {
        employeeId,
        days: ready.map(({ date }) => {
          const d = draft(date);
          const night = d.timeIn != null && d.timeOut != null && d.timeOut < d.timeIn;
          return { workDate: date, ...d, nightShift: night };
        }),
      };
      const res = await addEntries(documentId, line);
      if (!res.ok) return setError(res.error);
      const who = employees.find((e) => e.id === employeeId);
      onAdded(res.data, t("added", { n: ready.length, who: who?.matricule ?? "" }));
      setDrafts({});
      setEmployeeId("");
      dialog.current?.close();
    });
  };

  const cell = "h-9 rounded border border-slate-300 px-2 text-sm tabular disabled:bg-slate-100";

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => dialog.current?.showModal()}>
        <Plus /> {t("addLine")}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="add-line-title"
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl bg-white p-0 shadow-xl backdrop:bg-slate-900/50"
      >
        <div className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="add-line-title" className="font-semibold text-slate-900">
                {t("addLine")}
              </h2>
              <p className="text-sm text-slate-500">{t("addHelp")}</p>
            </div>
            <Button
              size="icon"
              variant="ghost"
              aria-label={tc("close")}
              className="-me-2 -mt-2 shrink-0"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </Button>
          </div>

          <div>
            <Label htmlFor="add-line-employee">{tc("employee")}</Label>
            <Select id="add-line-employee" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">{tc("choose")}</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.matricule} · {e.fullName}
                </option>
              ))}
            </Select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-start text-xs text-slate-500">
                  {[tc("day"), t("in"), t("out"), t("breakMin"), t("absence")].map((h) => (
                    <th key={h} className="px-1 py-1 text-start font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map((day) => {
                  const d = draft(day.date);
                  const label = frDate(day.date, { weekday: "short", year: undefined }, locale);
                  const off = day.closed
                    ? t("closedTag", { label: day.closed })
                    : taken.has(day.date)
                      ? t("alreadyThere")
                      : null;
                  return (
                    <tr key={day.date} className={cn(isSunday(day.date) && "bg-slate-50")}>
                      <th scope="row" className="whitespace-nowrap px-1 py-1 text-start font-normal tabular">
                        {label}
                      </th>
                      {off ? (
                        <td colSpan={4} className="px-1 py-2.5 text-xs text-slate-500">
                          {off}
                        </td>
                      ) : (
                        <>
                          {(["timeIn", "timeOut"] as const).map((f) => (
                            <td key={f} className="px-1 py-1">
                              <TimeInput
                                aria-label={`${f === "timeIn" ? t("in") : t("out")} ${label}`}
                                className={cn(cell, "w-20")}
                                value={d[f]}
                                onCommit={(v) => set(day.date, { [f]: v })}
                              />
                              {f === "timeOut" &&
                                d.timeIn != null &&
                                d.timeOut != null &&
                                d.timeOut < d.timeIn && (
                                  <span className="ms-1 text-xs text-slate-500">{t("nightMark")}</span>
                                )}
                            </td>
                          ))}
                          <td className="px-1 py-1">
                            <Input
                              type="number"
                              min={0}
                              max={480}
                              step={5}
                              aria-label={t("breakFor", { day: label })}
                              className="w-20 px-2 tabular"
                              value={d.breakMinutes || ""}
                              onChange={(e) =>
                                set(day.date, {
                                  breakMinutes: Math.min(
                                    480,
                                    Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  ),
                                })
                              }
                            />
                          </td>
                          <td className="px-1 py-1">
                            <select
                              aria-label={t("absenceFor", { day: label })}
                              className={cn(cell, "w-20")}
                              value={d.absenceCode ?? ""}
                              onChange={(e) => set(day.date, { absenceCode: e.target.value || null })}
                            >
                              <option value="" />
                              {absenceCodes.map((c) => (
                                <option key={c.code} value={c.code} title={c.label}>
                                  {c.code}
                                </option>
                              ))}
                            </select>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="ghost" disabled={!ready.length} onClick={copyFirst}>
              <Copy /> {t("copyFirst")}
            </Button>
            {/* jamais grisé : le dernier champ n'est pris en compte qu'en le quittant, donc au clic */}
            <Button disabled={pending} onClick={save}>
              {t("addDays", { n: ready.length })}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
