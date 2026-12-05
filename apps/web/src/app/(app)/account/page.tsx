import { ROLE_LABELS } from "@pointage/shared";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Mon compte" };

export default async function AccountPage() {
  const user = await currentUser();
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
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Mot de passe</CardTitle>
        </CardHeader>
        <CardContent>
          <PasswordForm email={user.email ?? ""} />
        </CardContent>
      </Card>
    </>
  );
}
