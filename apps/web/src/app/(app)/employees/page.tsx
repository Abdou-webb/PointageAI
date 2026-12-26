import { Plus } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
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
  const t = await getTranslations("employees");
  const tc = await getTranslations("common");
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
      <PageHeader title={t("title")}>
        <span className="text-sm text-slate-500">{t("count", { n: total })}</span>
        <Link href="/employees/new" className={buttonVariants({ size: "sm" })}>
          <Plus /> {t("new")}
        </Link>
      </PageHeader>

      <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_auto]">
        <form className="flex flex-wrap gap-2">
          <Input name="q" placeholder={t("search")} defaultValue={sp.q} className="w-60" />
          <Select name="site" defaultValue={sp.site ?? ""} className="w-48">
            <option value="">{tc("allSites")}</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1 text-sm text-slate-600">
            <input type="checkbox" name="inactive" value="1" defaultChecked={!!sp.inactive} />{" "}
            {t("withInactive")}
          </label>
          <Button type="submit" variant="outline">
            {tc("filter")}
          </Button>
        </form>
        <ImportForm />
      </div>

      <Card>
        <Table>
          <thead>
            <tr>
              <Th>{tc("matricule")}</Th>
              <Th>{tc("name")}</Th>
              <Th>{t("cin")}</Th>
              <Th>{t("cnss")}</Th>
              <Th>{tc("site")}</Th>
              <Th>{t("contract")}</Th>
              <Th>{t("rate")}</Th>
              <Th>{tc("active")}</Th>
            </tr>
          </thead>
          <tbody>
            {employees.length === 0 && <EmptyRow cols={8}>{t("empty")}</EmptyRow>}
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
