"use client";

import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, Smartphone, Trash2 } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form";
import { addPasskey, passkeyRegistration, removePasskey } from "./actions";

export interface PasskeyRow {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Nom proposé d'après le navigateur ; l'utilisateur peut le changer. */
function guessDevice() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Téléphone Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "PC Windows";
  return "Appareil";
}

const day = (iso: string) => new Date(iso).toLocaleDateString("fr-MA", { dateStyle: "medium" });

export function Passkeys({ rows, explain }: { rows: PasskeyRow[]; explain: string }) {
  const [supported, setSupported] = useState(true);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    setSupported(browserSupportsWebAuthn());
    setName(guessDevice());
  }, []);

  const add = () =>
    start(async () => {
      setMessage(null);
      const opts = await passkeyRegistration();
      if (!opts.ok) return setMessage({ ok: false, text: opts.error });
      let response;
      try {
        response = await startRegistration({ optionsJSON: opts.data });
      } catch (e) {
        const already = e instanceof Error && e.name === "InvalidStateError";
        return setMessage({
          ok: false,
          text: already ? "Cet appareil est déjà enregistré." : "Enregistrement annulé.",
        });
      }
      const res = await addPasskey(response, name);
      setMessage(res.ok ? { ok: true, text: "Appareil enregistré." } : { ok: false, text: res.error });
    });

  const remove = (row: PasskeyRow) =>
    start(async () => {
      if (!confirm(`Retirer « ${row.name} » ?`)) return;
      const res = await removePasskey(row.id);
      setMessage(res.ok ? { ok: true, text: "Appareil retiré." } : { ok: false, text: res.error });
    });

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">{explain}</p>

      {rows.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2.5">
              <Smartphone className="size-4 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-800">{r.name}</p>
                <p className="text-xs text-slate-500">
                  Ajouté le {day(r.createdAt)}
                  {r.lastUsedAt ? ` · dernière utilisation le ${day(r.lastUsedAt)}` : " · jamais utilisé"}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Retirer ${r.name}`}
                disabled={pending}
                onClick={() => remove(r)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {supported ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Label htmlFor="device">Nom de l&apos;appareil</Label>
            <Input id="device" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button type="button" onClick={add} disabled={pending || !name.trim()}>
            <Fingerprint />
            Enregistrer cet appareil
          </Button>
        </div>
      ) : (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">
          Ce navigateur ne permet pas d&apos;enregistrer une clé d&apos;accès. Ouvrez l&apos;application en
          HTTPS sur votre téléphone (Safari sur iPhone, Chrome sur Android).
        </p>
      )}

      {message && (
        <p
          className={
            message.ok
              ? "rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
              : "rounded-md bg-red-50 px-3 py-2 text-sm text-red-700"
          }
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
