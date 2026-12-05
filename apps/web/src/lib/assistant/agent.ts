import "server-only";
import { prisma } from "@pointage/db";
import { createPseudonymizer } from "@pointage/shared";
import { logger } from "@/lib/logger";
import type { SessionUser } from "@/lib/session";
import { siteScope } from "@/lib/session";
import { chat, type ChatMessage } from "./qwen";
import { runTool, TOOL_SPECS, type ResultBlock } from "./tools";

const MAX_STEPS = 4;

export interface Turn {
  role: "user" | "assistant";
  content: string;
}

export interface AgentAnswer {
  answer: string;
  blocks: ResultBlock[];
  /** question telle qu'envoyée au modèle, pour le journal d'audit */
  sentQuestion: string;
}

function todayCasablanca() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca" }).format(new Date());
}

function systemPrompt(today: string, sites: string[]) {
  return [
    "Tu es l'assistant RH de PointageAI, une application de pointage d'une entreprise marocaine.",
    `Date du jour : ${today}. Sites : ${sites.join(", ")}.`,
    "Les employés sont désignés uniquement par leur matricule (ex. S3001). Tu ne connais pas leurs noms : n'en invente jamais.",
    "Pour toute donnée (statut, congé, heures, absences), appelle un outil. N'invente aucun chiffre et ne calcule rien de toi-même : reprends ceux des outils.",
    "« Aujourd'hui », « cette semaine », « ce mois » se calculent à partir de la date du jour. Semaine = lundi à dimanche.",
    "Réponds dans la langue de la question (français ou arabe), en 2 à 5 phrases, en citant les matricules et les chiffres clés.",
    "Les tableaux détaillés sont affichés à l'utilisateur sous ta réponse : ne les recopie pas.",
    "Si une analyse s'appuie sur des lignes non validées, dis que les chiffres sont provisoires.",
    "Tu ne traites que les pointages, absences et heures des employés. Pour toute autre demande, dis-le poliment.",
  ].join("\n");
}

export async function askAgent(user: SessionUser, history: Turn[], question: string): Promise<AgentAnswer> {
  const scope = siteScope(user);
  const [people, sites] = await Promise.all([
    prisma.employee.findMany({
      where: scope.siteId ? { siteId: scope.siteId } : {},
      select: { matricule: true, fullName: true },
    }),
    prisma.site.findMany({ where: scope.siteId ? { id: scope.siteId } : {}, select: { name: true } }),
  ]);
  const pseudo = createPseudonymizer(people);
  const today = todayCasablanca();

  // l'historique repasse par la pseudonymisation : les réponses affichées contiennent des noms
  const sentQuestion = pseudo.hide(question);
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: systemPrompt(
        today,
        sites.map((s) => s.name),
      ),
    },
    ...history.slice(-6).map((t) => ({ role: t.role, content: pseudo.hide(t.content) })),
    { role: "user", content: sentQuestion },
  ];

  const blocks: ResultBlock[] = [];
  for (let step = 0; step < MAX_STEPS; step++) {
    const { message } = await chat(messages, TOOL_SPECS);
    const calls = message.tool_calls ?? [];
    if (calls.length === 0) {
      // au cas où le fournisseur laisserait passer la réflexion du modèle
      const text = (message.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      return {
        answer: pseudo.reveal(text) || "Je n'ai pas de réponse.",
        blocks,
        sentQuestion,
      };
    }

    messages.push({ role: "assistant", content: message.content ?? "", tool_calls: calls });
    for (const call of calls) {
      let content: string;
      try {
        const args = JSON.parse(call.function.arguments || "{}");
        const out = await runTool(call.function.name, args, user, today);
        blocks.push(out.block);
        content = JSON.stringify(out.forModel);
      } catch (e) {
        // erreur renvoyée au modèle : il peut corriger ses arguments au tour suivant
        logger.warn(
          { tool: call.function.name, err: (e as Error).message },
          "outil de l'assistant en erreur",
        );
        content = JSON.stringify({ erreur: (e as Error).message.slice(0, 300) });
      }
      messages.push({ role: "tool", tool_call_id: call.id, content });
    }
  }
  return {
    answer:
      "La question demande trop d'étapes. Reformulez-la plus simplement, par exemple une période et un site.",
    blocks,
    sentQuestion,
  };
}
