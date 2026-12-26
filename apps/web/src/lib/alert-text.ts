import type { LegalAlert } from "@pointage/db";
import { frDate } from "./utils";

const n = (v: number) => String(v).replace(".", ",");

/** `t` : traductions de l'espace « alerts » */
export function alertText(t: (key: string, values: Record<string, string>) => string, a: LegalAlert) {
  return t(a.kind, {
    over: t("over", { h: n(a.hours), limit: n(a.limit) }),
    when: a.kind === "annual_overtime" ? a.when : frDate(a.when),
  });
}
