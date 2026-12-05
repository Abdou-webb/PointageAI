import "server-only";

// API compatible OpenAI : Groq, DashScope (Alibaba Cloud), Ollama /v1, vLLM...
const BASE_URL = (
  process.env.QWEN_BASE_URL ?? "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
).replace(/\/$/, "");
const MODEL = process.env.QWEN_MODEL ?? "qwen3-1.7b";
const TIMEOUT_MS = 60_000;

export const assistantConfigured = () => !!process.env.QWEN_API_KEY;
export const assistantModel = () => MODEL;

/** Hébergeur du modèle, affiché à l'utilisateur dans l'avertissement de confidentialité. */
export function assistantProvider() {
  const host = new URL(BASE_URL).hostname;
  if (host.includes("dashscope")) return "Alibaba Cloud";
  if (host.includes("groq.com")) return "Groq (États-Unis)";
  if (host === "localhost" || host === "127.0.0.1") return "ce serveur";
  return host;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export class AssistantUnavailable extends Error {}

export async function chat(messages: ChatMessage[], tools: ToolSpec[]) {
  const body: Record<string, unknown> = {
    model: MODEL,
    messages,
    tools,
    tool_choice: "auto",
    temperature: 0.2,
    max_tokens: 700,
  };
  // Qwen3 « réfléchit » par défaut : plus lent, et inutile pour choisir un outil.
  // Chaque fournisseur a son propre paramètre pour le couper.
  if (BASE_URL.includes("dashscope")) body.enable_thinking = false;
  if (BASE_URL.includes("groq.com")) body.reasoning_effort = "none";

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.QWEN_API_KEY}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new AssistantUnavailable(
      (e as Error).name === "TimeoutError"
        ? "Le modèle n'a pas répondu à temps."
        : "Service Qwen injoignable.",
    );
  }
  if (res.status === 401 || res.status === 403) throw new AssistantUnavailable("Clé d'API Qwen refusée.");
  if (res.status === 429) throw new AssistantUnavailable("Quota de l'API Qwen atteint, réessayez plus tard.");
  if (!res.ok) throw new AssistantUnavailable(`Erreur du service Qwen (${res.status}).`);

  const data = (await res.json()) as {
    choices?: { message: { content: string | null; tool_calls?: ToolCall[] } }[];
    usage?: { prompt_tokens: number; completion_tokens: number };
  };
  const message = data.choices?.[0]?.message;
  if (!message) throw new AssistantUnavailable("Réponse vide du modèle.");
  return { message, usage: data.usage };
}
