"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/form";
import { login, loginWithPasskey, passkeyChallenge } from "./actions";

const schema = z.object({
  email: z.string().email("E-mail invalide"),
  password: z.string().min(1, "Mot de passe requis"),
});
type Values = z.infer<typeof schema>;

const ERRORS = { locked: "locked", invalid: "error", passkey_role: "passkeyRole" } as const;

/** Annulation par l'utilisateur ou appareil sans clÃ© : message neutre. */
async function sign(options: Parameters<typeof startAuthentication>[0]["optionsJSON"]) {
  try {
    return JSON.stringify(await startAuthentication({ optionsJSON: options }));
  } catch {
    return null;
  }
}

export function LoginForm({ next }: { next: string }) {
  const t = useTranslations("login");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [supported, setSupported] = useState(false);
  const [pending, start] = useTransition();
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(schema) });

  // Face ID nÃ©cessite un contexte sÃ©curisÃ© (HTTPS ou localhost)
  useEffect(() => {
    setSupported(browserSupportsWebAuthn());
  }, []);

  const finish = (res: Awaited<ReturnType<typeof login>>) => {
    if ("error" in res) return setError(t(ERRORS[res.error]));
    if ("url" in res) {
      router.replace(res.url);
      router.refresh();
    }
  };

  const onSubmit = (values: Values) =>
    start(async () => {
      setError(null);
      const res = await login(values, next);
      if (!("step" in res)) return finish(res);

      // RH / Admin : second facteur sur le tÃ©lÃ©phone ou l'ordinateur
      setWaiting(true);
      const assertion = await sign(res.options);
      setWaiting(false);
      if (!assertion) return setError(t("passkeyCancelled"));
      finish(await login({ ...values, assertion }, next));
    });

  const withPasskey = () =>
    start(async () => {
      setError(null);
      const assertion = await sign(await passkeyChallenge());
      if (!assertion) return setError(t("passkeyCancelled"));
      finish(await loginWithPasskey(assertion, next));
    });

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        <div>
          <Label htmlFor="email">{t("email")}</Label>
          <Input
            id="email"
            type="email"
            className="h-10"
            autoComplete="username"
            autoFocus
            {...register("email")}
          />
          <FieldError>{formState.errors.email?.message}</FieldError>
        </div>
        <div>
          <Label htmlFor="password">{t("password")}</Label>
          <Input
            id="password"
            type="password"
            className="h-10"
            autoComplete="current-password"
            {...register("password")}
          />
          <FieldError>{formState.errors.password?.message}</FieldError>
        </div>
        {waiting && (
          <p className="rounded-md border border-brand-100 bg-brand-50 px-3 py-2 text-sm text-brand-800">
            {t("passkeyStep")}
          </p>
        )}
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button type="submit" size="lg" className="w-full text-sm" disabled={pending}>
          {t("submit")}
        </Button>
      </form>

      {supported && (
        <>
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            {t("or")}
            <span className="h-px flex-1 bg-slate-200" />
          </div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full text-sm"
            disabled={pending}
            onClick={withPasskey}
          >
            <Fingerprint className="size-4" />
            {t("passkey")}
          </Button>
          <p className="text-center text-xs text-slate-500">{t("passkeyHint")}</p>
        </>
      )}
    </div>
  );
}
