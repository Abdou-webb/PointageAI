"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { confirmImport } from "./actions";

export function ConfirmButton({ documentId, count }: { documentId: string; count: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="success"
        disabled={pending || count === 0}
        onClick={() =>
          start(async () => {
            const res = await confirmImport(documentId);
            if (res && !res.ok) setError(res.error);
          })
        }
      >
        Confirmer l&apos;import de {count} ligne(s)
      </Button>
      {error && <span className="text-sm text-red-600">{error}</span>}
    </>
  );
}
