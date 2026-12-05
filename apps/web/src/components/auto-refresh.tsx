"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const TERMINAL = ["MAPPING_REQUIRED", "PREVIEW", "TO_REVIEW", "VALIDATED", "REJECTED", "FAILED"];

/**
 * Recharge la page dès que le traitement du document se termine (SSE, repli en polling).
 * Le composant disparaît quand la page est re-rendue avec le nouveau statut : s'il est
 * encore là quelques secondes après un refresh, celui-ci s'est perdu (traitement fini
 * avant même l'affichage) et on recharge complètement.
 */
export function AutoRefresh({ documentId, label }: { documentId: string; label: string }) {
  const router = useRouter();
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;

    const done = () => {
      es.close();
      clearInterval(poll);
      router.refresh();
      fallback ??= setTimeout(() => window.location.reload(), 3000);
    };

    const es = new EventSource(`/api/documents/${documentId}/events`);
    es.onmessage = (e) => {
      const evt = JSON.parse(e.data) as { status: string; progress: number };
      setProgress(evt.progress);
      if (TERMINAL.includes(evt.status)) done();
    };
    es.onerror = () => {
      es.close();
      poll ??= setInterval(() => router.refresh(), 4000);
      fallback ??= setTimeout(() => window.location.reload(), 15_000);
    };

    return () => {
      es.close();
      clearInterval(poll);
      clearTimeout(fallback);
    };
  }, [documentId, router]);

  return (
    <p className="mb-4 flex items-center gap-2 rounded-md bg-sky-50 p-3 text-sm text-sky-800">
      <Loader2 className="size-4 animate-spin" />
      {label}
      {progress != null && progress > 0 && progress < 100 && <span className="tabular">({progress} %)</span>}
    </p>
  );
}
