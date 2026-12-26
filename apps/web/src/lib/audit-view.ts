import "server-only";
import type { useTranslations } from "next-intl";
import { prisma, type AuditLog } from "@pointage/db";
import { formatTime, ROLES } from "@pointage/shared";
import { frDate, frDateTime } from "./utils";

export const AUDIT_ENTITIES = [
  "timesheet_entry",
  "document",
  "pay_period",
  "export",
  "employee",
  "sheet_template",
  "setting",
  "holiday",
  "site",
  "user",
  "assistant",
] as const;

type T = ReturnType<typeof useTranslations>;
type Row = Pick<AuditLog, "entity" | "entityId" | "field" | "oldValue" | "newValue">;

const ISO = /^\d{4}-\d{2}-\d{2}(T|$)/;

function parse(v: string): unknown {
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/** Remplace identifiants et codes du journal par des noms ; ce qui est inconnu s'affiche tel quel. */
export async function auditView(rows: Row[], t: { audit: T; status: T; roles: T; rules: T }) {
  const ids = (entity: string) => [
    ...new Set(rows.filter((r) => r.entity === entity).map((r) => r.entityId)),
  ];
  const values = (field: string) =>
    rows.filter((r) => r.field === field).flatMap((r) => [r.oldValue, r.newValue].filter((v) => v != null));

  const [entries, documents, periods, exports, employees, templates, sites, users] = await Promise.all([
    prisma.timesheetEntry.findMany({
      where: { id: { in: ids("timesheet_entry") } },
      select: { id: true, workDate: true, rawMatricule: true, employee: { select: { matricule: true } } },
    }),
    prisma.document.findMany({
      where: { id: { in: ids("document") } },
      select: { id: true, filename: true },
    }),
    prisma.payPeriod.findMany({
      where: { id: { in: ids("pay_period") } },
      select: { id: true, label: true },
    }),
    prisma.export.findMany({
      where: { id: { in: ids("export") } },
      select: { id: true, format: true, period: { select: { label: true } } },
    }),
    prisma.employee.findMany({
      where: { id: { in: [...ids("employee"), ...values("employeeId")] } },
      select: { id: true, matricule: true, fullName: true },
    }),
    prisma.sheetTemplate.findMany({
      where: { id: { in: ids("sheet_template") } },
      select: { id: true, name: true },
    }),
    prisma.site.findMany({ select: { id: true, name: true } }),
    prisma.user.findMany({
      where: { id: { in: [...ids("user"), ...ids("assistant")] } },
      select: { id: true, name: true, email: true },
    }),
  ]);

  const names = new Map<string, string>([
    ...entries.map((e): [string, string] => [
      e.id,
      `${e.employee?.matricule ?? e.rawMatricule ?? "?"} · ${frDate(e.workDate)}`,
    ]),
    ...documents.map((d): [string, string] => [d.id, d.filename]),
    ...periods.map((p): [string, string] => [p.id, p.label]),
    ...exports.map((e): [string, string] => [e.id, `${e.period.label} · ${e.format.toUpperCase()}`]),
    ...employees.map((e): [string, string] => [e.id, `${e.matricule} · ${e.fullName}`]),
    ...templates.map((m): [string, string] => [m.id, m.name]),
    ...sites.map((s): [string, string] => [s.id, s.name]),
    ...users.map((u): [string, string] => [u.id, u.name ?? u.email]),
  ]);

  const translated = (space: T, key: string, raw: string) => (space.has(key) ? space(key) : raw);

  return {
    entity: (key: string) => translated(t.audit, `entity.${key}`, key),
    field: (key: string) => translated(t.audit, `fields.${key}`, key),
    /** null pour un réglage unique ou un import groupé, qui n'a pas de nom propre */
    name({ entity, entityId }: Row) {
      if (entity === "setting" || entityId === "*") return null;
      if (entity === "holiday") return frDate(entityId);
      return names.get(entityId) ?? t.audit("deletedItem");
    },
    value(field: string, v: string | null): string | null {
      if (v == null) return null;
      if (v === "true") return t.audit("yes");
      if (v === "false") return t.audit("no");
      switch (field) {
        case "timeIn":
        case "timeOut":
          return /^\d+$/.test(v) ? formatTime(Number(v)) : v;
        case "status":
          return translated(t.status, v, v);
        case "role":
          return (ROLES as readonly string[]).includes(v) ? t.roles(v) : v;
        case "siteId":
        case "employeeId":
          return names.get(v) ?? t.audit("deletedItem");
        case "siteIds": {
          const list = parse(v);
          return Array.isArray(list) ? list.map((id) => names.get(String(id)) ?? "?").join(", ") || "—" : v;
        }
        case "login":
          return translated(t.audit, `login.${v.replace("+", "_")}`, v);
        case "preset":
          return t.rules(v === "AGRICOLE" ? "agri" : "nonAgri");
        case "kind":
          return t.rules(v === "RELIGIEUX" ? "religious" : "national");
        case "created": {
          const account = parse(v) as { email?: string; role?: string } | null;
          return account?.email && account.role ? `${account.email} · ${t.roles(account.role)}` : v;
        }
      }
      if (ISO.test(v)) return v.length > 10 && !v.includes("T00:00:00") ? frDateTime(new Date(v)) : frDate(v);
      return v.startsWith("{") || v.startsWith("[") ? t.audit("details") : v;
    },
  };
}
