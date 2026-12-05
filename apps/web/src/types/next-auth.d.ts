import type { DefaultSession } from "next-auth";
import type { Role } from "@pointage/shared";

declare module "next-auth" {
  interface User {
    role: Role;
    siteIds: string[];
    mustChangePassword: boolean;
  }
  interface Session {
    user: {
      id: string;
      role: Role;
      siteIds: string[];
      mustChangePassword: boolean;
      since: number;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: Role;
    siteIds?: string[];
    mustChange?: boolean;
    since?: number;
  }
}
