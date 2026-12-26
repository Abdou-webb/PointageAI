import { Camera, ChevronRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SheetCard, WeekRange } from "@/components/sheet-card";
import { buttonVariants } from "@/components/ui/button";
import { lateWeeks } from "@/lib/coverage";
import { mySheets, retakeHref } from "@/lib/my-sheets";
import type { SessionUser } from "@/lib/session";
import { cn } from "@/lib/utils";

/** Accueil du pointeur : prendre la photo d'abord, puis ce qui est à reprendre et le suivi. */
export async function PointeurHome({ user, denied }: { user: SessionUser; denied: boolean }) {
  const [t, td, sheets, late] = await Promise.all([
    getTranslations("sheets"),
    getTranslations("dashboard"),
    mySheets(user),
    lateWeeks(user.siteIds),
  ]);
  const redo = sheets.filter((s) => s.state === "redo");
  const recent = sheets.filter((s) => s.state !== "redo").slice(0, 4);

  // une fiche refusée envoyée par un collègue n'est pas dans « À reprendre » : elle est réclamée ici
  const notSent = late.filter(
    (w) =>
      w.state === "missing" ||
      (w.state === "redo" && !redo.some((s) => s.siteId === w.siteId && s.week === w.week)),
  );

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {t("hello", { name: user.name ?? "" })}
        </h1>
        {denied && (
          <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            {td("denied")}
          </p>
        )}
      </div>

      <Link
        href="/upload"
        className="flex items-center gap-4 rounded-2xl bg-brand-700 p-6 text-white shadow-sm transition-colors hover:bg-brand-800"
      >
        <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-white/15">
          <Camera className="size-7" />
        </span>
        <span>
          <span className="block text-lg font-semibold">{t("take")}</span>
          <span className="block text-sm text-brand-100">{t("takeHint")}</span>
        </span>
      </Link>

      {redo.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-red-800">
            {t("toRedo")} ({redo.length})
          </h2>
          <ul className="space-y-3">
            {redo.map((s) => (
              <SheetCard key={s.id} sheet={s} retake={retakeHref(s)} />
            ))}
          </ul>
        </section>
      )}

      {notSent.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-amber-800">
            {t("notSent")} ({notSent.length})
          </h2>
          <ul className="space-y-3">
            {notSent.slice(0, 6).map((w) => (
              <li
                key={`${w.siteId}-${w.week}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-4 shadow-xs"
              >
                <span className="min-w-0">
                  <span className="block font-medium text-slate-900">
                    {t("week")} <WeekRange week={w.week} />
                  </span>
                  <span className="block truncate text-sm text-slate-600">{w.siteName}</span>
                </span>
                <Link
                  href={retakeHref(w)}
                  className={cn(buttonVariants({ variant: "outline" }), "h-11 shrink-0 px-3")}
                >
                  <Camera /> {t("send")}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recent.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">{t("recent")}</h2>
            <Link href="/documents" className="flex items-center text-sm text-brand-600 hover:underline">
              {t("seeAll")} <ChevronRight className="size-4 rtl:rotate-180" />
            </Link>
          </div>
          <ul className="space-y-3">
            {recent.map((s) => (
              <SheetCard key={s.id} sheet={s} retake={retakeHref(s)} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
