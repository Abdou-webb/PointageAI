"use server";

import { z } from "zod";
import { logEvent, prisma } from "@pointage/db";
import { BusinessError, runAction } from "@/lib/action";
import { askAgent, type AgentAnswer } from "@/lib/assistant/agent";
import { AssistantUnavailable, assistantConfigured, assistantModel } from "@/lib/assistant/qwen";
import { requirePermission } from "@/lib/session";

const inputSchema = z.object({
  question: z.string().trim().min(2, "Question trop courte").max(500, "500 caractères au plus"),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) }))
    .max(12)
    .default([]),
});

// garde-fou de coût : l'API est facturée à l'usage
const PER_HOUR = 40;
const recent = new Map<string, number[]>();

function throttle(userId: string) {
  const now = Date.now();
  const list = (recent.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (list.length >= PER_HOUR) throw new BusinessError("Limite de 40 questions par heure atteinte.");
  list.push(now);
  recent.set(userId, list);
}

export async function askAssistant(input: z.input<typeof inputSchema>) {
  return runAction<Omit<AgentAnswer, "sentQuestion">>("askAssistant", async () => {
    const user = await requirePermission("assistant:use");
    if (!assistantConfigured()) throw new BusinessError("Assistant non configuré (QWEN_API_KEY manquante).");
    const { question, history } = inputSchema.parse(input);
    throttle(user.id);

    try {
      const { sentQuestion, ...answer } = await askAgent(user, history, question);
      // trace de ce qui est parti chez le fournisseur : la question pseudonymisée
      await prisma.$transaction((tx) =>
        logEvent(tx, user.id, "assistant", user.id, "question", sentQuestion, `modèle ${assistantModel()}`),
      );
      return answer;
    } catch (e) {
      if (e instanceof AssistantUnavailable) throw new BusinessError(e.message);
      throw e;
    }
  });
}
