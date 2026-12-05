import { prisma } from "@pointage/db";
import { PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { UserForm } from "../user-form";

export const metadata = { title: "Nouveau compte" };

export default async function NewUserPage() {
  await currentUser();
  const sites = await prisma.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <>
      <PageHeader title="Nouveau compte" />
      <UserForm sites={sites} />
    </>
  );
}
