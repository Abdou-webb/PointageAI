import "server-only";
import arabic from "../../messages/errors-ar.json";

const exact = new Map(Object.entries(arabic));

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// « Le {0} : {1}. » -> /^Le (.+?) : (.+?)\.$/ ; le texte fixe le plus long d'abord
const patterns = Object.entries(arabic)
  .filter(([fr]) => fr.includes("{0}"))
  .sort(([a], [b]) => b.length - a.length)
  .map(([fr, ar]) => ({
    test: new RegExp(
      `^${fr
        .split(/\{\d\}/)
        .map(escape)
        .join("(.+?)")}$`,
      "s",
    ),
    ar,
  }));

/**
 * Les messages d'erreur sont écrits en français dans le code (journaux, workers, base).
 * On ne traduit qu'à l'affichage ; un message absent du dictionnaire reste en français.
 */
export function errorText(locale: string, message: string): string {
  if (locale !== "ar") return message;
  const found = exact.get(message);
  if (found) return found;
  for (const { test, ar } of patterns) {
    const m = test.exec(message);
    if (m) return ar.replace(/\{(\d)\}/g, (_, i) => errorText(locale, m[Number(i) + 1]!));
  }
  for (const sep of [" ; ", ", "]) {
    if (message.includes(sep))
      return message
        .split(sep)
        .map((part) => errorText(locale, part))
        .join(sep === ", " ? "، " : sep);
  }
  return message;
}

export const absenceLabel = (c: { label: string; labelAr: string | null }, locale: string) =>
  (locale === "ar" && c.labelAr) || c.label;
