"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { LOCALE_COOKIE } from "@/i18n/request";

export async function switchLocale() {
  const jar = await cookies();
  const next = jar.get(LOCALE_COOKIE)?.value === "ar" ? "fr" : "ar";
  jar.set(LOCALE_COOKIE, next, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/", "layout");
}
