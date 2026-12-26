"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
}

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/**
 * Téléphone : les écrans du quotidien en bas, sous le pouce, le reste dans un panneau.
 * <dialog> natif : focus piégé, touche Échap et fond inerte sans code supplémentaire.
 */
export function MobileNav({
  main,
  more,
  titled,
  labels,
  user,
  children,
}: {
  main: NavItem[];
  more: { title: string; items: NavItem[] }[];
  titled: boolean;
  labels: { menu: string; close: string; navigation: string };
  user: { name: string; role: string };
  children: ReactNode;
}) {
  const pathname = usePathname();
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    panel.current?.close();
  }, [pathname]);

  const inMore =
    pathname.startsWith("/account") || more.some((g) => g.items.some((i) => isActive(pathname, i.href)));
  const slot =
    "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium [&_svg]:size-5";

  return (
    <>
      <nav
        aria-label={labels.navigation}
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        {main.map((i) => {
          const on = isActive(pathname, i.href);
          return (
            <Link
              key={i.href}
              href={i.href}
              aria-current={on ? "page" : undefined}
              className={cn(slot, on ? "text-brand-700" : "text-slate-500")}
            >
              {i.icon}
              <span className="max-w-full truncate">{i.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => panel.current?.showModal()}
          className={cn(slot, inMore ? "text-brand-700" : "text-slate-500")}
        >
          <Menu />
          {labels.menu}
        </button>
      </nav>

      <dialog
        ref={panel}
        aria-label={labels.menu}
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="mx-0 mb-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl bg-brand-900 p-0 text-brand-100 backdrop:bg-slate-900/50 md:hidden"
      >
        <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <div className="mb-3 flex items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="min-w-0 px-2">
              <p className="truncate font-medium text-white">{user.name}</p>
              <p className="text-xs text-brand-300">{user.role}</p>
            </div>
            <button
              type="button"
              aria-label={labels.close}
              onClick={() => panel.current?.close()}
              className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-white/10"
            >
              <X className="size-5" />
            </button>
          </div>
          {more.map((g) => (
            <ul key={g.title} aria-label={g.title} className="mb-3 border-b border-white/10 pb-3">
              {titled && <li className="px-3 pb-1 text-xs text-brand-300">{g.title}</li>}
              {g.items.map((i) => (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    // même page : le chemin ne change pas, l'effet ne fermerait pas le panneau
                    onClick={() => panel.current?.close()}
                    aria-current={isActive(pathname, i.href) ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 items-center gap-3 rounded-md px-3 text-sm [&_svg]:size-5",
                      isActive(pathname, i.href) ? "bg-white/10 font-medium text-white" : "text-brand-100",
                    )}
                  >
                    {i.icon}
                    {i.label}
                  </Link>
                </li>
              ))}
            </ul>
          ))}
          {children}
        </div>
      </dialog>
    </>
  );
}
