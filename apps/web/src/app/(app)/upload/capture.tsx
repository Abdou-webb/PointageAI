"use client";

import { Camera, Images, MapPin } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { addDays, mondayOf, periodForWeek } from "@pointage/shared";
import { WeekRange } from "@/components/sheet-card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form";
import { cn, currentMonday } from "@/lib/utils";
import { PhotoPreview } from "./photo-preview";
import { UploadList } from "./upload-list";
import { useUploads } from "./use-uploads";

export interface UploadOptions {
  sites: { id: string; name: string }[];
  periods: { id: string; label: string; start: string; end: string }[];
  templates: { id: string; name: string }[];
}

const SITE_KEY = "pointage.site";
const TEMPLATE_KEY = "pointage.template";

/** Dépôt du pointeur : une photo, tout le reste est déjà rempli. */
export function Capture({
  sites,
  periods,
  templates,
  initialSite,
  initialWeek,
}: UploadOptions & { initialSite?: string; initialWeek?: string }) {
  const t = useTranslations("capture");
  const thisWeek = currentMonday();
  const lastWeek = addDays(thisWeek, -7);
  const preset = initialWeek ? mondayOf(initialWeek) : null;

  const [siteId, setSiteId] = useState(
    sites.some((s) => s.id === initialSite) ? initialSite! : (sites[0]?.id ?? ""),
  );
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [week, setWeek] = useState(preset ?? thisWeek);
  const [other, setOther] = useState(preset != null && preset !== thisWeek && preset !== lastWeek);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  // dernier chantier et dernier modèle utilisés sur ce téléphone
  useEffect(() => {
    const site = localStorage.getItem(SITE_KEY);
    const template = localStorage.getItem(TEMPLATE_KEY);
    if (!initialSite && site && sites.some((s) => s.id === site)) setSiteId(site);
    if (template && templates.some((x) => x.id === template)) setTemplateId(template);
  }, [initialSite, sites, templates]);

  const period = periodForWeek(periods, week);
  const uploads = useUploads({ siteId, periodId: period?.id ?? "", templateId, sheetDate: week });
  const ready = !!period && !!siteId && !!templateId;

  const weekButton = (value: string, label: string) => (
    <button
      type="button"
      aria-pressed={!other && week === value}
      onClick={() => {
        setOther(false);
        setWeek(value);
      }}
      className={cn(
        "min-h-14 rounded-lg border px-3 py-2 text-start text-sm transition-colors",
        !other && week === value
          ? "border-brand-600 bg-brand-50 text-brand-900 ring-1 ring-brand-600"
          : "border-slate-300 bg-white text-slate-700",
      )}
    >
      <span className="block font-medium">{label}</span>
      <span className="block text-xs text-slate-500">
        <WeekRange week={value} />
      </span>
    </button>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        {sites.length > 1 ? (
          <div>
            <Label htmlFor="site">{t("site")}</Label>
            <Select
              id="site"
              className="h-11"
              value={siteId}
              onChange={(e) => {
                setSiteId(e.target.value);
                localStorage.setItem(SITE_KEY, e.target.value);
              }}
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
        ) : (
          <p className="flex items-center gap-2 font-medium text-slate-900">
            <MapPin className="size-4 text-brand-600" /> {sites[0]?.name ?? t("noSite")}
          </p>
        )}

        <fieldset>
          <legend className="mb-1 text-sm font-medium text-slate-700">{t("week")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {weekButton(thisWeek, t("thisWeek"))}
            {weekButton(lastWeek, t("lastWeek"))}
          </div>
          {other ? (
            <div className="mt-3">
              <Label htmlFor="otherWeek">{t("otherDay")}</Label>
              <Input
                id="otherWeek"
                type="date"
                className="h-11"
                value={week}
                onChange={(e) => e.target.value && setWeek(mondayOf(e.target.value))}
              />
              <p className="mt-1 text-sm text-slate-600">
                {t("week")} <WeekRange week={week} />
              </p>
            </div>
          ) : (
            <button
              type="button"
              className="mt-1 min-h-11 text-sm text-brand-600 hover:underline"
              onClick={() => setOther(true)}
            >
              {t("otherWeek")}
            </button>
          )}
        </fieldset>

        {templates.length > 1 && (
          <div>
            <Label htmlFor="template">{t("template")}</Label>
            <Select
              id="template"
              className="h-11"
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value);
                localStorage.setItem(TEMPLATE_KEY, e.target.value);
              }}
            >
              {templates.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </div>
        )}
      </section>

      {!period && <p className="rounded-md bg-amber-50 p-4 text-sm text-amber-900">{t("closedWeek")}</p>}

      <PhotoPreview uploads={uploads} disabled={!ready} onRetake={() => camera.current?.click()} />

      {uploads.staged.length === 0 && (
        <div className="space-y-3">
          <button
            type="button"
            disabled={!ready}
            onClick={() => camera.current?.click()}
            className="flex w-full flex-col items-center gap-3 rounded-2xl bg-brand-700 px-6 py-10 text-white shadow-sm transition-colors hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50"
          >
            <Camera className="size-12" />
            <span className="text-lg font-semibold">{t("shoot")}</span>
          </button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="w-full text-sm"
            disabled={!ready}
            onClick={() => gallery.current?.click()}
          >
            <Images /> {t("gallery")}
          </Button>
          <p className="text-center text-xs text-slate-500">{t("tips")}</p>
        </div>
      )}

      <UploadList uploads={uploads} field />
      {uploads.items.length > 0 && (
        <Link href="/documents" className="block py-2 text-center text-sm text-brand-600 hover:underline">
          {t("follow")}
        </Link>
      )}

      {/* value vidée : reprendre exactement le même fichier doit redéclencher l'événement */}
      <input
        ref={camera}
        type="file"
        hidden
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          uploads.addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={gallery}
        type="file"
        hidden
        multiple
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={(e) => {
          uploads.addFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
