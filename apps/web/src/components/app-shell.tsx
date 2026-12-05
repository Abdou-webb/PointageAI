import {
  CalendarCheck,
  ClipboardList,
  FileStack,
  KeyRound,
  Languages,
  LayoutDashboard,
  LogOut,
  ScrollText,
  Settings2,
  Sparkles,
  Table2,
  Upload,
  UserCog,
  Users,
} from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { can, ROLE_LABELS, type Permission, type Role } from "@pointage/shared";
import { signOut } from "@/auth";
import { switchLocale } from "@/app/actions";
import { Logo } from "./logo";
import { NavLink } from "./nav-link";

const NAV: { href: string; key: string; icon: React.ComponentType; perm?: Permission }[] = [
  { href: "/dashboard", key: "dashboard", icon: LayoutDashboard },
  { href: "/upload", key: "upload", icon: Upload, perm: "document:upload" },
  { href: "/documents", key: "documents", icon: FileStack, perm: "document:read" },
  { href: "/timesheets", key: "timesheets", icon: Table2, perm: "timesheet:read" },
  { href: "/assistant", key: "assistant", icon: Sparkles, perm: "assistant:use" },
  { href: "/periods", key: "periods", icon: CalendarCheck, perm: "timesheet:read" },
  { href: "/employees", key: "employees", icon: Users, perm: "employee:manage" },
  { href: "/settings/templates", key: "templates", icon: ClipboardList, perm: "template:manage" },
  { href: "/settings/rules", key: "rules", icon: Settings2, perm: "rules:manage" },
  { href: "/settings/users", key: "users", icon: UserCog, perm: "user:manage" },
  { href: "/audit", key: "audit", icon: ScrollText, perm: "audit:read" },
];

function initials(label: string) {
  const parts = label
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

const footerBtn =
  "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm text-brand-200 transition-colors hover:bg-white/5 hover:text-white [&_svg]:size-4";

function SessionActions({
  account,
  language,
  logout,
}: {
  account: string;
  language: string;
  logout: string;
}) {
  return (
    <>
      <Link href="/account" className={footerBtn}>
        <KeyRound />
        {account}
      </Link>
      <form action={switchLocale}>
        <button className={footerBtn}>
          <Languages />
          {language}
        </button>
      </form>
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/login" });
        }}
      >
        <button className={footerBtn}>
          <LogOut />
          {logout}
        </button>
      </form>
    </>
  );
}

export async function AppShell({
  user,
  children,
}: {
  user: { name?: string | null; email?: string | null; role: Role };
  children: React.ReactNode;
}) {
  const t = await getTranslations("nav");
  const items = NAV.filter((n) => !n.perm || can(user.role, n.perm));
  const display = user.name ?? user.email ?? "";

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex flex-col bg-brand-900 text-brand-100 md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0">
        <div className="flex items-center justify-between px-5 py-4 md:py-6">
          <Link href="/dashboard" aria-label="PointageAI">
            <Logo tone="light" />
          </Link>
        </div>

        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-y-auto md:pb-0">
          {items.map(({ href, key, icon: Icon }) => (
            <NavLink key={href} href={href}>
              <Icon />
              <span>{t(key as never)}</span>
            </NavLink>
          ))}
        </nav>

        <div className="hidden border-t border-white/10 p-3 md:block">
          <div className="mb-2 flex items-center gap-3 px-2 py-1">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">
              {initials(display)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{display}</p>
              <p className="truncate text-xs text-brand-300">{ROLE_LABELS[user.role]}</p>
            </div>
          </div>
          <SessionActions account={t("account")} language={t("language")} logout={t("logout")} />
        </div>

        {/* mobile : barre compacte, sans le bloc utilisateur */}
        <div className="flex gap-1 border-t border-white/10 px-3 py-2 md:hidden">
          <SessionActions account={t("account")} language={t("language")} logout={t("logout")} />
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
