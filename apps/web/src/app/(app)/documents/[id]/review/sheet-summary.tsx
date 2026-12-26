import { Camera } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { Document, Site } from "@pointage/db";
import { AutoRefresh } from "@/components/auto-refresh";
import { SheetStateBadge, WeekRange } from "@/components/sheet-card";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/card";
import { replacedIds, retakeHref, sheetState } from "@/lib/my-sheets";

/** Suivi d'une fiche côté pointeur : statut, motif et photo, sans les lignes lues. */
export async function SheetSummary({ doc }: { doc: Document & { site: Site } }) {
  const t = await getTranslations("sheets");
  const state = sheetState(doc.status, (await replacedIds([doc])).has(doc.id));
  const week = doc.sheetDate?.toISOString().slice(0, 10) ?? null;
  const file = `/api/documents/${doc.id}/file`;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={doc.site.name}>
        <SheetStateBadge state={state} />
      </PageHeader>
      {state === "reading" && <AutoRefresh documentId={doc.id} label={t("readingHint")} />}
      <p className="mb-4 text-sm text-slate-600">
        {week && (
          <>
            {t("week")} <WeekRange week={week} />
            {" · "}
          </>
        )}
        {t(`help.${state}`)}
      </p>
      {state === "redo" && (
        <div className="mb-4 space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-800">{doc.rejectReason ?? t("unreadable")}</p>
          <Link
            href={retakeHref({ siteId: doc.siteId, week })}
            className={buttonVariants({ size: "lg", className: "w-full text-sm" })}
          >
            <Camera /> {t("retake")}
          </Link>
        </div>
      )}
      {!doc.purgedAt &&
        (["image/jpeg", "image/png", "image/webp"].includes(doc.mimeType) ? (
          <img src={file} alt={t("photo")} className="w-full rounded-xl border border-slate-200 bg-white" />
        ) : (
          <a href={file} target="_blank" className={buttonVariants({ variant: "outline" })}>
            {t("openFile")}
          </a>
        ))}
    </div>
  );
}
