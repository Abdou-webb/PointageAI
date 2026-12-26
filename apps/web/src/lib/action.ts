import "server-only";
import { getLocale } from "next-intl/server";
import { ZodError } from "zod";
import { errorText } from "./error-text";
import { AccessDenied } from "./session";
import { logger } from "./logger";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export class BusinessError extends Error {}

/** Enveloppe commune des Server Actions : erreurs métier lisibles, le reste journalisé. */
export async function runAction<T>(name: string, fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const fail = async (message: string) =>
      ({ ok: false, error: errorText(await getLocale(), message) }) as const;
    if (e instanceof AccessDenied || e instanceof BusinessError) return fail(e.message);
    if (e instanceof ZodError) return fail(e.issues.map((i) => i.message).join(" ; "));
    logger.error({ err: e, action: name }, "erreur dans une action");
    return fail("Erreur inattendue, réessayez ou contactez l'administrateur.");
  }
}
