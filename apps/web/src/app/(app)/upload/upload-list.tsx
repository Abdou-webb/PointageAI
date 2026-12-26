"use client";

import { CheckCircle2, Loader2, RotateCw, XCircle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { UploadItem, Uploads } from "./use-uploads";

const nextPage = (it: UploadItem) =>
  !it.documentId
    ? null
    : it.status === "MAPPING_REQUIRED" || it.status === "PREVIEW"
      ? `/imports/${it.documentId}/mapping`
      : it.status === "TO_REVIEW"
        ? `/documents/${it.documentId}/review`
        : null;

export function UploadList({ uploads, field = false }: { uploads: Uploads; field?: boolean }) {
  const t = useTranslations("upload");
  if (!uploads.items.length) return null;

  return (
    <ul className="space-y-2" aria-live="polite">
      {uploads.items.map((it) => {
        const link = nextPage(it);
        // le pointeur a fini dès que la fiche est arrivée ; la lecture ne le concerne pas
        const arrived = it.phase === "done" || (field && it.phase === "queued");
        const message =
          field && it.status === "FAILED" ? t("fieldFailed") : field && arrived ? t("fieldSent") : it.message;
        return (
          <li key={it.id} className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-3">
              {it.phase === "error" ? (
                <XCircle className="size-5 shrink-0 text-red-500" />
              ) : arrived ? (
                <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
              ) : (
                <Loader2 className="size-5 shrink-0 animate-spin text-brand-500" />
              )}
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{it.file.name}</span>
              {!field && it.status && <StatusBadge status={it.status} />}
              {!field && link && (
                <Link href={link} className="text-sm text-brand-600 hover:underline">
                  {t("open")}
                </Link>
              )}
              {it.retry && (
                <Button type="button" size="sm" variant="outline" onClick={() => void uploads.retry(it)}>
                  <RotateCw /> {t("retry")}
                </Button>
              )}
            </div>
            {it.phase !== "error" && !arrived && (
              <div className="mt-2 h-1.5 overflow-hidden rounded bg-slate-100">
                {/* envoi : avancement réel ; traitement serveur : barre pleine qui pulse */}
                <div
                  className={cn(
                    "h-full bg-brand-500 transition-all",
                    it.phase === "queued" && "animate-pulse",
                  )}
                  style={{ width: `${it.phase === "queued" ? 100 : it.progress}%` }}
                />
              </div>
            )}
            {message && (
              <p className={cn("mt-1 text-xs", it.phase === "error" ? "text-red-600" : "text-slate-500")}>
                {message}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
