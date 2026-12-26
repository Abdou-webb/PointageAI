import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { UserForm } from "../user-form";

export const metadata = { title: "Nouveau compte" };

export default async function NewUserPage() {
  const t = await getTranslations("users");
  await currentUser();
  const sites = await prisma.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader title={t("new")} />
      <UserForm sites={sites} />
    </>
  );
}
