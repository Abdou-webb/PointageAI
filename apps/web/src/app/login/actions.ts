"use server";

import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { AuthError } from "next-auth";
import { prisma } from "@pointage/db";
import { signIn } from "@/auth";
import { authenticationOptions } from "@/lib/passkeys";

type LoginError = "locked" | "invalid" | "passkey_role";
type LoginResult =
  | { url: string }
  | { error: LoginError }
  | { step: "passkey"; options: PublicKeyCredentialRequestOptionsJSON };

const target = (next: string) => (next.startsWith("/") ? next : "/dashboard");

async function attempt(
  fields: Record<string, string>,
  next: string,
): Promise<LoginResult | { code: string }> {
  try {
    // sans redirection serveur : une redirection depuis l'action afficherait la page cible
    // sans repasser par le middleware (mot de passe provisoire, droits par route)
    const url = await signIn("credentials", { ...fields, redirect: false, redirectTo: target(next) });
    const to = new URL(url, "http://local");
    return { url: to.pathname + to.search };
  } catch (e) {
    if (e instanceof AuthError) return { code: "code" in e && typeof e.code === "string" ? e.code : "" };
    throw e;
  }
}

const asError = (code: string): { error: LoginError } => ({
  error: code === "locked" || code === "passkey_role" ? code : "invalid",
});

export async function login(
  values: { email: string; password: string; assertion?: string },
  next: string,
): Promise<LoginResult> {
  const res = await attempt({ ...values, assertion: values.assertion ?? "" }, next);
  if (!("code" in res)) return res;
  if (res.code !== "passkey_required") return asError(res.code);

  // le mot de passe vient d'être vérifié : on demande la clé d'accès de ce compte
  const user = await prisma.user.findUnique({
    where: { email: values.email.toLowerCase() },
    select: { id: true },
  });
  if (!user) return { error: "invalid" };
  return { step: "passkey", options: await authenticationOptions(user.id) };
}

/** Défi pour une connexion sans e-mail : le téléphone choisit le compte. */
export async function passkeyChallenge() {
  return authenticationOptions();
}

export async function loginWithPasskey(assertion: string, next: string): Promise<LoginResult> {
  const res = await attempt({ assertion }, next);
  return "code" in res ? asError(res.code) : res;
}
