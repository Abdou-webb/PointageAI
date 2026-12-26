"use client";

import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export interface Question {
  title: string;
  text?: string;
  /** libellé du bouton d'action, un verbe : « Retirer », « Rouvrir » */
  action: string;
  danger?: boolean;
  /** demande un motif d'au moins `min` caractères */
  reason?: { label: string; min: number };
}

/** Le motif saisi ("" si aucun n'est demandé), ou null si la personne annule. */
type Ask = (q: Question) => Promise<string | null>;

const AskContext = createContext<Ask>(() => Promise.resolve(null));

/**
 * Remplace window.confirm et window.prompt. À appeler avant startTransition, pas dedans :
 * React retient l'affichage de la fenêtre jusqu'à la fin de la transition.
 */
export const useAsk = () => useContext(AskContext);

export function AskProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const resolve = useRef<((answer: string | null) => void) | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [reason, setReason] = useState("");

  const ask = useCallback<Ask>(
    (q) =>
      new Promise((done) => {
        resolve.current?.(null);
        resolve.current = done;
        setReason("");
        setQuestion(q);
      }),
    [],
  );
  useEffect(() => {
    if (question) dialog.current?.showModal();
  }, [question]);

  const answer = (value: string | null) => {
    resolve.current?.(value);
    resolve.current = null;
    setQuestion(null);
  };
  const missing = !!question?.reason && reason.trim().length < question.reason.min;

  return (
    <AskContext.Provider value={ask}>
      {children}
      {question && (
        <dialog
          ref={dialog}
          aria-labelledby="ask-title"
          // Échap ou clic sur le fond : comme « Annuler »
          onClose={() => answer(null)}
          onClick={(e) => e.target === e.currentTarget && answer(null)}
          className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-0 shadow-xl backdrop:bg-slate-900/50"
        >
          <form
            className="space-y-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!missing) answer(reason.trim());
            }}
          >
            <h2 id="ask-title" className="font-semibold text-slate-900">
              {question.title}
            </h2>
            {question.text && <p className="text-sm text-slate-600">{question.text}</p>}
            {question.reason && (
              <label className="block text-sm font-medium text-slate-700">
                {question.reason.label}
                <textarea
                  autoFocus
                  rows={3}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" className="max-md:h-11" onClick={() => answer(null)}>
                {t("cancel")}
              </Button>
              <Button
                type="submit"
                variant={question.danger ? "danger" : "default"}
                className="max-md:h-11"
                disabled={missing}
              >
                {question.action}
              </Button>
            </div>
          </form>
        </dialog>
      )}
    </AskContext.Provider>
  );
}
