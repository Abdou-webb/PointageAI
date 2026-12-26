import { Camera, CheckCircle2, Clock, Loader2, RotateCcw, XCircle, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { addDays, type CoverageState } from "@pointage/shared";
import { buttonVariants } from "@/components/ui/button";
import type { Sheet, SheetState } from "@/lib/my-sheets";
import { cn, frDate, frDateTime } from "@/lib/utils";

const LOOK: Record<SheetState, { icon: LucideIcon; badge: string }> = {
  reading: { icon: Loader2, badge: "bg-sky-100 text-sky-800" },
  review: { icon: Clock, badge: "bg-amber-100 text-amber-800" },
  validated: { icon: CheckCircle2, badge: "bg-emerald-100 text-emerald-800" },
  redo: { icon: XCircle, badge: "bg-red-100 text-red-800" },
  replaced: { icon: RotateCcw, badge: "bg-slate-100 text-slate-600" },
};

export function SheetStateBadge({ state }: { state: SheetState }) {
  const t = useTranslations("sheets.state");
  const { icon: Icon, badge } = LOOK[state];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        badge,
      )}
    >
      <Icon className="size-3.5" />
      {t(state)}
    </span>
  );
}

const COVERAGE: Record<CoverageState, { label: string; badge: string }> = {
  off: { label: "—", badge: "" },
  upcoming: { label: "En cours", badge: "bg-slate-100 text-slate-600" },
  missing: { label: "Manquante", badge: "bg-red-100 text-red-800" },
  partial: { label: "Incomplète", badge: "bg-orange-100 text-orange-800" },
  redo: { label: "À reprendre", badge: "bg-red-100 text-red-800" },
  reading: { label: "En traitement", badge: "bg-sky-100 text-sky-800" },
  review: { label: "À valider", badge: "bg-amber-100 text-amber-800" },
  validated: { label: "Validée", badge: "bg-emerald-100 text-emerald-800" },
};

/** Avancement d'un site pour une semaine, vu de la RH. */
export function CoverageBadge({ state }: { state: CoverageState }) {
  const { label, badge } = COVERAGE[state];
  return (
    <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", badge)}>
      {label}
    </span>
  );
}

/** « 21/12 – 27/12 » : les chiffres gardent leur sens de lecture en arabe. */
export function WeekRange({ week }: { week: string }) {
  const short = { year: undefined } as const;
  return (
    <bdi dir="ltr" className="tabular">
      {frDate(week, short)} – {frDate(addDays(week, 6), short)}
    </bdi>
  );
}

export function SheetCard({ sheet, retake }: { sheet: Sheet; retake: string }) {
  const t = useTranslations("sheets");
  return (
    <li
      className={cn(
        "rounded-xl border bg-white p-4 shadow-xs",
        sheet.state === "redo" ? "border-red-200" : "border-slate-200/80",
      )}
    >
      <Link href={`/documents/${sheet.id}/review`} className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-medium text-slate-900">
            {sheet.week ? (
              <>
                {t("week")} <WeekRange week={sheet.week} />
              </>
            ) : (
              t("noWeek")
            )}
          </span>
          <span className="block truncate text-sm text-slate-600">{sheet.siteName}</span>
          <span className="block text-xs text-slate-500">
            {t("sent")} <bdi dir="ltr">{frDateTime(sheet.sentAt)}</bdi>
          </span>
        </span>
        <SheetStateBadge state={sheet.state} />
      </Link>
      {sheet.state === "redo" && (
        <div className="mt-3 space-y-3 border-t border-red-100 pt-3">
          <p className="text-sm text-red-800">{sheet.reason ?? t("unreadable")}</p>
          <Link href={retake} className={cn(buttonVariants({ size: "lg" }), "w-full text-sm")}>
            <Camera /> {t("retake")}
          </Link>
        </div>
      )}
    </li>
  );
}
