import "server-only";
import type { Session } from "next-auth";
import { redirect } from "next/navigation";
import { cache } from "react";
import { prisma } from "@pointage/db";
import { can, SITE_SCOPED_ROLES, type Permission } from "@pointage/shared";
import { auth } from "@/auth";

export class AccessDenied extends Error {
  constructor(message = "Accès refusé") {
    super(message);
  }
}

export type SessionUser = Session["user"];

/**
 * Session vérifiée contre la base à chaque requête : un compte désactivé, ou dont le mot
 * de passe, le profil ou les sites ont changé depuis la connexion, perd l'accès tout de suite
 * au lieu d'attendre la fin du jeton (8 h). Profil et sites viennent de la base, pas du jeton.
 */
export const sessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth();
  if (!session?.user?.id) return null;
  const db = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { active: true, role: true, siteIds: true, name: true, email: true, sessionsValidFrom: true },
  });
  if (!db?.active || db.sessionsValidFrom.getTime() > session.user.since) return null;
  return { ...session.user, role: db.role, siteIds: db.siteIds, name: db.name, email: db.email };
});

/** Pour les pages : redirige vers /login si besoin. */
export async function currentUser(): Promise<SessionUser> {
  const user = await sessionUser();
  if (!user) redirect("/login?expired=1");
  return user;
}

/**
 * Pour les Server Actions et Route Handlers : le middleware ne suffit pas,
 * chaque mutation revérifie le rôle côté serveur.
 */
export async function requirePermission(perm: Permission): Promise<SessionUser> {
  const user = await sessionUser();
  if (!user) throw new AccessDenied("Session expirée");
  if (!can(user.role, perm)) throw new AccessDenied();
  return user;
}

/** Filtre Prisma sur les sites visibles par l'utilisateur. */
export function siteScope(user: SessionUser): { siteId?: { in: string[] } } {
  return SITE_SCOPED_ROLES.includes(user.role) ? { siteId: { in: user.siteIds } } : {};
}

export function canSeeSite(user: SessionUser, siteId: string) {
  return !SITE_SCOPED_ROLES.includes(user.role) || user.siteIds.includes(siteId);
}
