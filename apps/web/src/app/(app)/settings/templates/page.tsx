import Link from "next/link";
import { prisma } from "@pointage/db";
import { scanLayoutSchema } from "@pointage/shared";
import { buttonVariants } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { EmptyRow, Table, Td, Th } from "@/components/ui/table";
import { currentUser } from "@/lib/session";
import { frDateTime } from "@/lib/utils";

export const metadata = { title: "Modèles de fiches" };

export default async function TemplatesPage() {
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
      <PageHeader title="Modèles de fiches">
        <Link href="/settings/templates/new" className={buttonVariants({ size: "sm" })}>
          Nouveau modèle papier
        </Link>
      </PageHeader>
      <Card>
        <Table>
          <thead>
            <tr>
              <Th>Nom</Th>
              <Th>Type</Th>
              <Th>Détail</Th>
              <Th>Documents</Th>
              <Th>Modifié</Th>
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody>
            {templates.length === 0 && <EmptyRow cols={6}>Aucun modèle.</EmptyRow>}
            {templates.map((t) => {
              const layout = t.kind === "SCAN" ? scanLayoutSchema.safeParse(t.layout) : null;
              return (
                <tr key={t.id}>
                  <Td className="font-medium">{t.name}</Td>
                  <Td>{t.kind === "SCAN" ? "Fiche papier" : "Format Excel"}</Td>
                  <Td className="text-xs text-slate-500">
                    {layout?.success
                      ? `${layout.data.rowCount} lignes, ${layout.data.columns.length} colonnes${layout.data.nightShift ? ", poste de nuit" : ""}`
                      : t.fingerprint
                        ? `empreinte ${t.fingerprint.slice(0, 8)}`
                        : ""}
                  </Td>
                  <Td className="tabular">{t._count.documents}</Td>
                  <Td className="text-xs">{frDateTime(t.updatedAt)}</Td>
                  <Td>
                    {t.kind === "SCAN" && (
                      <div className="flex flex-wrap gap-3 text-sm">
                        <Link className="text-brand-600 hover:underline" href={`/settings/templates/${t.id}`}>
                          Modifier
                        </Link>
                        <details className="relative">
                          <summary className="cursor-pointer text-brand-600">Imprimer</summary>
                          <div className="absolute z-10 mt-1 w-56 rounded-md border border-slate-200 bg-white p-2 shadow-lg">
                            <Link
                              className="block rounded px-2 py-1 hover:bg-slate-100"
                              href={`/print/templates/${t.id}`}
                              target="_blank"
                            >
                              Fiche vierge
                            </Link>
                            {sites.map((s) => (
                              <Link
                                key={s.id}
                                className="block rounded px-2 py-1 hover:bg-slate-100"
                                href={`/print/templates/${t.id}?site=${s.id}`}
                                target="_blank"
                              >
                                Pré-remplie — {s.name}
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
      <p className="mt-3 text-xs text-slate-500">
        Les formats Excel sont créés depuis l&apos;écran d&apos;import, à la première association de colonnes.
        La fiche imprimée depuis l&apos;application respecte exactement la géométrie du modèle : c&apos;est ce
        qui donne la meilleure lecture.
      </p>
    </>
  );
}
