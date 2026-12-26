"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { passwordProblem, PASSWORD_MIN_LENGTH } from "@pointage/shared";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/form";
import { changePassword } from "./actions";

interface Values {
  current: string;
  next: string;
  confirm: string;
}

export function PasswordForm({ email }: { email: string }) {
  const t = useTranslations("account");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<Values>();

  const onSubmit = (v: Values) =>
    start(async () => {
      setError(null);
      const res = await changePassword({ current: v.current, next: v.next });
      // en cas de succès, le serveur déconnecte et renvoie vers la page de connexion
      if (res && !res.ok) setError(res.error);
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="max-w-sm space-y-4" noValidate>
      <div>
        <Label htmlFor="current">{t("current")}</Label>
        <Input
          id="current"
          type="password"
          autoComplete="current-password"
          {...register("current", { required: t("currentRequired") })}
        />
        <FieldError>{formState.errors.current?.message}</FieldError>
      </div>
      <div>
        <Label htmlFor="next">{t("next")}</Label>
        <Input
          id="next"
          type="password"
          autoComplete="new-password"
          {...register("next", { validate: (v) => passwordProblem(v, email) ?? true })}
        />
        <p className="mt-1 text-xs text-slate-500">{t("rule", { n: PASSWORD_MIN_LENGTH })}</p>
        <FieldError>{formState.errors.next?.message}</FieldError>
      </div>
      <div>
        <Label htmlFor="confirm">{t("confirm")}</Label>
        <Input
          id="confirm"
          type="password"
          autoComplete="new-password"
          {...register("confirm", {
            validate: (v, all) => v === all.next || t("mismatch"),
          })}
        />
        <FieldError>{formState.errors.confirm?.message}</FieldError>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <Button type="submit" disabled={pending}>
        {t("change")}
      </Button>
      <p className="text-xs text-slate-500">{t("logout")}</p>
    </form>
  );
}
