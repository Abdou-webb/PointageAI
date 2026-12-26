import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import QRCode from "qrcode";
import { prisma } from "@pointage/db";
import { qrPayload, scanLayoutSchema, type ScanColumn } from "@pointage/shared";
import { canSeeSite, currentUser } from "@/lib/session";
import { currentMonday, frDate } from "@/lib/utils";
import { PrintButton } from "./print-button";

export const metadata = { title: "Fiche à imprimer" };

const DAY_LABEL = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const FIELD_LABEL: Record<string, string> = {
  matricule: "Matricule",
  full_name: "Nom et prénom",
  time_in: "Entrée",
  time_out: "Sortie",
  break: "Pause",
  absence: "Abs.",
  overtime: "HS",
  signature: "Signature",
  ignore: "",
};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export default async function PrintTemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ site?: string; week?: string }>;
}) {
  const t = await getTranslations("print");
  const user = await currentUser();
  const { id } = await params;
  const sp = await searchParams;
  const tpl = await prisma.sheetTemplate.findUnique({ where: { id } });
  const parsed = tpl?.kind === "SCAN" ? scanLayoutSchema.safeParse(tpl.layout) : null;
  if (!tpl || !parsed?.success) notFound();
  const layout = parsed.data;

  const week = /^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? "") ? sp.week! : currentMonday();
  const site =
    sp.site && canSeeSite(user, sp.site) ? await prisma.site.findUnique({ where: { id: sp.site } }) : null;
  const employees = site
    ? await prisma.employee.findMany({
        where: { siteId: site.id, active: true },
        orderBy: { fullName: "asc" },
        select: { matricule: true, fullName: true },
      })
    : [];

  // une feuille par tranche de rowCount employés (au moins une feuille vierge)
  const chunks: (typeof employees)[] = [];
  for (let i = 0; i < Math.max(1, employees.length); i += layout.rowCount)
    chunks.push(employees.slice(i, i + layout.rowCount));
  const qr = site
    ? await QRCode.toString(qrPayload(tpl.id, site.id, week), {
        type: "svg",
        margin: 0,
        errorCorrectionLevel: "M",
      })
    : null;

  const { table, headerRows, rowCount, columns } = layout;
  const nRows = headerRows + rowCount;
  const cellStyle = (c: ScanColumn) => ({ left: `${c.x0 * 100}%`, width: `${(c.x1 - c.x0) * 100}%` });

  return (
    <>
      <style>{`
        @page { size: A4 portrait; margin: 0; }
        @media print { .no-print { display: none !important; } body { background: white; } .sheet { box-shadow: none; margin: 0; } }
        .sheet { width: 210mm; height: 297mm; position: relative; background: white; margin: 10mm auto; box-shadow: 0 1px 6px rgba(0,0,0,.15); page-break-after: always; overflow: hidden; font-family: Arial, sans-serif; color: #000; }
      `}</style>
      <div className="no-print mx-auto flex max-w-[210mm] flex-wrap items-center gap-3 p-4 text-sm">
        <form className="flex flex-wrap items-center gap-2">
          {site && <input type="hidden" name="site" value={site.id} />}
          <label>
            {t("week")}{" "}
            <input type="date" name="week" defaultValue={week} className="rounded border px-2 py-1" />
          </label>
          <button className="rounded border px-3 py-1">{t("apply")}</button>
        </form>
        <PrintButton label={t("print")} />
        <span className="text-slate-500">{t("scale")}</span>
      </div>

      {chunks.map((rows, sheetIdx) => (
        // la feuille reste en français et de gauche à droite : l'OCR attend ce tracé
        <div key={sheetIdx} className="sheet" dir="ltr">
          <div
            style={{
              position: "absolute",
              left: `${table.x0 * 100}%`,
              top: "4%",
              width: `${(table.x1 - table.x0) * 100}%`,
              height: `${(table.y0 - 0.05) * 100}%`,
            }}
          >
            <div style={{ fontSize: "16pt", fontWeight: 700 }}>FICHE DE POINTAGE — {tpl.name}</div>
            <div style={{ fontSize: "10pt", marginTop: "3mm", lineHeight: 1.8 }}>
              Site : <b>{site?.name ?? "______________________"}</b>
              <br />
              Semaine du <b>{frDate(week)}</b> au <b>{frDate(addDays(week, 6))}</b>
              {chunks.length > 1 && (
                <span>
                  {" "}
                  — feuille {sheetIdx + 1}/{chunks.length}
                </span>
              )}
              <br />
              Chef d&apos;équipe : ______________________
            </div>
            {qr && (
              <div
                style={{ position: "absolute", right: 0, top: 0, width: "24mm", height: "24mm" }}
                dangerouslySetInnerHTML={{ __html: qr }}
              />
            )}
          </div>

          <div
            style={{
              position: "absolute",
              left: `${table.x0 * 100}%`,
              top: `${table.y0 * 100}%`,
              width: `${(table.x1 - table.x0) * 100}%`,
              height: `${(table.y1 - table.y0) * 100}%`,
              border: "1.2pt solid #000",
            }}
          >
            {Array.from({ length: nRows - 1 }, (_, i) => (
              <div
                key={`r${i}`}
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: `${((i + 1) / nRows) * 100}%`,
                  borderTop: i + 1 === headerRows ? "1.2pt solid #000" : "0.6pt solid #000",
                }}
              />
            ))}
            {columns.slice(1).map((c) => (
              <div
                key={`c${c.key}`}
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: `${c.x0 * 100}%`,
                  borderLeft: c.field === "time_in" ? "1.2pt solid #000" : "0.6pt solid #000",
                }}
              />
            ))}

            {/* en-têtes : jour sur la 1re ligne, champ sur la dernière ligne d'en-tête */}
            {headerRows > 0 &&
              columns.map((c) => (
                <div
                  key={`h${c.key}`}
                  style={{
                    position: "absolute",
                    top: 0,
                    height: `${(headerRows / nRows) * 100}%`,
                    ...cellStyle(c),
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    alignItems: "center",
                    fontSize: "6.5pt",
                    fontWeight: 700,
                    textAlign: "center",
                    lineHeight: 1.15,
                  }}
                >
                  {c.day != null && c.field === "time_in" && (
                    <span>
                      {DAY_LABEL[c.day]?.slice(0, 3)} {frDate(addDays(week, c.day)).slice(0, 5)}
                    </span>
                  )}
                  <span>{FIELD_LABEL[c.field]}</span>
                </div>
              ))}

            {rows.map((e, r) =>
              columns
                .filter((c) => c.field === "matricule" || c.field === "full_name")
                .map((c) => (
                  <div
                    key={`${r}-${c.key}`}
                    style={{
                      position: "absolute",
                      top: `${((headerRows + r) / nRows) * 100}%`,
                      height: `${(1 / nRows) * 100}%`,
                      ...cellStyle(c),
                      display: "flex",
                      alignItems: "center",
                      padding: "0 1.2mm",
                      fontSize: c.field === "matricule" ? "9pt" : "7.5pt",
                      fontWeight: c.field === "matricule" ? 700 : 400,
                      overflow: "hidden",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {c.field === "matricule" ? e.matricule : e.fullName}
                  </div>
                )),
            )}
          </div>

          <div
            style={{
              position: "absolute",
              left: `${table.x0 * 100}%`,
              top: `${(table.y1 + 0.01) * 100}%`,
              fontSize: "7pt",
              width: `${(table.x1 - table.x0) * 100}%`,
            }}
          >
            Heures au format 08:30. Codes absence : A absence, CP congé, M maladie, AT accident du travail, F
            férié. Écrire un chiffre par case, sans déborder. Ne pas plier ni agrafer sur le tableau.
          </div>
        </div>
      ))}
    </>
  );
}
