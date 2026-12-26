import { notFound } from "next/navigation";
import { prisma } from "@pointage/db";
import { ROLE_LABELS } from "@pointage/shared";
import { PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { frDateTime } from "@/lib/utils";
import { AccountState } from "../account-state";
import { AccountTools, UserForm } from "../user-form";

export const metadata = { title: "Compte" };

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  const { id } = await params;
  const [user, sites, passkeys] = await Promise.all([
    prisma.user.findUnique({ where: { id } }),
    prisma.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.passkey.count({ where: { userId: id } }),
  ]);
  if (!user) notFound();
  const locked = !!user.lockedUntil && user.lockedUntil > new Date();

  return (
    <>
      <PageHeader
        title={user.name ?? user.email}
        description={`${ROLE_LABELS[user.role]} · dernière connexion : ${user.lastLoginAt ? frDateTime(user.lastLoginAt) : "jamais"}`}
      >
        <AccountState active={user.active} lockedUntil={user.lockedUntil} />
      </PageHeader>
      <div className="space-y-6">
        <UserForm
          sites={sites}
          initial={{
            id: user.id,
            name: user.name ?? "",
            email: user.email,
            role: user.role,
            siteIds: user.siteIds,
            active: user.active,
          }}
        />
        {user.id !== me.id && (
          <AccountTools id={user.id} email={user.email} locked={locked} passkeys={passkeys} />
        )}
      </div>
    </>
  );
}
