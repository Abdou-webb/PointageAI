"use server";

import { randomInt } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logEvent, prisma, writeAudit, type Tx } from "@pointage/db";
import { ROLES } from "@pointage/shared";
import { BusinessError, runAction } from "@/lib/action";
import { requirePermission } from "@/lib/session";

const accountSchema = z.object({
  name: z.string().trim().min(2, "Nom trop court").max(120),
  email: z.string().trim().toLowerCase().email("E-mail invalide").max(200),
  role: z.enum(ROLES),
  siteIds: z.array(z.string()).max(50).default([]),
});
const updateSchema = accountSchema.extend({ active: z.boolean() });

export type AccountInput = z.input<typeof accountSchema>;

// sans 0/O ni 1/l/I : le mot de passe provisoire est souvent dicté ou recopié à la main
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function temporaryPassword(): string {
  let out = "";
  for (let i = 0; i < 12; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return /\d/.test(out) && /[a-zA-Z]/.test(out) ? out : temporaryPassword();
}

/** Le pointeur est rattaché à ses chantiers ; les autres profils voient tous les sites. */
async function checkSites(role: string, siteIds: string[]) {
  if (role !== "POINTEUR") return [];
  if (siteIds.length === 0) throw new BusinessError("Un pointeur doit être rattaché à au moins un site.");
  const found = await prisma.site.count({ where: { id: { in: siteIds } } });
  if (found !== new Set(siteIds).size) throw new BusinessError("Site inconnu.");
  return [...new Set(siteIds)];
}

async function otherActiveAdmins(tx: Tx, exceptId: string) {
  return tx.user.count({ where: { role: "ADMIN", active: true, id: { not: exceptId } } });
}

export async function createAccount(input: AccountInput) {
  return runAction("createAccount", async () => {
    const admin = await requirePermission("user:manage");
    const v = accountSchema.parse(input);
    const siteIds = await checkSites(v.role, v.siteIds);
    if (await prisma.user.findUnique({ where: { email: v.email } })) {
      throw new BusinessError("Un compte existe déjà avec cet e-mail.");
    }

    const password = temporaryPassword();
    const passwordHash = await hash(password);
    const id = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name: v.name, email: v.email, role: v.role, siteIds, passwordHash, mustChangePassword: true },
      });
      await logEvent(tx, admin.id, "user", user.id, "created", { email: v.email, role: v.role, siteIds });
      return user.id;
    });
    revalidatePath("/settings/users");
    // affiché une seule fois à l'administrateur, jamais stocké en clair
    return { id, password };
  });
}

export async function updateAccount(id: string, input: z.input<typeof updateSchema>) {
  return runAction("updateAccount", async () => {
    const admin = await requirePermission("user:manage");
    const v = updateSchema.parse(input);
    const siteIds = await checkSites(v.role, v.siteIds);

    await prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id } });
      if (!before) throw new BusinessError("Compte introuvable.");
      const losesAdmin = before.role === "ADMIN" && before.active && (v.role !== "ADMIN" || !v.active);
      if (losesAdmin && id === admin.id) {
        throw new BusinessError("Vous ne pouvez pas retirer votre propre accès administrateur.");
      }
      if (losesAdmin && (await otherActiveAdmins(tx, id)) === 0) {
        throw new BusinessError("Il doit rester au moins un administrateur actif.");
      }
      if (v.email !== before.email && (await tx.user.findUnique({ where: { email: v.email } }))) {
        throw new BusinessError("Un compte existe déjà avec cet e-mail.");
      }

      const after = { name: v.name, email: v.email, role: v.role, siteIds, active: v.active };
      // profil, sites, identifiant ou désactivation : les sessions ouvertes sont coupées
      const accessChanged =
        before.role !== v.role ||
        before.email !== v.email ||
        before.active !== v.active ||
        [...before.siteIds].sort().join() !== [...siteIds].sort().join();

      await tx.user.update({
        where: { id },
        data: { ...after, ...(accessChanged ? { sessionsValidFrom: new Date() } : {}) },
      });
      await writeAudit(tx, {
        userId: admin.id,
        entity: "user",
        entityId: id,
        before: {
          name: before.name,
          email: before.email,
          role: before.role,
          siteIds: before.siteIds,
          active: before.active,
        },
        after,
      });
    });
    revalidatePath("/settings/users");
    revalidatePath(`/settings/users/${id}`);
  });
}

export async function resetAccountPassword(id: string) {
  return runAction("resetAccountPassword", async () => {
    const admin = await requirePermission("user:manage");
    if (id === admin.id) throw new BusinessError("Changez votre propre mot de passe depuis « Mon compte ».");
    const password = temporaryPassword();
    const passwordHash = await hash(password);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          passwordHash,
          mustChangePassword: true,
          sessionsValidFrom: new Date(),
          failedLogins: 0,
          lockedUntil: null,
        },
      });
      await logEvent(tx, admin.id, "user", id, "password_reset", "mot de passe provisoire");
    });
    revalidatePath(`/settings/users/${id}`);
    return { password };
  });
}

/** Téléphone perdu ou changé : retire ses clés d'accès et coupe les sessions ouvertes. */
export async function removeAccountPasskeys(id: string) {
  return runAction("removeAccountPasskeys", async () => {
    const admin = await requirePermission("user:manage");
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.passkey.deleteMany({ where: { userId: id } });
      if (!count) throw new BusinessError("Aucun appareil enregistré pour ce compte.");
      await tx.user.update({ where: { id }, data: { sessionsValidFrom: new Date() } });
      await logEvent(tx, admin.id, "user", id, "passkeys_removed", count, "retrait par l'administrateur");
    });
    revalidatePath(`/settings/users/${id}`);
  });
}

export async function unlockAccount(id: string) {
  return runAction("unlockAccount", async () => {
    const admin = await requirePermission("user:manage");
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { lockedUntil: null, failedLogins: 0 } });
      await logEvent(tx, admin.id, "user", id, "locked_until", null, "déblocage manuel");
    });
    revalidatePath("/settings/users");
    revalidatePath(`/settings/users/${id}`);
  });
}
