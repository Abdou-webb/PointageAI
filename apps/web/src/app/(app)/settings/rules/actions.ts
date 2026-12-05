"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma, RULES_SETTING_KEY, writeAudit } from "@pointage/db";
import { NON_AGRICOLE, resolveConfig, type RuleConfig } from "@pointage/rules";
import { isoDateSchema } from "@pointage/shared";
import { runAction } from "@/lib/action";
import { requirePermission } from "@/lib/session";

const rate = z.union([z.literal(25), z.literal(50), z.literal(100)]);
const minutes = z.number().int().min(0).max(1439);

const rulesSchema = z.object({
  weeklyLegalHours: z.number().min(20).max(60),
  dayStart: minutes,
  nightStart: minutes,
  weeklyRestDay: z.number().int().min(0).max(6),
  weekStartsOn: z.number().int().min(0).max(6),
  rates: z.object({ dayWorkday: rate, nightWorkday: rate, dayRest: rate, nightRest: rate }),
  holidayWork: z.enum(["workday", "rest"]),
  alerts: z.object({
    maxDailyHours: z.number().min(1).max(24),
    maxWeeklyHours: z.number().min(1).max(120),
    annualOvertimeCap: z.number().min(0).max(2000).nullable(),
  }),
  hourlyDivisor: z.number().min(100).max(260),
}) satisfies z.ZodType<RuleConfig>;

export async function saveRules(input: RuleConfig) {
  return runAction("saveRules", async () => {
    const user = await requirePermission("rules:manage");
    const cfg = rulesSchema.parse(input);
    const prev = await prisma.setting.findUnique({ where: { key: RULES_SETTING_KEY } });
    const before = resolveConfig(NON_AGRICOLE, prev?.value as Partial<RuleConfig> | null);
    await prisma.$transaction(async (tx) => {
      await tx.setting.upsert({
        where: { key: RULES_SETTING_KEY },
        update: { value: cfg, updatedBy: user.id },
        create: { key: RULES_SETTING_KEY, value: cfg, updatedBy: user.id },
      });
      await writeAudit(tx, {
        userId: user.id,
        entity: "setting",
        entityId: RULES_SETTING_KEY,
        before: { rules: before },
        after: { rules: cfg },
      });
    });
    revalidatePath("/settings/rules");
  });
}

export async function setSitePreset(siteId: string, preset: "NON_AGRICOLE" | "AGRICOLE") {
  return runAction("setSitePreset", async () => {
    const user = await requirePermission("rules:manage");
    const site = await prisma.site.findUniqueOrThrow({ where: { id: siteId } });
    const before = (site.rules as { preset?: string } | null)?.preset ?? "NON_AGRICOLE";
    await prisma.site.update({
      where: { id: siteId },
      data: { rules: { ...((site.rules as object) ?? {}), preset } },
    });
    await writeAudit(prisma, {
      userId: user.id,
      entity: "site",
      entityId: siteId,
      before: { preset: before },
      after: { preset },
    });
    revalidatePath("/settings/rules");
  });
}

const holidaySchema = z.object({
  date: isoDateSchema,
  label: z.string().trim().min(2).max(80),
  kind: z.enum(["NATIONAL", "RELIGIEUX"]),
});

export async function addHoliday(input: z.infer<typeof holidaySchema>) {
  return runAction("addHoliday", async () => {
    const user = await requirePermission("rules:manage");
    const h = holidaySchema.parse(input);
    const date = new Date(`${h.date}T00:00:00Z`);
    await prisma.holiday.upsert({
      where: { date },
      update: { label: h.label, kind: h.kind },
      create: { date, label: h.label, kind: h.kind },
    });
    await writeAudit(prisma, {
      userId: user.id,
      entity: "holiday",
      entityId: h.date,
      before: {},
      after: { label: h.label, kind: h.kind },
    });
    revalidatePath("/settings/rules");
  });
}

export async function deleteHoliday(date: string) {
  return runAction("deleteHoliday", async () => {
    const user = await requirePermission("rules:manage");
    const d = new Date(`${isoDateSchema.parse(date)}T00:00:00Z`);
    const h = await prisma.holiday.delete({ where: { date: d } });
    await writeAudit(prisma, {
      userId: user.id,
      entity: "holiday",
      entityId: date,
      before: { label: h.label },
      after: { label: null },
    });
    revalidatePath("/settings/rules");
  });
}
