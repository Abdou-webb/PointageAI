"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { formatTime, parseTime } from "@pointage/shared";
import type { RuleConfig } from "@pointage/rules";
import { useAsk } from "@/components/ask";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form";
import { dayNames, frDate } from "@/lib/utils";
import { addHoliday, deleteHoliday, saveRules, setSitePreset } from "./actions";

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
  const t = useTranslations("rules");
  const tc = useTranslations("common");
  const weekdays = dayNames(useLocale(), "long", 0);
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
      if (dayStart == null || nightStart == null) return setMsg({ ok: false, text: t("badHours") });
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
      setMsg(res.ok ? { ok: true, text: t("saved") } : { ok: false, text: res.error });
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
        <CardTitle>{t("card")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-2 gap-4">
          <div>
            <Label>{t("legal")}</Label>
            <Input type="number" step="0.5" {...register("weeklyLegalHours")} />
          </div>
          <div>
            <Label>{t("divisor")}</Label>
            <Input type="number" {...register("hourlyDivisor")} />
          </div>
          <div>
            <Label>{t("dayStart")}</Label>
            <Input {...register("dayStart")} placeholder="06:00" />
          </div>
          <div>
            <Label>{t("nightStart")}</Label>
            <Input {...register("nightStart")} placeholder="21:00" />
          </div>
          <div>
            <Label>{t("rest")}</Label>
            <Select {...register("weeklyRestDay")}>
              {weekdays.map((d, i) => (
                <option key={i} value={i}>
                  {d}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>{t("weekStart")}</Label>
            <Select {...register("weekStartsOn")}>
              {weekdays.map((d, i) => (
                <option key={i} value={i}>
                  {d}
                </option>
              ))}
            </Select>
          </div>

          <fieldset className="col-span-2 grid grid-cols-2 gap-4 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">{t("increase")}</legend>
            <div>
              <Label>{t("workDay")}</Label>
              {rateSelect("rates.dayWorkday")}
            </div>
            <div>
              <Label>{t("workNight")}</Label>
              {rateSelect("rates.nightWorkday")}
            </div>
            <div>
              <Label>{t("restDay")}</Label>
              {rateSelect("rates.dayRest")}
            </div>
            <div>
              <Label>{t("restNight")}</Label>
              {rateSelect("rates.nightRest")}
            </div>
            <div className="col-span-2">
              <Label>{t("holidayWork")}</Label>
              <Select {...register("holidayWork")}>
                <option value="workday">{t("asWorkday")}</option>
                <option value="rest">{t("asRest")}</option>
              </Select>
              <p className="mt-1 text-xs text-amber-700">{t("toConfirm")}</p>
            </div>
          </fieldset>

          <fieldset className="col-span-2 grid grid-cols-3 gap-4 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">{t("alerts")}</legend>
            <div>
              <Label>{t("maxDay")}</Label>
              <Input type="number" {...register("alerts.maxDailyHours")} />
            </div>
            <div>
              <Label>{t("maxWeek")}</Label>
              <Input type="number" {...register("alerts.maxWeeklyHours")} />
            </div>
            <div>
              <Label>{t("yearCap")}</Label>
              <Input type="number" placeholder={t("toSet")} {...register("alerts.annualOvertimeCap")} />
            </div>
          </fieldset>

          <div className="col-span-2 flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              {tc("save")}
            </Button>
            <Feedback msg={msg} />
          </div>
          <p className="col-span-2 text-xs text-slate-500">{t("defaults")}</p>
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
  const t = useTranslations("rules");
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("bySite")}</CardTitle>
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
              <option value="NON_AGRICOLE">{t("nonAgri")}</option>
              <option value="AGRICOLE">{t("agri")}</option>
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
  const t = useTranslations("rules");
  const tc = useTranslations("common");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ask = useAsk();
  const [form, setForm] = useState({ date: "", label: "", kind: "NATIONAL" as "NATIONAL" | "RELIGIEUX" });

  const remove = async (h: { date: string; label: string }) => {
    const question = {
      title: t("deleteTitle", { name: h.label }),
      text: t("deleteText"),
      action: tc("delete"),
    };
    if ((await ask({ ...question, danger: true })) == null) return;
    start(async () => {
      const res = await deleteHoliday(h.date);
      setMsg(res.ok ? null : { ok: false, text: res.error });
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("holidays")}</CardTitle>
        <span className="text-xs text-slate-500">{t("holidaysHelp")}</span>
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
            placeholder={t("label")}
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
          />
          <Select
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value as "NATIONAL" | "RELIGIEUX" })}
          >
            <option value="NATIONAL">{t("national")}</option>
            <option value="RELIGIEUX">{t("religious")}</option>
          </Select>
          <Button type="submit" disabled={pending}>
            {tc("add")}
          </Button>
        </form>
        <Feedback msg={msg} />
        <ul className="divide-y divide-slate-100 text-sm">
          {holidays.map((h) => (
            <li key={h.date} className="flex items-center gap-3 py-1.5">
              <span className="w-24 tabular text-slate-600">{frDate(h.date)}</span>
              <span className="flex-1">{h.label}</span>
              <span className="text-xs text-slate-400">
                {t(h.kind === "RELIGIEUX" ? "religious" : "national")}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={tc("delete")}
                disabled={pending}
                onClick={() => remove(h)}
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
