"use client";

import { Copy, Fingerprint, KeyRound, LockOpen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { ROLES, type Role } from "@pointage/shared";
import { useAsk } from "@/components/ask";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form";
import {
  createAccount,
  removeAccountPasskeys,
  resetAccountPassword,
  unlockAccount,
  updateAccount,
} from "./actions";

interface Values {
  name: string;
  email: string;
  role: Role;
  siteIds: string[];
  active: boolean;
}

/** Mot de passe provisoire : montré une seule fois, à transmettre à la personne. */
function TemporaryPassword({ email, password }: { email: string; password: string }) {
  const t = useTranslations("users");
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
      <p className="font-medium text-amber-900">{t("tempFor", { email })}</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="rounded bg-white px-3 py-1.5 font-mono text-base tracking-wider text-slate-900 ring-1 ring-amber-200">
          {password}
        </code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => navigator.clipboard.writeText(password).then(() => setCopied(true))}
        >
          <Copy /> {copied ? t("copied") : t("copy")}
        </Button>
      </div>
      <p className="mt-2 text-amber-800">{t("tempHelp")}</p>
    </div>
  );
}

export function UserForm({
  sites,
  initial,
}: {
  sites: { id: string; name: string }[];
  initial?: Values & { id: string };
}) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const tr = useTranslations("roles");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const { register, handleSubmit, watch } = useForm<Values>({
    defaultValues: initial ?? { name: "", email: "", role: "RH", siteIds: [], active: true },
  });
  const role = watch("role");

  const onSubmit = (v: Values) =>
    start(async () => {
      setError(null);
      setSaved(false);
      const input = { ...v, siteIds: v.role === "POINTEUR" ? (v.siteIds ?? []) : [] };
      if (initial) {
        const res = await updateAccount(initial.id, input);
        if (!res.ok) return setError(res.error);
        setSaved(true);
        router.refresh();
      } else {
        const res = await createAccount(input);
        if (!res.ok) return setError(res.error);
        setCreated({ email: v.email, password: res.data.password });
      }
    });

  if (created) {
    return (
      <div className="max-w-xl space-y-4">
        <TemporaryPassword {...created} />
        <Link href="/settings/users" className="text-sm text-brand-600 hover:underline">
          {t("backToList")}
        </Link>
      </div>
    );
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>{initial ? t("info") : t("new")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="name">{t("fullName")}</Label>
              <Input id="name" {...register("name")} />
            </div>
            <div>
              <Label htmlFor="email">{t("emailId")}</Label>
              <Input id="email" type="email" autoComplete="off" {...register("email")} />
            </div>
          </div>

          <div>
            <Label htmlFor="role">{t("role")}</Label>
            <Select id="role" {...register("role")}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {tr(r)}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-slate-500">{t(`help${role}`)}</p>
          </div>

          {role === "POINTEUR" && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-700">{t("pointeurSites")}</legend>
              <div className="grid gap-2 rounded-md border border-slate-200 p-3 sm:grid-cols-2">
                {sites.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      value={s.id}
                      className="accent-brand-600"
                      {...register("siteIds")}
                    />
                    {s.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {initial && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-brand-600" {...register("active")} />
              {t("activeAccount")}
              <span className="text-xs text-slate-400">{t("inactiveHelp")}</span>
            </label>
          )}

          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {saved && <p className="text-sm text-emerald-700">{t("saved")}</p>}

          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              {initial ? tc("save") : t("create")}
            </Button>
            <Link href="/settings/users" className="text-sm text-slate-500 hover:underline">
              {tc("cancel")}
            </Link>
          </div>
          {!initial && <p className="text-xs text-slate-500">{t("createHelp")}</p>}
        </form>
      </CardContent>
    </Card>
  );
}

export function AccountTools({
  id,
  email,
  locked,
  passkeys,
}: {
  id: string;
  email: string;
  locked: boolean;
  passkeys: number;
}) {
  const t = useTranslations("users");
  const ask = useAsk();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  const reset = async () => {
    const question = { title: t("resetTitle"), text: t("resetText", { email }), action: t("generate") };
    if ((await ask(question)) == null) return;
    start(async () => {
      setError(null);
      const res = await resetAccountPassword(id);
      if (!res.ok) return setError(res.error);
      setPassword(res.data.password);
      router.refresh();
    });
  };

  const unlock = () =>
    start(async () => {
      setError(null);
      const res = await unlockAccount(id);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });

  const dropPasskeys = async () => {
    const answer = await ask({
      title: t("dropTitle", { n: passkeys, email }),
      text: t("dropText"),
      action: t("dropAction"),
      danger: true,
    });
    if (answer == null) return;
    start(async () => {
      setError(null);
      const res = await removeAccountPasskeys(id);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>{t("security")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={reset} disabled={pending}>
            <KeyRound /> {t("reset")}
          </Button>
          {locked && (
            <Button type="button" variant="outline" onClick={unlock} disabled={pending}>
              <LockOpen /> {t("unlock")}
            </Button>
          )}
          {passkeys > 0 && (
            <Button type="button" variant="outline" onClick={dropPasskeys} disabled={pending}>
              <Fingerprint /> {t("dropDevices", { n: passkeys })}
            </Button>
          )}
        </div>
        <p className="text-xs text-slate-500">{t("securityHelp")}</p>
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {password && <TemporaryPassword email={email} password={password} />}
      </CardContent>
    </Card>
  );
}
