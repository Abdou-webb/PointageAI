"use client";

import { Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form";
import { saveEmployee } from "./actions";

interface Values {
  matricule: string;
  fullName: string;
  cin: string;
  cnss: string;
  siteId: string;
  contractType: string;
  /** texte : la virgule décimale est acceptée */
  monthlySalary: string;
  active: boolean;
}

export function EmployeeForm({
  sites,
  initial,
}: {
  sites: { id: string; name: string }[];
  initial?: Values & { id: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { register, handleSubmit } = useForm<Values>({
    defaultValues: initial ?? {
      matricule: "",
      fullName: "",
      cin: "",
      cnss: "",
      siteId: sites[0]?.id ?? "",
      contractType: "",
      monthlySalary: "",
      active: true,
    },
  });

  const onSubmit = (v: Values) =>
    start(async () => {
      setMessage(null);
      const salary = v.monthlySalary.replace(/\s/g, "").replace(",", ".");
      if (salary && !/^\d+(\.\d{1,2})?$/.test(salary))
        return setMessage({ ok: false, text: "Salaire invalide : un montant, par exemple 4500 ou 4500,50." });
      const res = await saveEmployee(initial?.id ?? null, {
        matricule: v.matricule,
        fullName: v.fullName,
        cin: v.cin,
        cnss: v.cnss,
        siteId: v.siteId,
        contractType: v.contractType,
        monthlySalary: salary ? Number(salary) : null,
        active: v.active,
      });
      if (!res.ok) return setMessage({ ok: false, text: res.error });
      if (!initial) return router.push(`/employees/${res.data}`);
      setMessage({ ok: true, text: "Fiche enregistrée." });
      router.refresh();
    });

  const field = (name: keyof Values, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div>
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} {...props} {...register(name)} />
    </div>
  );

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {field("matricule", "Matricule", { required: true, maxLength: 32 })}
        {field("fullName", "Nom complet", { required: true, maxLength: 120 })}
        <div>
          <Label htmlFor="siteId">Site</Label>
          <Select id="siteId" {...register("siteId")}>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </div>
        {field("contractType", "Contrat", { placeholder: "CDI, CDD chantier, intérim…", maxLength: 60 })}
        {field("cin", "CIN", { maxLength: 16 })}
        {field("cnss", "N° CNSS", { maxLength: 16 })}
        {field("monthlySalary", "Salaire mensuel brut (DH)", { inputMode: "decimal" })}
      </div>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5" {...register("active")} />
        <span>
          Actif
          <span className="block text-xs text-slate-500">
            Décocher au départ de la personne : elle n&apos;est plus attendue sur les fiches, son historique
            est conservé.
          </span>
        </span>
      </label>
      {message && (
        <p
          role="status"
          className={
            message.ok
              ? "rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
              : "rounded-md bg-red-50 px-3 py-2 text-sm text-red-700"
          }
        >
          {message.text}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        <Save /> {initial ? "Enregistrer" : "Créer l'employé"}
      </Button>
    </form>
  );
}
