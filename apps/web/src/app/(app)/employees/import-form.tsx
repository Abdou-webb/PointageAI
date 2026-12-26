"use client";

import { Upload } from "lucide-react";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { importEmployees, setEmployeeActive, type ImportReport } from "./actions";

export function ImportForm() {
  const t = useTranslations("employees");
  const [pending, start] = useTransition();
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <form
        action={(fd) =>
          start(async () => {
            setError(null);
            const res = await importEmployees(fd);
            if (res.ok) setReport(res.data);
            else setError(res.error);
          })
        }
        className="flex flex-wrap items-center gap-2"
      >
        <input
          name="file"
          type="file"
          accept=".csv,text/csv"
          required
          className="min-w-0 max-w-full text-sm file:me-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1"
        />
        <Button size="sm" type="submit" disabled={pending}>
          <Upload /> {t("csv")}
        </Button>
      </form>
      <p className="mt-1 text-xs text-slate-400">{t("csvColumns")}</p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {report && (
        <div className="mt-2 text-sm">
          <p className="text-emerald-700">
            {t("imported", { created: report.created, updated: report.updated })}
          </p>
          {report.errors.length > 0 && (
            <ul className="mt-1 max-h-32 overflow-auto text-xs text-red-600">
              {report.errors.map((e) => (
                <li key={e.line}>
                  {t("line", { n: e.line })} : {e.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function ActiveToggle({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return (
    <input
      type="checkbox"
      checked={active}
      disabled={pending}
      onChange={(e) => start(async () => void (await setEmployeeActive(id, e.target.checked)))}
    />
  );
}
