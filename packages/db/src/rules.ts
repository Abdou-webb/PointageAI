import { AGRICOLE, NON_AGRICOLE, resolveConfig, type RuleConfig } from "@pointage/rules";
import type { Tx } from "./client";

export const RULES_SETTING_KEY = "rules";

type SiteRules = Partial<RuleConfig> & { preset?: "NON_AGRICOLE" | "AGRICOLE" };

/** Règles effectives d'un site : préréglage légal < paramètres société < surcharge du site. */
export async function ruleConfigForSite(tx: Tx, siteId: string): Promise<RuleConfig> {
  const [site, global] = await Promise.all([
    tx.site.findUnique({ where: { id: siteId }, select: { rules: true } }),
    tx.setting.findUnique({ where: { key: RULES_SETTING_KEY } }),
  ]);
  const siteRules = (site?.rules ?? null) as SiteRules | null;
  const base = siteRules?.preset === "AGRICOLE" ? AGRICOLE : NON_AGRICOLE;
  const { preset: _p, ...siteOverrides } = siteRules ?? {};
  return resolveConfig(base, global?.value as Partial<RuleConfig> | null, siteOverrides);
}

export async function holidaySet(tx: Tx, from: Date, to: Date) {
  const rows = await tx.holiday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } });
  return new Set(rows.map((r) => r.date.toISOString().slice(0, 10)));
}
