import { getTranslations } from "next-intl/server";
import { prisma, RULES_SETTING_KEY } from "@pointage/db";
import { NON_AGRICOLE, resolveConfig, type RuleConfig } from "@pointage/rules";
import { PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { HolidaysEditor, RulesForm, SitePresets } from "./rules-form";

export const metadata = { title: "Règles de calcul" };

export default async function RulesPage() {
  const t = await getTranslations("rules");
  await currentUser();
  const [setting, holidays, sites] = await Promise.all([
    prisma.setting.findUnique({ where: { key: RULES_SETTING_KEY } }),
    prisma.holiday.findMany({
      where: { date: { gte: new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1)) } },
      orderBy: { date: "asc" },
    }),
    prisma.site.findMany({ orderBy: { name: "asc" } }),
  ]);
  const cfg = resolveConfig(NON_AGRICOLE, setting?.value as Partial<RuleConfig> | null);

  return (
    <>
      <PageHeader title={t("title")} />
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <RulesForm initial={cfg} />
          <SitePresets
            sites={sites.map((s) => ({
              id: s.id,
              name: s.name,
              preset: ((s.rules as { preset?: string } | null)?.preset ?? "NON_AGRICOLE") as
                "NON_AGRICOLE" | "AGRICOLE",
            }))}
          />
        </div>
        <HolidaysEditor
          holidays={holidays.map((h) => ({
            date: h.date.toISOString().slice(0, 10),
            label: h.label,
            kind: h.kind,
          }))}
        />
      </div>
    </>
  );
}
