import {
  CalendarCheck,
  CalendarSearch,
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
import { can, type Permission, type Role } from "@pointage/shared";
import { signOut } from "@/auth";
import { switchLocale } from "@/app/actions";
import { Logo } from "./logo";
import { MobileNav, type NavItem } from "./mobile-nav";
import { NavLink } from "./nav-link";

interface Entry {
  href: string;
  key: string;
  icon: React.ComponentType;
  perm?: Permission;
}

const NAV: { group: string; items: Entry[] }[] = [
  {
    group: "groupDaily",
    items: [
      { href: "/dashboard", key: "dashboard", icon: LayoutDashboard },
      { href: "/upload", key: "upload", icon: Upload, perm: "document:upload" },
      { href: "/documents", key: "documents", icon: FileStack, perm: "document:read" },
      { href: "/tracking", key: "coverage", icon: CalendarSearch, perm: "timesheet:read" },
      { href: "/timesheets", key: "timesheets", icon: Table2, perm: "timesheet:read" },
      { href: "/assistant", key: "assistant", icon: Sparkles, perm: "assistant:use" },
    ],
  },
  {
    group: "groupPayroll",
    items: [
      { href: "/periods", key: "periods", icon: CalendarCheck, perm: "timesheet:read" },
      { href: "/employees", key: "employees", icon: Users, perm: "employee:manage" },
    ],
  },
  {
    group: "groupAdmin",
    items: [
      { href: "/settings/templates", key: "templates", icon: ClipboardList, perm: "template:manage" },
      { href: "/settings/rules", key: "rules", icon: Settings2, perm: "rules:manage" },
      { href: "/settings/users", key: "users", icon: UserCog, perm: "user:manage" },
      { href: "/audit", key: "audit", icon: ScrollText, perm: "audit:read" },
    ],
  },
];

// barre du bas sur téléphone, dans cet ordre ; le reste passe dans le menu
const MOBILE_MAIN = ["dashboard", "upload", "documents", "timesheets"];

function initials(label: string) {
  const parts = label
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

const footerBtn =
  "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm max-md:min-h-12 text-brand-200 transition-colors hover:bg-white/5 hover:text-white [&_svg]:size-4";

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
  const role = (await getTranslations("roles"))(user.role);
  const display = user.name ?? user.email ?? "";
  const label = (key: string) =>
    t((key === "documents" && user.role === "POINTEUR" ? "mySheets" : key) as never);
  const groups = NAV.map(({ group, items }) => ({
    title: t(group),
    items: items
      .filter((n) => !n.perm || can(user.role, n.perm))
      .map(({ href, key, icon: Icon }): NavItem & { key: string } => ({
        key,
        href,
        label: label(key),
        icon: <Icon />,
      })),
  })).filter((g) => g.items.length > 0);
  // un seul groupe (pointeur) : pas de titre
  const titled = groups.length > 1;
  const main = groups
    .flatMap((g) => g.items)
    .filter((n) => MOBILE_MAIN.includes(n.key))
    // « Tableau de bord » ne tient pas dans la barre du bas
    .map((n) => (n.key === "dashboard" ? { ...n, label: t("home") } : n));
  const more = groups
    .map((g) => ({ ...g, items: g.items.filter((n) => !MOBILE_MAIN.includes(n.key)) }))
    .filter((g) => g.items.length > 0);
  const actions = <SessionActions account={t("account")} language={t("language")} logout={t("logout")} />;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <header className="bg-brand-900 px-4 py-3 md:hidden print:hidden">
        <Link href="/dashboard" aria-label="PointageAI" className="inline-block">
          <Logo tone="light" />
        </Link>
      </header>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-brand-900 text-brand-100 md:flex">
        <div className="flex items-center justify-between px-5 py-6">
          <Link href="/dashboard" aria-label="PointageAI">
            <Logo tone="light" />
          </Link>
        </div>

        <nav className="flex flex-1 flex-col gap-3 overflow-y-auto px-3">
          {groups.map((g) => (
            <div key={g.title} className="flex flex-col gap-0.5">
              {titled && <p className="px-3 text-xs text-brand-300">{g.title}</p>}
              {g.items.map((n) => (
                <NavLink key={n.href} href={n.href}>
                  {n.icon}
                  <span>{n.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="mb-2 flex items-center gap-3 px-2 py-1">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">
              {initials(display)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white">{display}</p>
              <p className="truncate text-xs text-brand-300">{role}</p>
            </div>
          </div>
          {actions}
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 pb-24 pt-6 md:px-10 md:py-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
      <MobileNav
        main={main}
        more={more}
        titled={titled}
        labels={{ menu: t("menu"), close: t("close"), navigation: t("navigation") }}
        user={{ name: display, role: role }}
      >
        {actions}
      </MobileNav>
    </div>
  );
}
