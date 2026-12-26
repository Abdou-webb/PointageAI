import { Camera } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SheetCard } from "@/components/sheet-card";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/card";
import { mySheets, retakeHref } from "@/lib/my-sheets";
import type { SessionUser } from "@/lib/session";

/** Écran « Documents » du pointeur : ses envois, ce qui est à reprendre en tête. */
export async function MySheetsPage({ user }: { user: SessionUser }) {
  const [t, sheets] = await Promise.all([getTranslations("sheets"), mySheets(user)]);
  const redo = sheets.filter((s) => s.state === "redo");
  const others = sheets.filter((s) => s.state !== "redo");

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t("title")} />
      {sheets.length === 0 && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-slate-600">{t("empty")}</p>
          <Link href="/upload" className={buttonVariants({ size: "lg" })}>
            <Camera /> {t("take")}
          </Link>
        </div>
      )}
      {redo.length > 0 && (
        <section className="mb-8">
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
      {others.length > 0 && (
        <ul className="space-y-3">
          {others.map((s) => (
            <SheetCard key={s.id} sheet={s} retake={retakeHref(s)} />
          ))}
        </ul>
      )}
    </div>
  );
}
