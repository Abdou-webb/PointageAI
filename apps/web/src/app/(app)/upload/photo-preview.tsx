"use client";

import { AlertTriangle, Send, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Uploads } from "./use-uploads";

/** Dernier regard avant l'envoi : c'est là qu'une photo floue se rattrape le plus vite. */
export function PhotoPreview({
  uploads,
  onRetake,
  disabled,
}: {
  uploads: Uploads;
  onRetake: () => void;
  disabled?: boolean;
}) {
  const t = useTranslations("upload");
  const { staged, discard, sendStaged } = uploads;
  if (!staged.length) return null;
  const blurry = staged.some((p) => p.blurry);
  const single = staged.length === 1 ? staged[0]! : null;

  return (
    <section
      aria-label={t("preview")}
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <h2 className="font-semibold text-slate-900">{t("preview")}</h2>
      <ul className={cn("grid gap-3", !single && "grid-cols-2 sm:grid-cols-3")}>
        {staged.map((p) => (
          <li key={p.id} className="relative">
            <img
              src={p.url}
              alt={p.file.name}
              className={cn(
                "w-full rounded-lg border bg-slate-100 object-contain",
                single ? "max-h-[55vh]" : "h-44",
                p.blurry ? "border-amber-400" : "border-slate-200",
              )}
            />
            <button
              type="button"
              onClick={() => discard(p.id)}
              aria-label={t("discard")}
              className="absolute end-2 top-2 flex size-10 items-center justify-center rounded-full bg-slate-900/70 text-white hover:bg-slate-900"
            >
              <X className="size-5" />
            </button>
            {p.blurry && !single && (
              <span className="mt-1 flex items-center gap-1 text-xs text-amber-800">
                <AlertTriangle className="size-3.5" /> {t("blurryShort")}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p
        role="status"
        className={cn(
          "flex items-start gap-2 text-sm",
          blurry ? "rounded-md bg-amber-50 p-3 text-amber-900" : "text-slate-600",
        )}
      >
        {blurry && <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
        {t(blurry ? "blurry" : "checkPhoto")}
      </p>
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-4 grid grid-cols-2 gap-3 bg-white px-4 py-2 md:static">
        <Button
          type="button"
          size="lg"
          variant={blurry ? "default" : "outline"}
          className="px-3 text-sm"
          onClick={() => {
            // une seule photo : on la remplace ; plusieurs : on écarte les floues
            staged.filter((p) => single || p.blurry).forEach((p) => discard(p.id));
            onRetake();
          }}
        >
          {t(single || blurry ? "retake" : "addPhoto")}
        </Button>
        <Button
          type="button"
          size="lg"
          variant={blurry ? "outline" : "default"}
          className="px-3 text-sm"
          disabled={disabled}
          onClick={sendStaged}
        >
          <Send className="rtl:-scale-x-100" />
          {blurry ? t("sendAnyway") : t("send", { count: staged.length })}
        </Button>
      </div>
    </section>
  );
}
