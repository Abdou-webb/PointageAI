import { Card, CardContent, PageHeader } from "@/components/ui/card";
import { assistantConfigured, assistantModel, assistantProvider } from "@/lib/assistant/qwen";
import { currentUser } from "@/lib/session";
import { AssistantChat } from "./assistant-chat";

export const metadata = { title: "Assistant IA" };

export default async function AssistantPage() {
  await currentUser();
  const ready = assistantConfigured();

  return (
    <>
      <PageHeader
        title="Assistant IA"
        description={`Questions sur les pointages : situation des employés, congés, absences, productivité. Modèle ${assistantModel()}.`}
      />
      {ready ? (
        <AssistantChat provider={assistantProvider()} />
      ) : (
        <Card className="max-w-2xl">
          <CardContent className="space-y-2 text-sm text-slate-600">
            <p className="font-medium text-slate-900">Assistant non configuré</p>
            <p>
              Renseigner <code className="rounded bg-slate-100 px-1">QWEN_API_KEY</code> dans le fichier{" "}
              <code className="rounded bg-slate-100 px-1">.env</code> (clé Groq ou Alibaba Cloud), puis
              redémarrer l&apos;application. Voir le README, section « Assistant IA ».
            </p>
          </CardContent>
        </Card>
      )}
    </>
  );
}
