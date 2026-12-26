import { getTranslations } from "next-intl/server";
import { prisma } from "@pointage/db";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { Passkeys } from "./passkeys";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Mon compte" };

export default async function AccountPage() {
  const t = await getTranslations("account");
  const tr = await getTranslations("roles");
  const user = await currentUser();
  const passkeys = await prisma.passkey.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true },
  });
  const pointeur = user.role === "POINTEUR";

  return (
    <>
      <PageHeader title={t("title")} description={`${user.name ?? ""} · ${user.email} · ${tr(user.role)}`} />
      {user.mustChangePassword && (
        <p className="mb-6 max-w-2xl rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t("temporary")}
        </p>
      )}
      <div className="max-w-2xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("password")}</CardTitle>
          </CardHeader>
          <CardContent>
            <PasswordForm email={user.email ?? ""} />
          </CardContent>
        </Card>

        {!user.mustChangePassword && (
          <Card>
            <CardHeader>
              <CardTitle>{t("faceId")}</CardTitle>
            </CardHeader>
            <CardContent>
              <Passkeys
                rows={passkeys.map((p) => ({
                  id: p.id,
                  name: p.name,
                  createdAt: p.createdAt.toISOString(),
                  lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
                }))}
                explain={pointeur ? t("explainPointeur") : t("explainOffice")}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
