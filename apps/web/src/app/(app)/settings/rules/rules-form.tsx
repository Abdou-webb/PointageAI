"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { formatTime, parseTime } from "@pointage/shared";
import type { RuleConfig } from "@pointage/rules";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form";
import { frDate } from "@/lib/utils";
import { addHoliday, deleteHoliday, saveRules, setSitePreset } from "./actions";

const WEEKDAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const RATES = [25, 50, 100] as const;

type FormValues = Omit<RuleConfig, "dayStart" | "nightStart" | "alerts"> & {
  dayStart: string;
  nightStart: string;
  alerts: { maxDailyHours: number; maxWeeklyHours: number; annualOvertimeCap: string };
};

function Feedback({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>;
}

export function RulesForm({ initial }: { initial: RuleConfig }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { register, handleSubmit } = useForm<FormValues>({
    defaultValues: {
      ...initial,
      dayStart: formatTime(initial.dayStart),
      nightStart: formatTime(initial.nightStart),
      alerts: { ...initial.alerts, annualOvertimeCap: initial.alerts.annualOvertimeCap?.toString() ?? "" },
    },
  });

  const onSubmit = (v: FormValues) =>
    start(async () => {
      const dayStart = parseTime(v.dayStart);
      const nightStart = parseTime(v.nightStart);
      if (dayStart == null || nightStart == null)
        return setMsg({ ok: false, text: "Heures de début jour / nuit invalides" });
      const res = await saveRules({
        ...v,
        weeklyLegalHours: Number(v.weeklyLegalHours),
        weeklyRestDay: Number(v.weeklyRestDay),
        weekStartsOn: Number(v.weekStartsOn),
        hourlyDivisor: Number(v.hourlyDivisor),
        dayStart,
        nightStart,
        rates: {
          dayWorkday: Number(v.rates.dayWorkday) as 25,
          nightWorkday: Number(v.rates.nightWorkday) as 50,
          dayRest: Number(v.rates.dayRest) as 50,
          nightRest: Number(v.rates.nightRest) as 100,
        },
        alerts: {
          maxDailyHours: Number(v.alerts.maxDailyHours),
          maxWeeklyHours: Number(v.alerts.maxWeeklyHours),
          annualOvertimeCap: v.alerts.annualOvertimeCap === "" ? null : Number(v.alerts.annualOvertimeCap),
        },
      });
      setMsg(
        res.ok
          ? { ok: true, text: "Règles enregistrées. Elles s'appliquent aux prochains recalculs." }
          : { ok: false, text: res.error },
      );
    });

  const rateSelect = (name: `rates.${keyof RuleConfig["rates"]}`) => (
    <Select {...register(name)}>
      {RATES.map((r) => (
        <option key={r} value={r}>
          +{r} %
        </option>
      ))}
    </Select>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Durée du travail et majorations</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-2 gap-4">
          <div>
            <Label>Durée légale (h / semaine)</Label>
            <Input type="number" step="0.5" {...register("weeklyLegalHours")} />
          </div>
          <div>
            <Label>Diviseur taux horaire</Label>
            <Input type="number" {...register("hourlyDivisor")} />
          </div>
          <div>
            <Label>Début de la plage de jour</Label>
            <Input {...register("dayStart")} placeholder="06:00" />
          </div>
          <div>
            <Label>Début de la plage de nuit</Label>
            <Input {...register("nightStart")} placeholder="21:00" />
          </div>
          <div>
            <Label>Repos hebdomadaire</Label>
            <Select {...register("weeklyRestDay")}>
              {WEEKDAYS.map((d, i) => (
                <option key={i} value={i}>
                  {d}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>La semaine commence le</Label>
            <Select {...register("weekStartsOn")}>
              {WEEKDAYS.map((d, i) => (
                <option key={i} value={i}>
                  {d}
                </option>
              ))}
            </Select>
          </div>

          <fieldset className="col-span-2 grid grid-cols-2 gap-4 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">Majoration des heures supplémentaires</legend>
            <div>
              <Label>Jour ouvrable, de jour</Label>
              {rateSelect("rates.dayWorkday")}
            </div>
            <div>
              <Label>Jour ouvrable, de nuit</Label>
              {rateSelect("rates.nightWorkday")}
            </div>
            <div>
              <Label>Repos hebdo, de jour</Label>
              {rateSelect("rates.dayRest")}
            </div>
            <div>
              <Label>Repos hebdo, de nuit</Label>
              {rateSelect("rates.nightRest")}
            </div>
            <div className="col-span-2">
              <Label>Heures travaillées un jour férié</Label>
              <Select {...register("holidayWork")}>
                <option value="workday">Comme un jour ouvrable</option>
                <option value="rest">Comme le repos hebdomadaire</option>
              </Select>
              <p className="mt-1 text-xs text-amber-700">Point à confirmer avec le service paie.</p>
            </div>
          </fieldset>

          <fieldset className="col-span-2 grid grid-cols-3 gap-4 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">Alertes</legend>
            <div>
              <Label>Max h / jour</Label>
              <Input type="number" {...register("alerts.maxDailyHours")} />
            </div>
            <div>
              <Label>Max h / semaine</Label>
              <Input type="number" {...register("alerts.maxWeeklyHours")} />
            </div>
            <div>
              <Label>Contingent HS / an</Label>
              <Input type="number" placeholder="à fixer" {...register("alerts.annualOvertimeCap")} />
            </div>
          </fieldset>

          <div className="col-span-2 flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              Enregistrer
            </Button>
            <Feedback msg={msg} />
          </div>
          <p className="col-span-2 text-xs text-slate-500">
            Valeurs par défaut : Code du travail, art. 184 (44 h) et 201 (+25 / +50 / +100 %). Une convention
            plus favorable peut être saisie ici.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

export function SitePresets({
  sites,
}: {
  sites: { id: string; name: string; preset: "NON_AGRICOLE" | "AGRICOLE" }[];
}) {
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Régime par site</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {sites.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3">
            <span className="text-sm">{s.name}</span>
            <Select
              className="w-64"
              defaultValue={s.preset}
              disabled={pending}
              onChange={(e) =>
                start(
                  async () => void (await setSitePreset(s.id, e.target.value as "NON_AGRICOLE" | "AGRICOLE")),
                )
              }
            >
              <option value="NON_AGRICOLE">Non agricole (44 h, nuit 21 h – 6 h)</option>
              <option value="AGRICOLE">Agricole (48 h, nuit 20 h – 5 h)</option>
            </Select>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function HolidaysEditor({
  holidays,
}: {
  holidays: { date: string; label: string; kind: "NATIONAL" | "RELIGIEUX" }[];
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState({ date: "", label: "", kind: "NATIONAL" as "NATIONAL" | "RELIGIEUX" });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Jours fériés</CardTitle>
        <span className="text-xs text-slate-500">dates religieuses à ajuster chaque année</span>
      </CardHeader>
      <CardContent>
        <form
          className="mb-4 grid grid-cols-[auto_1fr_auto_auto] gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await addHoliday(form);
              setMsg(res.ok ? null : { ok: false, text: res.error });
              if (res.ok) setForm({ date: "", label: "", kind: form.kind });
            });
          }}
        >
          <Input
            type="date"
            required
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
          />
          <Input
            required
            placeholder="Libellé"
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
          />
          <Select
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value as "NATIONAL" | "RELIGIEUX" })}
          >
            <option value="NATIONAL">National</option>
            <option value="RELIGIEUX">Religieux</option>
          </Select>
          <Button type="submit" disabled={pending}>
            Ajouter
          </Button>
        </form>
        <Feedback msg={msg} />
        <ul className="divide-y divide-slate-100 text-sm">
          {holidays.map((h) => (
            <li key={h.date} className="flex items-center gap-3 py-1.5">
              <span className="w-24 tabular text-slate-600">{frDate(h.date)}</span>
              <span className="flex-1">{h.label}</span>
              <span className="text-xs text-slate-400">
                {h.kind === "RELIGIEUX" ? "religieux" : "national"}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Supprimer"
                disabled={pending}
                onClick={() => start(async () => void (await deleteHoliday(h.date)))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
