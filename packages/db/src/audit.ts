import type { Tx } from "./client";

const str = (v: unknown): string | null => {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

export interface AuditInput {
  userId: string | null;
  entity: string;
  entityId: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  reason?: string;
}

/** Une ligne d'audit par champ réellement modifié. */
export async function writeAudit(tx: Tx, { userId, entity, entityId, before, after, reason }: AuditInput) {
  const rows = Object.keys(after)
    .filter((k) => str(before[k]) !== str(after[k]))
    .map((field) => ({
      userId,
      entity,
      entityId,
      field,
      oldValue: str(before[field]),
      newValue: str(after[field]),
      reason: reason ?? null,
    }));
  if (rows.length) await tx.auditLog.createMany({ data: rows });
  return rows.length;
}

export async function logEvent(
  tx: Tx,
  userId: string | null,
  entity: string,
  entityId: string,
  field: string,
  value: unknown,
  reason?: string,
) {
  await tx.auditLog.create({
    data: { userId, entity, entityId, field, oldValue: null, newValue: str(value), reason: reason ?? null },
  });
}
