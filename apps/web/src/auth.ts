import { verify } from "@node-rs/argon2";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { logEvent, prisma } from "@pointage/db";
import { LOCK_MINUTES, MAX_FAILED_LOGINS } from "@pointage/shared";
import { authConfig } from "./auth.config";
import { logger } from "./lib/logger";
import { verifyAssertion } from "./lib/passkeys";

const credentialsSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

// hash factice : même temps de réponse que l'utilisateur existe ou non
const DUMMY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$aenefE8OnRwDvEfseaNRJA$xgy/OW+b3IVhHhnf9kSay6OQL9QOcYykDkDB1waFHaM";

/** Compte bloqué : le code remonte jusqu'au formulaire pour afficher le bon message. */
export class AccountLocked extends CredentialsSignin {
  code = "locked";
}

/** Mot de passe correct, il reste à présenter la clé d'accès du téléphone. */
export class PasskeyRequired extends CredentialsSignin {
  code = "passkey_required";
}

/** Connexion sans mot de passe réservée aux pointeurs. */
export class PasskeyNotEnough extends CredentialsSignin {
  code = "passkey_role";
}

// RH et Admin : la clé d'accès s'ajoute au mot de passe dès qu'ils en ont enregistré une
const SECOND_FACTOR_ROLES = ["ADMIN", "RH"];

type DbUser = NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>;

async function openSession(user: DbUser, method: "password" | "passkey" | "password+passkey") {
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null },
    });
    await logEvent(tx, user.id, "user", user.id, "login", method);
  });
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    siteIds: user.siteIds,
    mustChangePassword: user.mustChangePassword,
  };
}

/** Pointeur : Face ID ou empreinte, sans e-mail ni mot de passe. */
async function passkeyOnly(assertion: string) {
  const user = await verifyAssertion(assertion);
  if (!user || !user.active) throw new CredentialsSignin();
  if (user.lockedUntil && user.lockedUntil > new Date()) throw new AccountLocked();
  if (SECOND_FACTOR_ROLES.includes(user.role)) throw new PasskeyNotEnough();
  return openSession(user, "passkey");
}

async function registerFailure(userId: string, email: string) {
  const { failedLogins } = await prisma.user.update({
    where: { id: userId },
    data: { failedLogins: { increment: 1 } },
    select: { failedLogins: true },
  });
  if (failedLogins < MAX_FAILED_LOGINS) return false;

  const until = new Date(Date.now() + LOCK_MINUTES * 60_000);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { lockedUntil: until, failedLogins: 0 } });
    await logEvent(
      tx,
      null,
      "user",
      userId,
      "locked_until",
      until,
      `${MAX_FAILED_LOGINS} échecs de connexion`,
    );
  });
  logger.warn({ email, until }, "compte bloqué après échecs répétés");
  return true;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, password: {}, assertion: {} },
      async authorize(raw) {
        const assertion = typeof raw.assertion === "string" && raw.assertion ? raw.assertion : null;
        if (assertion && !raw.email) return passkeyOnly(assertion);

        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) throw new CredentialsSignin();
        const email = parsed.data.email.toLowerCase();

        const user = await prisma.user.findUnique({ where: { email } });
        // vérification faite même si le compte est bloqué : pas d'écart de temps exploitable
        const ok = await verify(user?.passwordHash ?? DUMMY_HASH, parsed.data.password).catch(() => false);

        if (user?.lockedUntil && user.lockedUntil > new Date()) {
          logger.warn({ email }, "tentative sur un compte bloqué");
          throw new AccountLocked();
        }
        if (!user || !user.active || !ok) {
          logger.warn({ email }, "échec de connexion");
          if (user?.active && (await registerFailure(user.id, email))) throw new AccountLocked();
          throw new CredentialsSignin();
        }

        if (
          SECOND_FACTOR_ROLES.includes(user.role) &&
          (await prisma.passkey.count({ where: { userId: user.id } }))
        ) {
          if (!assertion) throw new PasskeyRequired();
          if (!(await verifyAssertion(assertion, user.id))) {
            logger.warn({ email }, "second facteur refusé");
            if (await registerFailure(user.id, email)) throw new AccountLocked();
            throw new CredentialsSignin();
          }
        }
        return openSession(user, assertion ? "password+passkey" : "password");
      },
    }),
  ],
});
