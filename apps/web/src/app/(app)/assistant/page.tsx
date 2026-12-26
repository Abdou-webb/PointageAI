import { getTranslations } from "next-intl/server";
import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { assistantConfigured, assistantModel, assistantProvider } from "@/lib/assistant/qwen";
import { currentUser } from "@/lib/session";
import { AssistantChat } from "./assistant-chat";

export const metadata = { title: "Assistant IA" };

export default async function AssistantPage() {
  const t = await getTranslations("assistant");
  await currentUser();
  const ready = assistantConfigured();

  return (
    <>
      <PageHeader title={t("title")} description={t("description", { model: assistantModel() })} />
      {ready ? (
        <AssistantChat provider={assistantProvider()} />
      ) : (
        <Card className="max-w-2xl">
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p className="font-medium text-slate-900">{t("notConfigured")}</p>
            <p>{t("setup")}</p>
          </CardContent>
        </Card>
      )}
    </>
  );
}
