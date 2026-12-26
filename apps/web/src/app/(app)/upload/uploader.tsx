"use client";

import { Camera, FileUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { periodForWeek } from "@pointage/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/form";
import { cn, currentMonday } from "@/lib/utils";
import type { UploadOptions } from "./capture";
import { PhotoPreview } from "./photo-preview";
import { UploadList } from "./upload-list";
import { useUploads } from "./use-uploads";

/** Dépôt au bureau : scans, photos et classeurs, par lots. */
export function Uploader({
  sites,
  periods,
  templates,
  initialSite,
  initialWeek,
}: UploadOptions & { initialSite?: string; initialWeek?: string }) {
  const firstWeek = initialWeek ?? currentMonday();
  const t = useTranslations("upload");
  const [siteId, setSiteId] = useState(initialSite ?? sites[0]?.id ?? "");
  const [sheetDate, setSheetDate] = useState(firstWeek);
  const [periodId, setPeriodId] = useState((periodForWeek(periods, firstWeek) ?? periods[0])?.id ?? "");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [dragging, setDragging] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploads = useUploads({ siteId, periodId, templateId, sheetDate });

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label htmlFor="site">Site</Label>
            <Select id="site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="period">Période</Label>
            <Select id="period" value={periodId} onChange={(e) => setPeriodId(e.target.value)}>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="template">{t("template")}</Label>
            <Select id="template" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.name}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-slate-400">Scans et photos uniquement</p>
          </div>
          <div>
            <Label htmlFor="sheetDate">{t("sheetDate")}</Label>
            <Input
              id="sheetDate"
              type="date"
              value={sheetDate}
              onChange={(e) => {
                setSheetDate(e.target.value);
                // la période suit la semaine ; elle reste modifiable juste à côté
                const p = e.target.value ? periodForWeek(periods, e.target.value) : null;
                if (p) setPeriodId(p.id);
              }}
            />
          </div>
        </CardContent>
      </Card>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          uploads.addFiles(e.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
          dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-white",
        )}
      >
        <FileUp className="size-10 text-slate-400" />
        <p className="text-slate-600">{t("drop")}</p>
        <p className="text-xs text-slate-400">PDF, JPG, PNG, XLSX, XLS, CSV · 25 Mo max</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={() => pickRef.current?.click()}>
            <FileUp /> {t("pick")}
          </Button>
          <Button type="button" variant="outline" onClick={() => cameraRef.current?.click()}>
            <Camera /> {t("camera")}
          </Button>
        </div>
        <input
          ref={pickRef}
          type="file"
          multiple
          hidden
          accept="image/*,application/pdf,.xlsx,.xls,.csv"
          onChange={(e) => {
            uploads.addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={cameraRef}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            uploads.addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <p className="max-w-md text-xs text-slate-400">
          Photo : feuille posée à plat, bien éclairée, sans ombre, cadrée en entier. Le scanner de bureau
          donne toujours un meilleur résultat.
        </p>
      </div>

      <PhotoPreview uploads={uploads} onRetake={() => cameraRef.current?.click()} />
      <UploadList uploads={uploads} />
    </div>
  );
}
