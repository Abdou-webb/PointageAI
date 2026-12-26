"use client";

import { Send, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ResultBlock } from "@/lib/assistant/tools";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { askAssistant } from "./actions";

interface Message {
  role: "user" | "assistant";
  content: string;
  blocks?: ResultBlock[];
  error?: boolean;
}

const SUGGESTIONS = [
  "Qui est en congé cette semaine ?",
  "L'employé S3001 est-il actif ? Quelle est sa situation aujourd'hui ?",
  "Analyse la productivité de novembre 2026 par employé.",
  "Classe les employés par heures supplémentaires sur le mois dernier.",
  "Quels employés ont le plus d'absences en novembre ?",
];

function Block({ block }: { block: ResultBlock }) {
  return (
    <Card className="mt-3">
      <CardHeader className="py-2.5">
        <CardTitle className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {block.title}
        </CardTitle>
        <span className="text-xs text-slate-400">{block.rows.length} ligne(s)</span>
      </CardHeader>
      <Table>
        <thead>
          <tr>
            {block.columns.map((c) => (
              <Th key={c.key}>{c.label}</Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.length === 0 && <EmptyRow cols={block.columns.length}>Aucun résultat.</EmptyRow>}
          {block.rows.map((r, i) => (
            <tr key={i}>
              {block.columns.map((c) => (
                <Td key={c.key} className="tabular whitespace-nowrap text-sm">
                  {r[c.key] ?? "—"}
                </Td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
      {block.note && <p className="px-4 py-2 text-xs text-amber-700">{block.note}</p>}
    </Card>
  );
}

export function AssistantChat({ provider }: { provider: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  const ask = (text: string) => {
    const q = text.trim();
    if (q.length < 2 || pending) return;
    // l'historique ne reprend que les échanges réussis, sans les tableaux
    const history = messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m, { role: "user", content: q }]);
    setQuestion("");
    start(async () => {
      const res = await askAssistant({ question: q, history });
      setMessages((m) => [
        ...m,
        res.ok
          ? { role: "assistant", content: res.data.answer, blocks: res.data.blocks }
          : { role: "assistant", content: res.error, error: true },
      ]);
    });
  };

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <p className="flex items-start gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" />
        Le modèle est hébergé par {provider}. Avant l&apos;envoi, les noms sont remplacés par les matricules ;
        CIN, CNSS et salaires ne sont jamais transmis. Les chiffres viennent de la base, pas du modèle. Chaque
        question est inscrite au journal d&apos;audit.
      </p>

      {messages.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => ask(s)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 transition-colors hover:border-brand-300 hover:text-brand-700"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-4">
        {messages.map((m, i) => (
          <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cn(m.role === "user" ? "max-w-xl" : "w-full")}>
              <div
                className={cn(
                  "whitespace-pre-wrap rounded-xl px-4 py-2.5 text-sm leading-relaxed",
                  m.role === "user"
                    ? "bg-brand-700 text-white"
                    : m.error
                      ? "border border-red-200 bg-red-50 text-red-800"
                      : "border border-slate-200 bg-white text-slate-800",
                )}
              >
                {m.content}
              </div>
              {m.blocks?.map((b, j) => (
                <Block key={j} block={b} />
              ))}
            </div>
          </div>
        ))}
        {pending && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <span className="size-2 animate-pulse rounded-full bg-brand-500" />
            Analyse en cours…
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-4 flex items-end gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
      >
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(question);
            }
          }}
          rows={2}
          maxLength={500}
          placeholder="Ex. : Karim Benani est-il en congé ? Productivité du chantier Anfa en novembre ?"
          className="min-h-11 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm focus:outline-none"
          aria-label="Question"
        />
        <Button type="submit" disabled={pending || question.trim().length < 2}>
          <Send /> Envoyer
        </Button>
      </form>
    </div>
  );
}
