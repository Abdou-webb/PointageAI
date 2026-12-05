"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/auth";

export async function login(values: { email: string; password: string }, next: string) {
  try {
    // sans redirection serveur : une redirection depuis l'action afficherait la page cible
    // sans repasser par le middleware (mot de passe provisoire, droits par route)
    const url = await signIn("credentials", {
      ...values,
      redirect: false,
      redirectTo: next.startsWith("/") ? next : "/dashboard",
    });
    const target = new URL(url, "http://local");
    return { url: target.pathname + target.search };
  } catch (e) {
    if (e instanceof AuthError) {
      return { error: "code" in e && e.code === "locked" ? ("locked" as const) : ("invalid" as const) };
    }
    throw e;
  }
}
