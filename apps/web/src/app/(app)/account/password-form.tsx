"use client";

import { useState, useTransition } from "react";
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
        <Label htmlFor="current">Mot de passe actuel</Label>
        <Input
          id="current"
          type="password"
          autoComplete="current-password"
          {...register("current", { required: "Mot de passe actuel requis" })}
        />
        <FieldError>{formState.errors.current?.message}</FieldError>
      </div>
      <div>
        <Label htmlFor="next">Nouveau mot de passe</Label>
        <Input
          id="next"
          type="password"
          autoComplete="new-password"
          {...register("next", { validate: (v) => passwordProblem(v, email) ?? true })}
        />
        <p className="mt-1 text-xs text-slate-500">
          Au moins {PASSWORD_MIN_LENGTH} caractères, avec au moins une lettre et un chiffre.
        </p>
        <FieldError>{formState.errors.next?.message}</FieldError>
      </div>
      <div>
        <Label htmlFor="confirm">Confirmer le nouveau mot de passe</Label>
        <Input
          id="confirm"
          type="password"
          autoComplete="new-password"
          {...register("confirm", {
            validate: (v, all) => v === all.next || "Les deux saisies ne correspondent pas.",
          })}
        />
        <FieldError>{formState.errors.confirm?.message}</FieldError>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <Button type="submit" disabled={pending}>
        Changer le mot de passe
      </Button>
      <p className="text-xs text-slate-500">Vous serez déconnecté et devrez vous reconnecter.</p>
    </form>
  );
}
