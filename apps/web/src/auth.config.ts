import type { NextAuthConfig } from "next-auth";
import { NextResponse } from "next/server";
import { can, permissionForPath, type Role } from "@pointage/shared";

// Partie compatible Edge (middleware) : pas de Prisma ni d'argon2 ici.
export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 }, // une journée de travail
  trustHost: true,
  providers: [],
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      if (pathname === "/login") return true;
      const isApi = pathname.startsWith("/api/");

      if (!auth?.user) {
        return isApi ? NextResponse.json({ error: "non authentifié" }, { status: 401 }) : false;
      }
      // mot de passe provisoire : rien d'autre tant qu'il n'est pas changé
      if (auth.user.mustChangePassword && pathname !== "/account") {
        return isApi
          ? NextResponse.json({ error: "mot de passe à changer" }, { status: 403 })
          : NextResponse.redirect(new URL("/account", request.nextUrl));
      }
      const perm = permissionForPath(pathname);
      if (perm && !can(auth.user.role, perm)) {
        return isApi
          ? NextResponse.json({ error: "accès refusé" }, { status: 403 })
          : NextResponse.redirect(new URL("/dashboard?denied=1", request.nextUrl));
      }
      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id as string;
        token.role = user.role;
        token.siteIds = user.siteIds;
        token.mustChange = user.mustChangePassword;
        // date d'ouverture, comparée côté serveur à users.sessions_valid_from
        token.since = Date.now();
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.uid as string;
      session.user.role = token.role as Role;
      session.user.siteIds = (token.siteIds as string[]) ?? [];
      session.user.mustChangePassword = !!token.mustChange;
      session.user.since = (token.since as number) ?? 0;
      return session;
    },
  },
} satisfies NextAuthConfig;
