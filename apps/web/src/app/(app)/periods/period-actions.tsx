"use client";

import { Download, Lock, Plus, Unlock } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { createNextPeriod, exportPeriod, lockPeriod, reopenPeriod } from "./actions";

export function PeriodActions(props: {
  periodId: string;
  status: string;
  canLock: boolean;
  canReopen: boolean;
  canExport: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (
    fn: () => Promise<{ ok: boolean; error?: string; data?: unknown }>,
    after?: (data: unknown) => void,
  ) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) setError(res.error ?? "Erreur");
      else after?.(res.data);
    });

  return (
    <div className="flex flex-wrap items-center gap-1">
      {props.status === "OPEN" && props.canLock && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            window.confirm("Verrouiller la période ? Plus aucune modification ne sera possible.") &&
            run(() => lockPeriod(props.periodId))
          }
        >
          <Lock /> Verrouiller
        </Button>
      )}
      {props.status !== "OPEN" && props.canExport && (
        <>
          {(["xlsx", "csv"] as const).map((f) => (
            <Button
              key={f}
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                run(
                  () => exportPeriod(props.periodId, f),
                  (id) => (window.location.href = `/api/exports/${id as string}`),
                )
              }
            >
              <Download /> {f.toUpperCase()}
            </Button>
          ))}
        </>
      )}
      {props.status !== "OPEN" && props.canReopen && (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            const reason = window.prompt("Motif de la réouverture (obligatoire, tracé) :");
            if (reason) run(() => reopenPeriod(props.periodId, reason));
          }}
        >
          <Unlock /> Rouvrir
        </Button>
      )}
      {error && <span className="w-full text-xs text-red-600">{error}</span>}
    </div>
  );
}

export function NewPeriodButton() {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" disabled={pending} onClick={() => start(async () => void (await createNextPeriod()))}>
      <Plus /> Ouvrir la période suivante
    </Button>
  );
}
