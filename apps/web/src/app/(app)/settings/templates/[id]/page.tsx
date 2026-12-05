import { notFound } from "next/navigation";
import { prisma } from "@pointage/db";
import { scanLayoutSchema, weeklyStandardLayout } from "@pointage/shared";
import { PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { TemplateEditor } from "./template-editor";

export const metadata = { title: "Modèle de fiche" };

export default async function TemplateEditPage({ params }: { params: Promise<{ id: string }> }) {
  await currentUser();
  const { id } = await params;
  if (id === "new") {
    return (
      <>
        <PageHeader title="Nouveau modèle de fiche" />
        <TemplateEditor id={null} name="" initial={weeklyStandardLayout(20)} />
      </>
    );
  }
  const tpl = await prisma.sheetTemplate.findUnique({ where: { id } });
  if (!tpl || tpl.kind !== "SCAN") notFound();
  const layout = scanLayoutSchema.safeParse(tpl.layout);
  return (
    <>
      <PageHeader title={`Modèle « ${tpl.name} »`} />
      <TemplateEditor
        id={tpl.id}
        name={tpl.name}
        initial={layout.success ? layout.data : weeklyStandardLayout(20)}
      />
    </>
  );
}
