import Link from "next/link";
import { prisma, type Prisma } from "@pointage/db";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDateTime } from "@/lib/utils";

export const metadata = { title: "Journal d'audit" };

const ENTITIES = [
  "timesheet_entry",
  "document",
  "pay_period",
  "export",
  "employee",
  "sheet_template",
  "setting",
  "holiday",
  "site",
  "user",
  "assistant",
];

// minutes stockées en base -> lisible dans le journal
function display(field: string, v: string | null) {
  if (v == null) return <span className="text-slate-300">∅</span>;
  if ((field === "timeIn" || field === "timeOut") && /^\d+$/.test(v)) {
    const n = Number(v);
    return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  }
  return v.length > 80 ? `${v.slice(0, 80)}…` : v;
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string; id?: string; user?: string; before?: string }>;
}) {
  await currentUser();
  const sp = await searchParams;
  const where: Prisma.AuditLogWhereInput = {
    ...(sp.entity ? { entity: sp.entity } : {}),
    ...(sp.id ? { entityId: sp.id } : {}),
    ...(sp.user ? { userId: sp.user } : {}),
    ...(sp.before ? { id: { lt: BigInt(sp.before) } } : {}),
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
  const last = rows.at(-1);

  return (
    <>
      <PageHeader title="Journal d'audit" />
      <form className="mb-4 flex flex-wrap gap-2">
        <Select name="entity" defaultValue={sp.entity ?? ""} className="w-48">
          <option value="">Toutes les entités</option>
          {ENTITIES.map((e) => (
            <option key={e}>{e}</option>
          ))}
        </Select>
        <Select name="user" defaultValue={sp.user ?? ""} className="w-56">
          <option value="">Tous les utilisateurs</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.email}
            </option>
          ))}
        </Select>
        <Input name="id" placeholder="Identifiant" defaultValue={sp.id} className="w-56" />
        <Button variant="outline" type="submit">
          Filtrer
        </Button>
      </form>
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>Quand</Th>
              <Th>Qui</Th>
              <Th>Entité</Th>
              <Th>Champ</Th>
              <Th>Avant</Th>
              <Th>Après</Th>
              <Th>Motif</Th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={7}>Aucune entrée.</EmptyRow>}
            {rows.map((r) => (
              <tr key={r.id.toString()}>
                <Td className="whitespace-nowrap text-xs tabular">{frDateTime(r.at)}</Td>
                <Td className="text-xs">
                  {r.user?.name ?? r.user?.email ?? <span className="text-slate-400">système</span>}
                </Td>
                <Td className="text-xs">
                  <Link
                    className="text-brand-600 hover:underline"
                    href={{ query: { entity: r.entity, id: r.entityId } }}
                  >
                    {r.entity}
                  </Link>
                  <span className="block font-mono text-[10px] text-slate-400">{r.entityId}</span>
                </Td>
                <Td className="text-xs font-medium">{r.field}</Td>
                <Td className="max-w-48 truncate text-xs text-red-700">{display(r.field, r.oldValue)}</Td>
                <Td className="max-w-48 truncate text-xs text-emerald-700">{display(r.field, r.newValue)}</Td>
                <Td className="text-xs">{r.reason}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      {rows.length === 200 && last && (
        <div className="mt-3 text-end text-sm">
          <Link className="text-brand-600" href={{ query: { ...sp, before: last.id.toString() } }}>
            Plus anciens →
          </Link>
        </div>
      )}
    </>
  );
}
