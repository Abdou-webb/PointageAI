import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { can, isoDateSchema } from "@pointage/shared";
import { PageHeader } from "@/components/ui/card";
import { currentUser, siteScope } from "@/lib/session";
import { Capture } from "./capture";
import { Uploader } from "./uploader";

export const metadata = { title: "Déposer" };

export default async function UploadPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; week?: string }>;
}) {
  const user = await currentUser();
  const { site, week } = await searchParams;
  const t = await getTranslations("upload");
  const scope = siteScope(user);
  const excel = can(user.role, "excel:import");

  const [sites, periods, templates] = await Promise.all([
    prisma.site.findMany({
      where: scope.siteId ? { id: scope.siteId } : {},
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.payPeriod.findMany({
      where: { status: "OPEN" },
      orderBy: { startDate: "desc" },
      select: { id: true, label: true, startDate: true, endDate: true },
    }),
    prisma.sheetTemplate.findMany({
      where: { kind: "SCAN" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const options = {
    sites,
    templates,
    periods: periods.map((p) => ({
      id: p.id,
      label: p.label,
      start: p.startDate.toISOString().slice(0, 10),
      end: p.endDate.toISOString().slice(0, 10),
    })),
  };

  const initial = {
    initialSite: sites.some((s) => s.id === site) ? site : undefined,
    initialWeek: isoDateSchema.safeParse(week).success && !isNaN(Date.parse(week!)) ? week : undefined,
  };

  return (
    <>
      <PageHeader title={t("title")}>
        {excel && (
          <a href="/api/templates/excel-model" className="text-sm text-brand-600 hover:underline">
            {t("officialModel")}
          </a>
        )}
      </PageHeader>
      {periods.length === 0 ? (
        <p className="rounded-md bg-amber-50 p-4 text-sm text-amber-800">{t("noPeriod")}</p>
      ) : excel ? (
        <Uploader {...options} {...initial} />
      ) : (
        <Capture {...options} {...initial} />
      )}
    </>
  );
}
