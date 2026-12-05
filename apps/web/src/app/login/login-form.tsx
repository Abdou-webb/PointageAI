"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/form";
import { login } from "./actions";

const schema = z.object({
  email: z.string().email("E-mail invalide"),
  password: z.string().min(1, "Mot de passe requis"),
});
type Values = z.infer<typeof schema>;

export function LoginForm({ next }: { next: string }) {
  const t = useTranslations("login");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = (values: Values) =>
    start(async () => {
      setError(null);
      const res = await login(values, next);
      if ("error" in res) return setError(t(res.error === "locked" ? "locked" : "error"));
      router.replace(res.url);
      router.refresh();
    });

  return (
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
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <Button type="submit" size="lg" className="w-full text-sm" disabled={pending}>
        {t("submit")}
      </Button>
    </form>
  );
}
