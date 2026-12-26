import { Plus } from "lucide-react";
import Link from "next/link";
import { prisma, type Prisma } from "@pointage/db";
import { Card, PageHeader } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { ActiveToggle, ImportForm } from "./import-form";

export const metadata = { title: "Employés" };

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; site?: string; inactive?: string }>;
}) {
  await currentUser();
  const sp = await searchParams;
  const where: Prisma.EmployeeWhereInput = {
    ...(sp.inactive ? {} : { active: true }),
    ...(sp.site ? { siteId: sp.site } : {}),
    ...(sp.q
      ? {
          OR: [
            { matricule: { contains: sp.q, mode: "insensitive" } },
            { fullName: { contains: sp.q, mode: "insensitive" } },
            { cin: { contains: sp.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [employees, sites, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: { matricule: "asc" },
      take: 300,
      include: { site: { select: { name: true } } },
    }),
    prisma.site.findMany({ orderBy: { name: "asc" } }),
    prisma.employee.count({ where }),
  ]);

  return (
    <>
      <PageHeader title="Référentiel employés">
        <span className="text-sm text-slate-500">{total} employé(s)</span>
        <Link href="/employees/new" className={buttonVariants({ size: "sm" })}>
          <Plus /> Nouvel employé
        </Link>
      </PageHeader>

      <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_auto]">
        <form className="flex flex-wrap gap-2">
          <Input name="q" placeholder="Matricule, nom, CIN…" defaultValue={sp.q} className="w-60" />
          <Select name="site" defaultValue={sp.site ?? ""} className="w-48">
            <option value="">Tous les sites</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1 text-sm text-slate-600">
            <input type="checkbox" name="inactive" value="1" defaultChecked={!!sp.inactive} /> inclure les
            inactifs
          </label>
          <Button type="submit" variant="outline">
            Filtrer
          </Button>
        </form>
        <ImportForm />
      </div>

      <Card>
        <Table>
          <thead>
            <tr>
              <Th>Matricule</Th>
              <Th>Nom</Th>
              <Th>CIN</Th>
              <Th>CNSS</Th>
              <Th>Site</Th>
              <Th>Contrat</Th>
              <Th>Taux horaire</Th>
              <Th>Actif</Th>
            </tr>
          </thead>
          <tbody>
            {employees.length === 0 && (
              <EmptyRow cols={8}>
                Aucun employé. Ajoutez-en un, ou importez le référentiel au format CSV.
              </EmptyRow>
            )}
            {employees.map((e) => (
              <tr key={e.id} className={e.active ? "" : "opacity-50"}>
                <Td className="font-mono text-xs">{e.matricule}</Td>
                <Td>
                  <Link className="text-brand-600 hover:underline" href={`/employees/${e.id}`}>
                    {e.fullName}
                  </Link>
                </Td>
                <Td className="text-xs">{e.cin}</Td>
                <Td className="text-xs">{e.cnss}</Td>
                <Td>{e.site.name}</Td>
                <Td className="text-xs">{e.contractType}</Td>
                <Td className="tabular text-xs">
                  {e.hourlyRate ? `${e.hourlyRate.toFixed(2).replace(".", ",")} DH` : ""}
                </Td>
                <Td>
                  <ActiveToggle id={e.id} active={e.active} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
