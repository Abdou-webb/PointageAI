import Link from "next/link";
import { prisma } from "@pointage/db";
import { ROLE_LABELS } from "@pointage/shared";
import { buttonVariants } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDateTime } from "@/lib/utils";
import { AccountState } from "./account-state";

export const metadata = { title: "Comptes" };

export default async function UsersPage() {
  const me = await currentUser();
  const [users, sites] = await Promise.all([
    prisma.user.findMany({ orderBy: [{ active: "desc" }, { role: "asc" }, { name: "asc" }] }),
    prisma.site.findMany({ select: { id: true, name: true } }),
  ]);
  const siteName = new Map(sites.map((s) => [s.id, s.name]));

  return (
    <>
      <PageHeader
        title="Comptes"
        description="Trois profils : administrateur, gestionnaire RH et pointeur de chantier."
      >
        <Link href="/settings/users/new" className={buttonVariants({ size: "sm" })}>
          Nouveau compte
        </Link>
      </PageHeader>
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>Nom</Th>
              <Th>E-mail</Th>
              <Th>Profil</Th>
              <Th>Sites</Th>
              <Th>État</Th>
              <Th>Dernière connexion</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {users.length === 0 && <EmptyRow cols={7}>Aucun compte.</EmptyRow>}
            {users.map((u) => (
              <tr key={u.id} className={u.active ? "" : "text-slate-400"}>
                <Td className="font-medium">
                  {u.name ?? "—"}
                  {u.id === me.id && <span className="ms-2 text-xs font-normal text-slate-400">(vous)</span>}
                </Td>
                <Td>{u.email}</Td>
                <Td>{ROLE_LABELS[u.role]}</Td>
                <Td className="max-w-56 truncate text-sm">
                  {u.role === "POINTEUR" ? u.siteIds.map((id) => siteName.get(id) ?? "?").join(", ") : "Tous"}
                </Td>
                <Td>
                  <AccountState active={u.active} lockedUntil={u.lockedUntil} />
                  {u.mustChangePassword && u.active && (
                    <span className="ms-2 text-xs text-amber-700">mot de passe provisoire</span>
                  )}
                </Td>
                <Td className="tabular text-sm">{u.lastLoginAt ? frDateTime(u.lastLoginAt) : "jamais"}</Td>
                <Td className="text-end">
                  <Link href={`/settings/users/${u.id}`} className="text-sm text-brand-600 hover:underline">
                    Modifier
                  </Link>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
