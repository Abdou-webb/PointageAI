import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { EmployeeForm } from "../employee-form";

export const metadata = { title: "Nouvel employé" };

export default async function NewEmployeePage() {
  const t = await getTranslations("employees");
  await currentUser();
  const sites = await prisma.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader title={t("new")} description={t("newHelp")} />
      <Card className="max-w-2xl">
        <CardContent>
          <EmployeeForm sites={sites} />
        </CardContent>
      </Card>
    </>
  );
}
