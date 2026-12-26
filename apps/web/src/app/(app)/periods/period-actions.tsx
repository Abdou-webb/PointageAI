"use client";

import { ClipboardCheck, Download, Lock, Plus, Unlock } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useAsk } from "@/components/ask";
import { Button, buttonVariants } from "@/components/ui/button";
import { createNextPeriod, exportPeriod, lockPeriod, reopenPeriod } from "./actions";

export function PeriodActions(props: {
  periodId: string;
  status: string;
  canLock: boolean;
  canReopen: boolean;
  canExport: boolean;
}) {
  const t = useTranslations("periods");
  const ask = useAsk();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (
    fn: () => Promise<{ ok: boolean; error?: string; data?: unknown }>,
    after?: (data: unknown) => void,
  ) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) setError(res.error ?? null);
      else after?.(res.data);
    });

  return (
    <div className="flex flex-wrap items-center gap-1">
      {props.status === "OPEN" && props.canLock && (
        <Link
          href={`/periods/${props.periodId}`}
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          <ClipboardCheck /> {t("prepare")}
        </Link>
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
          onClick={async () => {
            const reason = await ask({
              title: t("reopenTitle"),
              text: t("reopenText"),
              action: t("reopen"),
              reason: { label: t("reopenReason"), min: 5 },
            });
            if (reason) run(() => reopenPeriod(props.periodId, reason));
          }}
        >
          <Unlock /> {t("reopen")}
        </Button>
      )}
      {error && <span className="w-full text-xs text-red-600">{error}</span>}
    </div>
  );
}

/** Dernière étape de la clôture ; les semaines incomplètes demandent une confirmation explicite. */
export function LockPeriod({
  periodId,
  blocked,
  gaps,
}: {
  periodId: string;
  blocked: boolean;
  gaps: number;
}) {
  const t = useTranslations("periods");
  const [pending, start] = useTransition();
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      {!blocked && gaps > 0 && (
        <label className="flex items-start gap-2 text-sm text-slate-800">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
          />
          {t("accept", { n: gaps })}
        </label>
      )}
      <Button
        disabled={pending || blocked || (gaps > 0 && !accepted)}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await lockPeriod(periodId, accepted);
            if (!res.ok) setError(res.error);
          })
        }
      >
        <Lock /> {t("lock")}
      </Button>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

export function NewPeriodButton() {
  const t = useTranslations("periods");
  const [pending, start] = useTransition();
  return (
    <Button size="sm" disabled={pending} onClick={() => start(async () => void (await createNextPeriod()))}>
      <Plus /> {t("openNext")}
    </Button>
  );
}
