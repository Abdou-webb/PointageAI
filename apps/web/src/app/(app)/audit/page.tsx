import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { prisma, type Prisma } from "@pointage/db";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { AUDIT_ENTITIES, auditView } from "@/lib/audit-view";
import { currentUser } from "@/lib/session";
import { frDateTime } from "@/lib/utils";

export const metadata = { title: "Journal d'audit" };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string; id?: string; user?: string; before?: string }>;
}) {
  await currentUser();
  const sp = await searchParams;
  const [t, tc, status, roles, rules] = await Promise.all([
    getTranslations("audit"),
    getTranslations("common"),
    getTranslations("status"),
    getTranslations("roles"),
    getTranslations("rules"),
  ]);
  const where: Prisma.AuditLogWhereInput = {
    ...(sp.entity ? { entity: sp.entity } : {}),
    ...(sp.id ? { entityId: sp.id } : {}),
    ...(sp.user ? { userId: sp.user } : {}),
    ...(/^\d+$/.test(sp.before ?? "") ? { id: { lt: BigInt(sp.before!) } } : {}),
  };
  const [rows, users] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { id: "desc" },
      take: 200,
      include: { user: { select: { email: true, name: true } } },
    }),
    prisma.user.findMany({ select: { id: true, email: true }, orderBy: { email: "asc" } }),
  ]);
  const view = await auditView(rows, { audit: t, status, roles, rules });
  const last = rows.at(-1);

  return (
    <>
      <PageHeader title={t("title")} />
      {/* une clé par filtre : les listes reprennent la valeur de l'adresse en quittant un historique */}
      <form key={`${sp.entity}-${sp.user}-${sp.id}`} className="mb-4 flex flex-wrap gap-2">
        <Select name="entity" aria-label={t("what")} defaultValue={sp.entity ?? ""} className="w-48">
          <option value="">{t("allEntities")}</option>
          {AUDIT_ENTITIES.map((e) => (
            <option key={e} value={e}>
              {view.entity(e)}
            </option>
          ))}
        </Select>
        <Select name="user" aria-label={t("who")} defaultValue={sp.user ?? ""} className="w-56">
          <option value="">{t("allUsers")}</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.email}
            </option>
          ))}
        </Select>
        <Button variant="outline" type="submit">
          {tc("filter")}
        </Button>
      </form>
      {sp.id && (
        <p className="mb-4 text-sm text-slate-600">
          {t("one")} ·{" "}
          <Link className="text-brand-600 hover:underline" href="/audit">
            {t("clear")}
          </Link>
        </p>
      )}
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>{t("when")}</Th>
              <Th>{t("who")}</Th>
              <Th>{t("what")}</Th>
              <Th>{t("field")}</Th>
              <Th>{t("before")}</Th>
              <Th>{t("after")}</Th>
              <Th>{t("reason")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={7}>{t("none")}</EmptyRow>}
            {rows.map((r) => {
              const before = view.value(r.field, r.oldValue);
              const after = view.value(r.field, r.newValue);
              const name = view.name(r);
              return (
                <tr key={r.id.toString()}>
                  <Td className="whitespace-nowrap text-xs tabular">{frDateTime(r.at)}</Td>
                  <Td className="text-xs">{r.user?.name ?? r.user?.email ?? t("system")}</Td>
                  <Td className="text-xs md:max-w-64">
                    <span>
                      {name && <span className="block text-slate-500">{view.entity(r.entity)}</span>}
                      <Link
                        className="break-words text-brand-600 hover:underline"
                        href={{ query: { entity: r.entity, id: r.entityId } }}
                      >
                        {name ?? view.entity(r.entity)}
                      </Link>
                    </span>
                  </Td>
                  <Td className="text-xs font-medium">{view.field(r.field)}</Td>
                  <Td className="text-xs text-red-700 md:max-w-48 md:truncate" title={before ?? undefined}>
                    {before}
                  </Td>
                  <Td className="text-xs text-emerald-700 md:max-w-48 md:truncate" title={after ?? undefined}>
                    {after}
                  </Td>
                  <Td className="text-xs">{r.reason}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      {rows.length === 200 && last && (
        <div className="mt-3 text-end text-sm">
          <Link className="text-brand-600" href={{ query: { ...sp, before: last.id.toString() } }}>
            {t("older")}
          </Link>
        </div>
      )}
    </>
  );
}
