"use server";

import { hash, verify } from "@node-rs/argon2";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logEvent, prisma } from "@pointage/db";
import { passwordProblem } from "@pointage/shared";
import { signOut } from "@/auth";
import { BusinessError, runAction } from "@/lib/action";
import { MAX_PASSKEYS, registrationOptions, saveRegistration } from "@/lib/passkeys";
import { AccessDenied, sessionUser } from "@/lib/session";

const schema = z.object({
  current: z.string().min(1, "Mot de passe actuel requis").max(200),
  next: z.string().max(200),
});

export async function changePassword(input: z.input<typeof schema>) {
  const res = await runAction("changePassword", async () => {
    const me = await sessionUser();
    if (!me) throw new AccessDenied("Session expirée");
    const { current, next } = schema.parse(input);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verify(user.passwordHash, current).catch(() => false))) {
      throw new BusinessError("Mot de passe actuel incorrect.");
    }
    const problem = passwordProblem(next, user.email);
    if (problem) throw new BusinessError(problem);
    if (next === current) throw new BusinessError("Le nouveau mot de passe doit être différent de l'actuel.");

    const passwordHash = await hash(next);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        // toutes les sessions, y compris celle-ci, sont coupées
        data: { passwordHash, mustChangePassword: false, sessionsValidFrom: new Date() },
      });
      await logEvent(tx, user.id, "user", user.id, "password_changed", "par l'utilisateur");
    });
  });
  // hors de runAction : la redirection levée par signOut doit remonter jusqu'au navigateur
  if (res.ok) await signOut({ redirectTo: "/login?changed=1" });
  return res;
}

async function me() {
  const user = await sessionUser();
  if (!user) throw new AccessDenied("Session expirée");
  return user;
}

export async function passkeyRegistration() {
  return runAction("passkeyRegistration", async () => {
    const user = await me();
    if ((await prisma.passkey.count({ where: { userId: user.id } })) >= MAX_PASSKEYS) {
      throw new BusinessError(`${MAX_PASSKEYS} appareils au maximum. Retirez-en un d'abord.`);
    }
    return registrationOptions(user);
  });
}

export async function addPasskey(response: RegistrationResponseJSON, name: string) {
  return runAction("addPasskey", async () => {
    const user = await me();
    const label = z.string().trim().min(1, "Nom de l'appareil requis").max(60).parse(name);
    const pk = await saveRegistration(user.id, response, label);
    if (!pk)
      throw new BusinessError("Enregistrement refusé : délai dépassé ou appareil non vérifié. Réessayez.");
    await logEvent(prisma, user.id, "user", user.id, "passkey_added", label);
    revalidatePath("/account");
  });
}

export async function removePasskey(id: string) {
  return runAction("removePasskey", async () => {
    const user = await me();
    const { count } = await prisma.passkey.deleteMany({ where: { id, userId: user.id } });
    if (!count) throw new BusinessError("Appareil introuvable.");
    await logEvent(prisma, user.id, "user", user.id, "passkey_removed", id.slice(0, 12));
    revalidatePath("/account");
  });
}
