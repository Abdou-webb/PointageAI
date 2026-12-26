import { prisma } from "@pointage/db";
import { ROLE_LABELS } from "@pointage/shared";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { Passkeys } from "./passkeys";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Mon compte" };

export default async function AccountPage() {
  const user = await currentUser();
  const passkeys = await prisma.passkey.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, createdAt: true, lastUsedAt: true },
  });
  const pointeur = user.role === "POINTEUR";

  return (
    <>
      <PageHeader
        title="Mon compte"
        description={`${user.name ?? ""} · ${user.email} · ${ROLE_LABELS[user.role]}`}
      />
      {user.mustChangePassword && (
        <p className="mb-6 max-w-2xl rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Votre mot de passe est provisoire. Choisissez-en un nouveau pour accéder à l&apos;application.
        </p>
      )}
      <div className="max-w-2xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Mot de passe</CardTitle>
          </CardHeader>
          <CardContent>
            <PasswordForm email={user.email ?? ""} />
          </CardContent>
        </Card>

        {!user.mustChangePassword && (
          <Card>
            <CardHeader>
              <CardTitle>Face ID et empreinte</CardTitle>
            </CardHeader>
            <CardContent>
              <Passkeys
                rows={passkeys.map((p) => ({
                  id: p.id,
                  name: p.name,
                  createdAt: p.createdAt.toISOString(),
                  lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
                }))}
                explain={
                  pointeur
                    ? "Enregistrez votre téléphone pour vous connecter avec Face ID ou l'empreinte, sans mot de passe. La reconnaissance se fait sur le téléphone : aucune image du visage n'est envoyée au serveur."
                    : "Une fois un appareil enregistré, il sera demandé après le mot de passe à chaque connexion (double vérification). La reconnaissance se fait sur l'appareil : aucune donnée biométrique n'est envoyée au serveur. Enregistrez de préférence deux appareils."
                }
              />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
