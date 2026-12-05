import { Prisma } from "@prisma/client";
import type { Tx } from "./client";

export interface EmployeeMatch {
  employeeId: string | null;
  /** 1 = matricule exact ; sinon similarité trigram du nom */
  score: number;
  method: "matricule" | "name" | null;
}

const NAME_MIN_SIMILARITY = 0.45;
// deux homonymes proches (AMRANI Said / AMRANI Saad) : on ne tranche pas
const NAME_MIN_MARGIN = 0.08;

export async function matchEmployee(
  tx: Tx,
  input: { matricule?: string | null; name?: string | null; siteId?: string | null },
): Promise<EmployeeMatch> {
  const mat = input.matricule?.trim().toUpperCase();
  if (mat) {
    const e = await tx.employee.findUnique({ where: { matricule: mat }, select: { id: true, active: true } });
    if (e?.active) return { employeeId: e.id, score: 1, method: "matricule" };
  }

  const name = input.name?.trim();
  if (!name || name.length < 3) return { employeeId: null, score: 0, method: null };

  // le site ne filtre pas (renforts entre chantiers) mais départage à score égal
  const rows = await tx.$queryRaw<{ id: string; sim: number; same_site: boolean }[]>(Prisma.sql`
    SELECT id,
           similarity(upper(full_name), upper(${name})) AS sim,
           (site_id = ${input.siteId ?? ""}) AS same_site
    FROM employees
    WHERE active AND upper(full_name) % upper(${name})
    ORDER BY sim DESC, same_site DESC
    LIMIT 2
  `);
  const [best, second] = rows;
  if (!best || best.sim < NAME_MIN_SIMILARITY)
    return { employeeId: null, score: best?.sim ?? 0, method: null };
  if (second && best.sim - second.sim < NAME_MIN_MARGIN && !(best.same_site && !second.same_site)) {
    return { employeeId: null, score: best.sim, method: null };
  }
  return { employeeId: best.id, score: Number(best.sim), method: "name" };
}
