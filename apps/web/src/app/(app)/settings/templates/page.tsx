import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { scanLayoutSchema } from "@pointage/shared";
import { buttonVariants } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDateTime } from "@/lib/utils";

export const metadata = { title: "Modèles de fiches" };

export default async function TemplatesPage() {
  const t = await getTranslations("templates");
  const tc = await getTranslations("common");
  await currentUser();
  const [templates, sites] = await Promise.all([
    prisma.sheetTemplate.findMany({
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      include: { _count: { select: { documents: true } } },
    }),
    prisma.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <>
      <PageHeader title={t("title")}>
        <Link href="/settings/templates/new" className={buttonVariants({ size: "sm" })}>
          {t("newPaper")}
        </Link>
      </PageHeader>
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>{tc("name")}</Th>
              <Th>{tc("type")}</Th>
              <Th>{t("detail")}</Th>
              <Th>{t("documents")}</Th>
              <Th>{t("modified")}</Th>
              <Th>{tc("actions")}</Th>
            </tr>
          </thead>
          <tbody>
            {templates.length === 0 && <EmptyRow cols={6}>{t("empty")}</EmptyRow>}
            {templates.map((tpl) => {
              const layout = tpl.kind === "SCAN" ? scanLayoutSchema.safeParse(tpl.layout) : null;
              return (
                <tr key={tpl.id}>
                  <Td className="font-medium">{tpl.name}</Td>
                  <Td>{tpl.kind === "SCAN" ? t("paper") : t("excel")}</Td>
                  <Td className="text-xs text-slate-500">
                    {layout?.success
                      ? t(layout.data.nightShift ? "sizeNight" : "size", {
                          rows: layout.data.rowCount,
                          cols: layout.data.columns.length,
                        })
                      : tpl.fingerprint
                        ? t("fingerprint", { id: tpl.fingerprint.slice(0, 8) })
                        : ""}
                  </Td>
                  <Td className="tabular">{tpl._count.documents}</Td>
                  <Td className="text-xs">{frDateTime(tpl.updatedAt)}</Td>
                  <Td>
                    {tpl.kind === "SCAN" && (
                      <div className="flex flex-wrap gap-3 text-sm">
                        <Link
                          className="text-brand-600 hover:underline"
                          href={`/settings/templates/${tpl.id}`}
                        >
                          {tc("edit")}
                        </Link>
                        <details className="relative">
                          <summary className="cursor-pointer text-brand-600">{t("print")}</summary>
                          <div className="absolute z-10 mt-1 w-56 rounded-md border border-slate-200 bg-white p-2 shadow-lg">
                            <Link
                              className="block rounded px-2 py-1 hover:bg-slate-100"
                              href={`/print/templates/${tpl.id}`}
                              target="_blank"
                            >
                              {t("blank")}
                            </Link>
                            {sites.map((s) => (
                              <Link
                                key={s.id}
                                className="block rounded px-2 py-1 hover:bg-slate-100"
                                href={`/print/templates/${tpl.id}?site=${s.id}`}
                                target="_blank"
                              >
                                {t("prefilled", { site: s.name })}
                              </Link>
                            ))}
                          </div>
                        </details>
                      </div>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
      <p className="mt-3 text-xs text-slate-500">{t("help")}</p>
    </>
  );
}
