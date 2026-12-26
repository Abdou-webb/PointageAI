import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { scanLayoutSchema, weeklyStandardLayout } from "@pointage/shared";
import { PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { TemplateEditor } from "./template-editor";

export const metadata = { title: "Modèle de fiche" };

export default async function TemplateEditPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations("templates");
  await currentUser();
  const { id } = await params;
  if (id === "new") {
    return (
      <>
        <PageHeader title={t("newTitle")} />
        <TemplateEditor id={null} name="" initial={weeklyStandardLayout(20)} />
      </>
    );
  }
  const tpl = await prisma.sheetTemplate.findUnique({ where: { id } });
  if (!tpl || tpl.kind !== "SCAN") notFound();
  const layout = scanLayoutSchema.safeParse(tpl.layout);
  return (
    <>
      <PageHeader title={t("oneTitle", { name: tpl.name })} />
      <TemplateEditor
        id={tpl.id}
        name={tpl.name}
        initial={layout.success ? layout.data : weeklyStandardLayout(20)}
      />
    </>
  );
}
