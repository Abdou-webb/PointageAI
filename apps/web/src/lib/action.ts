import "server-only";
import { ZodError } from "zod";
import { AccessDenied } from "./session";
import { logger } from "./logger";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export class BusinessError extends Error {}

/** Enveloppe commune des Server Actions : erreurs métier lisibles, le reste journalisé. */
export async function runAction<T>(name: string, fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof AccessDenied || e instanceof BusinessError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues.map((i) => i.message).join(" ; ") };
    logger.error({ err: e, action: name }, "erreur dans une action");
    return { ok: false, error: "Erreur inattendue, réessayez ou contactez l'administrateur." };
  }
}
