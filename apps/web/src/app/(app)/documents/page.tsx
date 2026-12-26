import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { prisma, type DocumentStatus, type Prisma } from "@pointage/db";
import { StatusBadge } from "@/components/status-badge";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser, siteScope } from "@/lib/session";
import { frDate, frDateTime } from "@/lib/utils";
import { MySheetsPage } from "./my-sheets-page";
import { errorText } from "@/lib/error-text";

export const metadata = { title: "Documents" };

const STATUSES: DocumentStatus[] = [
  "PROCESSING",
  "MAPPING_REQUIRED",
  "PREVIEW",
  "TO_REVIEW",
  "VALIDATED",
  "REJECTED",
  "FAILED",
];

function href(doc: { id: string; status: DocumentStatus }) {
  return doc.status === "MAPPING_REQUIRED" || doc.status === "PREVIEW"
    ? `/imports/${doc.id}/mapping`
    : `/documents/${doc.id}/review`;
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; site?: string; period?: string; q?: string; page?: string }>;
}) {
  const tc = await getTranslations("common");
  const user = await currentUser();
  if (user.role === "POINTEUR") return <MySheetsPage user={user} />;

  const sp = await searchParams;
  const t = await getTranslations("documents");
  const ts = await getTranslations("status");
  const locale = await getLocale();
  const page = Math.max(1, Number(sp.page) || 1);
  const scope = siteScope(user);

  const where: Prisma.DocumentWhereInput = {
    ...scope,
    ...(STATUSES.includes(sp.status as DocumentStatus) ? { status: sp.status as DocumentStatus } : {}),
    ...(sp.site
      ? { siteId: scope.siteId ? { in: scope.siteId.in.filter((s) => s === sp.site) } : sp.site }
      : {}),
    ...(sp.period ? { periodId: sp.period } : {}),
    ...(sp.q ? { filename: { contains: sp.q, mode: "insensitive" } } : {}),
  };

  const [docs, total, sites, periods] = await Promise.all([
    prisma.document.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 50,
      skip: (page - 1) * 50,
      include: {
        site: { select: { name: true } },
        period: { select: { label: true } },
        uploader: { select: { name: true, email: true } },
        _count: { select: { entries: true } },
      },
    }),
    prisma.document.count({ where }),
    prisma.site.findMany({ where: scope.siteId ? { id: scope.siteId } : {}, orderBy: { name: "asc" } }),
    prisma.payPeriod.findMany({ orderBy: { startDate: "desc" }, take: 12 }),
  ]);

  return (
    <>
      <PageHeader title={t("title")}>
        <span className="text-sm text-slate-500">{t("count", { n: total })}</span>
      </PageHeader>

      <form className="mb-4 grid gap-2 sm:grid-cols-5">
        <Input name="q" placeholder={t("search")} defaultValue={sp.q} />
        <Select name="status" defaultValue={sp.status ?? ""}>
          <option value="">{t("allStatuses")}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {ts(s)}
            </option>
          ))}
        </Select>
        <Select name="site" defaultValue={sp.site ?? ""}>
          <option value="">{tc("allSites")}</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select name="period" defaultValue={sp.period ?? ""}>
          <option value="">{tc("allPeriods")}</option>
          {periods.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline">
          {tc("filter")}
        </Button>
      </form>

      <Card>
        <Table>
          <thead>
            <tr>
              <Th>{tc("file")}</Th>
              <Th>{tc("type")}</Th>
              <Th>{tc("site")}</Th>
              <Th>{tc("period")}</Th>
              <Th>{tc("lines")}</Th>
              <Th>{t("sent")}</Th>
              <Th>{tc("status")}</Th>
            </tr>
          </thead>
          <tbody>
            {docs.length === 0 && <EmptyRow cols={7}>{t("empty")}</EmptyRow>}
            {docs.map((d) => (
              <tr key={d.id} className="hover:bg-slate-50">
                <Td className="max-w-xs">
                  <Link href={href(d)} className="block truncate text-brand-600 hover:underline">
                    {d.filename}
                  </Link>
                  {d.sheetDate && (
                    <span className="text-xs text-slate-400">
                      {tc("weekOf", { date: frDate(d.sheetDate) })}
                    </span>
                  )}
                  {d.error && (
                    <span className="block truncate text-xs text-red-600">{errorText(locale, d.error)}</span>
                  )}
                </Td>
                <Td>{d.source === "SCAN" ? tc("scan") : "Excel"}</Td>
                <Td>{d.site.name}</Td>
                <Td>{d.period.label}</Td>
                <Td className="tabular">{d._count.entries}</Td>
                <Td className="text-xs text-slate-500">
                  {frDateTime(d.createdAt)}
                  <br />
                  {d.uploader.name ?? d.uploader.email}
                </Td>
                <Td>
                  <StatusBadge status={d.status} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {total > 50 && (
        <div className="mt-4 flex justify-end gap-2 text-sm">
          {page > 1 && (
            <Link className="text-brand-600" href={{ query: { ...sp, page: page - 1 } }}>
              {t("previous")}
            </Link>
          )}
          {page * 50 < total && (
            <Link className="text-brand-600" href={{ query: { ...sp, page: page + 1 } }}>
              {t("next")}
            </Link>
          )}
        </div>
      )}
    </>
  );
}
