"use server";

import { hash, verify } from "@node-rs/argon2";
import { z } from "zod";
import { logEvent, prisma } from "@pointage/db";
import { passwordProblem } from "@pointage/shared";
import { signOut } from "@/auth";
import { BusinessError, runAction } from "@/lib/action";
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
