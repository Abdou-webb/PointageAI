"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { confirmImport } from "./actions";

export function ConfirmButton({ documentId, count }: { documentId: string; count: number }) {
  const t = useTranslations("import");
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
        {t("confirm", { n: count })}
      </Button>
      {error && <span className="text-sm text-red-600">{error}</span>}
    </>
  );
}
