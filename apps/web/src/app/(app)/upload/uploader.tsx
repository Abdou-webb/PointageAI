"use client";

import { AlertTriangle, Camera, CheckCircle2, FileUp, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { guessMime, isSpreadsheetMime, MAX_UPLOAD_BYTES, TERMINAL_STATUSES } from "@pointage/shared";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form";
import { BLUR_THRESHOLD, sharpness } from "@/lib/client-files";
import { cn, currentMonday } from "@/lib/utils";

interface Props {
  sites: { id: string; name: string }[];
  periods: { id: string; label: string; start: string; end: string }[];
  templates: { id: string; name: string }[];
  /** pointeur : photos et scans uniquement, pas de fichier Excel */
  scanOnly?: boolean;
}

type Phase = "check" | "upload" | "queued" | "done" | "error";

interface Item {
  id: string;
  file: File;
  phase: Phase;
  status?: string;
  progress: number;
  message?: string;
  documentId?: string;
  blurry?: boolean;
}

const nextPage = (status?: string, id?: string) =>
  !id
    ? null
    : status === "MAPPING_REQUIRED" || status === "PREVIEW"
      ? `/imports/${id}/mapping`
      : status === "TO_REVIEW"
        ? `/documents/${id}/review`
        : null;

export function Uploader({ sites, periods, templates, scanOnly = false }: Props) {
  const t = useTranslations("upload");
  const [siteId, setSiteId] = useState(sites[0]?.id ?? "");
  const [periodId, setPeriodId] = useState(periods[0]?.id ?? "");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [sheetDate, setSheetDate] = useState(currentMonday());
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const patch = (id: string, p: Partial<Item>) =>
    setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it)));

  const follow = useCallback((itemId: string, documentId: string) => {
    const es = new EventSource(`/api/documents/${documentId}/events`);
    es.onmessage = (e) => {
      const evt = JSON.parse(e.data) as { status: string; message?: string };
      const done = TERMINAL_STATUSES.includes(evt.status);
      patch(itemId, {
        status: evt.status,
        message: evt.message,
        phase: evt.status === "FAILED" ? "error" : done ? "done" : "queued",
      });
      if (done) es.close();
    };
    es.onerror = () => es.close(); // le statut reste consultable dans /documents
  }, []);

  async function send(item: Item) {
    const { file } = item;
    const mimeType = guessMime(file.name, file.type);
    try {
      if (!mimeType) throw new Error("Type de fichier non pris en charge.");
      if (file.size > MAX_UPLOAD_BYTES) throw new Error("Fichier trop volumineux (25 Mo max).");
      const sharp = await sharpness(file);
      patch(item.id, { phase: "upload", progress: 0, blurry: sharp != null && sharp < BLUR_THRESHOLD });

      const spreadsheet = isSpreadsheetMime(mimeType);
      const form = new FormData();
      form.append("file", file);
      form.append("siteId", siteId);
      form.append("periodId", periodId);
      if (!spreadsheet) {
        form.append("templateId", templateId);
        form.append("sheetDate", sheetDate);
      }

      const res = await postWithProgress("/api/documents", form, (pct) => patch(item.id, { progress: pct }));
      if (res.status === 409 && res.body.error === "duplicate") {
        patch(item.id, { phase: "error", message: t("duplicate"), documentId: res.body.documentId });
        return;
      }
      if (res.status !== 201) throw new Error(res.body.error ?? `Dépôt refusé (${res.status})`);
      patch(item.id, { phase: "queued", documentId: res.body.documentId, status: "UPLOADED" });
      follow(item.id, res.body.documentId!);
    } catch (e) {
      patch(item.id, { phase: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const fresh: Item[] = [...list].map((file) => ({
      id: crypto.randomUUID(),
      file,
      phase: "check",
      progress: 0,
    }));
    setItems((prev) => [...fresh, ...prev]);
    // séquentiel : sur un réseau de chantier, plusieurs envois en parallèle échouent plus souvent
    void fresh.reduce((p, it) => p.then(() => send(it)), Promise.resolve());
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label htmlFor="site">Site</Label>
            <Select id="site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="period">Période</Label>
            <Select id="period" value={periodId} onChange={(e) => setPeriodId(e.target.value)}>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="template">{t("template")}</Label>
            <Select id="template" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.name}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-slate-400">Scans et photos uniquement</p>
          </div>
          <div>
            <Label htmlFor="sheetDate">{t("sheetDate")}</Label>
            <Input
              id="sheetDate"
              type="date"
              value={sheetDate}
              onChange={(e) => setSheetDate(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
          dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-white",
        )}
      >
        <FileUp className="size-10 text-slate-400" />
        <p className="text-slate-600">{t(scanOnly ? "dropScan" : "drop")}</p>
        <p className="text-xs text-slate-400">
          {scanOnly ? "PDF, JPG, PNG" : "PDF, JPG, PNG, XLSX, XLS, CSV"} · 25 Mo max
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={() => pickRef.current?.click()}>
            <FileUp /> {t("pick")}
          </Button>
          <Button type="button" variant="outline" onClick={() => cameraRef.current?.click()}>
            <Camera /> {t("camera")}
          </Button>
        </div>
        <input
          ref={pickRef}
          type="file"
          multiple
          hidden
          accept={scanOnly ? "image/*,application/pdf" : "image/*,application/pdf,.xlsx,.xls,.csv"}
          onChange={(e) => addFiles(e.target.files)}
        />
        <input
          ref={cameraRef}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          onChange={(e) => addFiles(e.target.files)}
        />
        <p className="max-w-md text-xs text-slate-400">
          Photo : feuille posée à plat, bien éclairée, sans ombre, cadrée en entier. Le scanner de bureau
          donne toujours un meilleur résultat.
        </p>
      </div>

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((it) => {
            const link = nextPage(it.status, it.documentId);
            return (
              <li key={it.id} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-center gap-3">
                  {it.phase === "error" ? (
                    <XCircle className="size-5 shrink-0 text-red-500" />
                  ) : it.phase === "done" ? (
                    <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
                  ) : (
                    <Loader2 className="size-5 shrink-0 animate-spin text-brand-500" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{it.file.name}</span>
                  {it.status && <StatusBadge status={it.status} />}
                  {link && (
                    <Link href={link} className="text-sm text-brand-600 hover:underline">
                      Ouvrir
                    </Link>
                  )}
                </div>
                {it.phase !== "error" && it.phase !== "done" && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded bg-slate-100">
                    {/* envoi : avancement réel ; traitement serveur : barre pleine qui pulse */}
                    <div
                      className={cn(
                        "h-full bg-brand-500 transition-all",
                        it.phase === "queued" && "animate-pulse",
                      )}
                      style={{ width: `${it.phase === "queued" ? 100 : it.progress}%` }}
                    />
                  </div>
                )}
                {it.message && (
                  <p className={cn("mt-1 text-xs", it.phase === "error" ? "text-red-600" : "text-slate-500")}>
                    {it.message}
                  </p>
                )}
                {it.blurry && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-amber-700">
                    <AlertTriangle className="size-3.5" /> {t("blurry")}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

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
    xhr.onerror = () => reject(new Error("Connexion perdue pendant l'envoi"));
    xhr.send(body);
  });
}
