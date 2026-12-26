import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { buttonVariants } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDateTime } from "@/lib/utils";
import { AccountState } from "./account-state";

export const metadata = { title: "Comptes" };

export default async function UsersPage() {
  const t = await getTranslations("users");
  const tr = await getTranslations("roles");
  const tc = await getTranslations("common");
  const me = await currentUser();
  const [users, sites] = await Promise.all([
    prisma.user.findMany({ orderBy: [{ active: "desc" }, { role: "asc" }, { name: "asc" }] }),
    prisma.site.findMany({ select: { id: true, name: true } }),
  ]);
  const siteName = new Map(sites.map((s) => [s.id, s.name]));

  return (
    <>
      <PageHeader title={t("title")} description={t("description")}>
        <Link href="/settings/users/new" className={buttonVariants({ size: "sm" })}>
          {t("new")}
        </Link>
      </PageHeader>
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>{tc("name")}</Th>
              <Th>{tc("email")}</Th>
              <Th>{t("role")}</Th>
              <Th>{t("sites")}</Th>
              <Th>{t("state")}</Th>
              <Th>{t("lastLogin")}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {users.length === 0 && <EmptyRow cols={7}>{t("none")}</EmptyRow>}
            {users.map((u) => (
              <tr key={u.id} className={u.active ? "" : "text-slate-400"}>
                <Td className="font-medium">
                  {u.name ?? "—"}
                  {u.id === me.id && (
                    <span className="ms-2 text-xs font-normal text-slate-400">{t("you")}</span>
                  )}
                </Td>
                <Td>{u.email}</Td>
                <Td>{tr(u.role)}</Td>
                <Td className="max-w-56 truncate text-sm">
                  {u.role === "POINTEUR"
                    ? u.siteIds.map((id) => siteName.get(id) ?? "?").join(", ")
                    : t("allSites")}
                </Td>
                <Td>
                  <AccountState active={u.active} lockedUntil={u.lockedUntil} />
                  {u.mustChangePassword && u.active && (
                    <span className="ms-2 text-xs text-amber-700">{t("temporary")}</span>
                  )}
                </Td>
                <Td className="tabular text-sm">{u.lastLoginAt ? frDateTime(u.lastLoginAt) : tc("never")}</Td>
                <Td className="text-end">
                  <Link href={`/settings/users/${u.id}`} className="text-sm text-brand-600 hover:underline">
                    {tc("edit")}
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
