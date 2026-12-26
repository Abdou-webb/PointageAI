"use client";

import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, Smartphone, Trash2 } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAsk } from "@/components/ask";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form";
import { frDate } from "@/lib/utils";
import { addPasskey, passkeyRegistration, removePasskey } from "./actions";

export interface PasskeyRow {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Nom proposé d'après le navigateur ; l'utilisateur peut le changer. */
function guessDevice(t: (key: string) => string) {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return t("android");
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return t("pc");
  return t("device");
}

export function Passkeys({ rows, explain }: { rows: PasskeyRow[]; explain: string }) {
  const t = useTranslations("account");
  const locale = useLocale();
  const ask = useAsk();
  const [supported, setSupported] = useState(true);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    setSupported(browserSupportsWebAuthn());
    setName(guessDevice(t));
  }, [t]);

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
          text: already ? t("already") : t("cancelled"),
        });
      }
      const res = await addPasskey(response, name);
      setMessage(res.ok ? { ok: true, text: t("added") } : { ok: false, text: res.error });
    });

  const remove = async (row: PasskeyRow) => {
    const question = {
      title: t("removeTitle", { name: row.name }),
      text: t("removeText"),
      action: t("remove"),
    };
    if ((await ask({ ...question, danger: true })) == null) return;
    start(async () => {
      const res = await removePasskey(row.id);
      setMessage(res.ok ? { ok: true, text: t("removed") } : { ok: false, text: res.error });
    });
  };
  const day = (iso: string) => frDate(new Date(iso), { month: "short" }, locale);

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
                  {t("addedOn", { date: day(r.createdAt) })} ·{" "}
                  {r.lastUsedAt ? t("lastUsed", { date: day(r.lastUsedAt) }) : t("neverUsed")}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("removeName", { name: r.name })}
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
            <Label htmlFor="device">{t("deviceName")}</Label>
            <Input id="device" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button type="button" onClick={add} disabled={pending || !name.trim()}>
            <Fingerprint />
            {t("register")}
          </Button>
        </div>
      ) : (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">{t("unsupported")}</p>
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
