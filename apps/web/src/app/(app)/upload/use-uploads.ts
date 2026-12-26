"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { guessMime, isSpreadsheetMime, MAX_UPLOAD_BYTES, TERMINAL_STATUSES } from "@pointage/shared";
import { BLUR_THRESHOLD, sharpness } from "@/lib/client-files";

export interface UploadTarget {
  siteId: string;
  periodId: string;
  templateId: string;
  sheetDate: string;
}

export interface UploadItem {
  id: string;
  file: File;
  /** figé à l'envoi : changer de semaine ensuite ne doit pas toucher un nouvel essai */
  target: UploadTarget;
  phase: "upload" | "queued" | "done" | "error";
  status?: string;
  progress: number;
  message?: string;
  documentId?: string;
  /** échec d'envoi (réseau) : le fichier est encore là, on peut réessayer */
  retry?: boolean;
}

/** Photo en attente d'accord : rien n'est envoyé tant qu'elle n'a pas été regardée. */
export interface StagedPhoto {
  id: string;
  file: File;
  url: string;
  blurry: boolean | null;
}

class NetworkError extends Error {}

export function useUploads(target: UploadTarget) {
  const t = useTranslations("upload");
  const [items, setItems] = useState<UploadItem[]>([]);
  const [staged, setStaged] = useState<StagedPhoto[]>([]);

  const stagedRef = useRef(staged);
  stagedRef.current = staged;
  const streams = useRef(new Set<EventSource>());
  useEffect(() => {
    const open = streams.current;
    return () => {
      stagedRef.current.forEach((p) => URL.revokeObjectURL(p.url));
      open.forEach((es) => es.close());
    };
  }, []);

  const patch = useCallback(
    (id: string, p: Partial<UploadItem>) =>
      setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it))),
    [],
  );

  const follow = useCallback(
    (itemId: string, documentId: string) => {
      const es = new EventSource(`/api/documents/${documentId}/events`);
      streams.current.add(es);
      const close = () => {
        es.close();
        streams.current.delete(es);
      };
      es.onmessage = (e) => {
        const evt = JSON.parse(e.data) as { status: string; message?: string };
        const done = TERMINAL_STATUSES.includes(evt.status);
        patch(itemId, {
          status: evt.status,
          message: evt.message,
          phase: evt.status === "FAILED" ? "error" : done ? "done" : "queued",
        });
        if (done) close();
      };
      es.onerror = close; // le statut reste consultable dans /documents
    },
    [patch],
  );

  const send = useCallback(
    async (item: UploadItem) => {
      const { file, target: to } = item;
      patch(item.id, { phase: "upload", progress: 0, message: undefined, retry: false });
      try {
        const mimeType = guessMime(file.name, file.type);
        if (!mimeType) throw new Error(t("badType"));
        if (file.size > MAX_UPLOAD_BYTES) throw new Error(t("tooBig"));

        const form = new FormData();
        form.append("file", file);
        form.append("siteId", to.siteId);
        form.append("periodId", to.periodId);
        if (!isSpreadsheetMime(mimeType)) {
          form.append("templateId", to.templateId);
          form.append("sheetDate", to.sheetDate);
        }

        const res = await postWithProgress("/api/documents", form, (pct) =>
          patch(item.id, { progress: pct }),
        );
        if (res.status === 409 && res.body.error === "duplicate") {
          patch(item.id, { phase: "error", message: t("duplicate"), documentId: res.body.documentId });
          return;
        }
        if (res.status !== 201) throw new Error(res.body.error ?? `${t("refused")} (${res.status})`);
        patch(item.id, { phase: "queued", documentId: res.body.documentId, status: "UPLOADED" });
        follow(item.id, res.body.documentId!);
      } catch (e) {
        const network = e instanceof NetworkError;
        patch(item.id, {
          phase: "error",
          retry: network,
          message: network ? t("offline") : e instanceof Error ? e.message : String(e),
        });
      }
    },
    [follow, patch, t],
  );

  const sendFiles = (files: File[]) => {
    const fresh: UploadItem[] = files.map((file) => ({
      id: crypto.randomUUID(),
      file,
      target,
      phase: "upload",
      progress: 0,
    }));
    setItems((prev) => [...fresh, ...prev]);
    // séquentiel : sur un réseau de chantier, plusieurs envois en parallèle échouent plus souvent
    void fresh.reduce((p, it) => p.then(() => send(it)), Promise.resolve());
  };

  /** Photos : aperçu d'abord. PDF et classeurs : envoi direct, il n'y a rien à recadrer. */
  const addFiles = (list: FileList | null) => {
    const files = [...(list ?? [])];
    const photos = files.filter((f) => f.type.startsWith("image/") && f.type !== "image/tiff");
    const direct = files.filter((f) => !photos.includes(f));
    if (direct.length) sendFiles(direct);
    for (const file of photos) {
      const id = crypto.randomUUID();
      setStaged((s) => [...s, { id, file, url: URL.createObjectURL(file), blurry: null }]);
      void sharpness(file).then((v) =>
        setStaged((s) => s.map((p) => (p.id === id ? { ...p, blurry: v != null && v < BLUR_THRESHOLD } : p))),
      );
    }
  };

  const drop = (ids: string[]) =>
    setStaged((s) => {
      s.filter((p) => ids.includes(p.id)).forEach((p) => URL.revokeObjectURL(p.url));
      return s.filter((p) => !ids.includes(p.id));
    });

  const sendStaged = () => {
    sendFiles(staged.map((p) => p.file));
    drop(staged.map((p) => p.id));
  };

  return { items, staged, addFiles, discard: (id: string) => drop([id]), sendStaged, retry: send };
}

export type Uploads = ReturnType<typeof useUploads>;

// fetch ne donne pas l'avancement de l'envoi : XHR pour la barre de progression
function postWithProgress(url: string, body: FormData, onProgress: (pct: number) => void) {
  return new Promise<{ status: number; body: { error?: string; documentId?: string } }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let parsed = {};
      try {
        parsed = JSON.parse(xhr.responseText);
      } catch {
        /* réponse non JSON */
      }
      resolve({ status: xhr.status, body: parsed });
    };
    xhr.onerror = () => reject(new NetworkError());
    xhr.send(body);
  });
}
