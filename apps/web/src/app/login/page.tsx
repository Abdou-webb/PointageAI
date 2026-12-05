import { CheckCircle2, ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/logo";
import { LoginForm } from "./login-form";

export const metadata = { title: "Connexion" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; changed?: string; expired?: string }>;
}) {
  const t = await getTranslations("login");
  const { callbackUrl, changed, expired } = await searchParams;
  const notice = changed ? t("changed") : expired ? t("expired") : null;
  // seules les redirections internes sont acceptées
  const next = callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/dashboard";
  const features = [t("feature1"), t("feature2"), t("feature3")];

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="hidden flex-col justify-between bg-brand-900 p-12 text-brand-100 lg:flex">
        <Logo tone="light" />
        <div className="max-w-md">
          <h2 className="text-3xl font-semibold leading-tight text-white">{t("tagline")}</h2>
          <ul className="mt-8 space-y-4">
            {features.map((f) => (
              <li key={f} className="flex gap-3 text-sm leading-relaxed">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-teal-300" />
                {f}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-brand-300">© {new Date().getFullYear()} PointageAI</p>
      </section>

      <section className="flex items-center justify-center bg-white p-6">
        <div className="w-full max-w-sm">
          <Logo className="mb-10 lg:hidden" />
          <h1 className="text-2xl font-semibold text-slate-900">{t("title")}</h1>
          <p className="mb-8 mt-1 text-sm text-slate-500">{t("subtitle")}</p>
          {notice && (
            <p className="mb-5 rounded-md border border-brand-100 bg-brand-50 px-3 py-2 text-sm text-brand-800">
              {notice}
            </p>
          )}
          <LoginForm next={next} />
          <p className="mt-8 flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="size-4 shrink-0" />
            {t("restricted")}
          </p>
        </div>
      </section>
    </div>
  );
}
