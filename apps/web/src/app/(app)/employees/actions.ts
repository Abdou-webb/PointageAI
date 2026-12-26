"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { logEvent, prisma, recomputeFor, ruleConfigForSite, writeAudit } from "@pointage/db";
import { normHeader, normMatricule, parseCsv } from "@pointage/excel";
import { employeeCsvRowSchema, employeeInputSchema, type EmployeeInput } from "@pointage/shared";
import { BusinessError, runAction } from "@/lib/action";
import { requirePermission } from "@/lib/session";
import { errorText } from "@/lib/error-text";

// libellés acceptés dans l'en-tête du CSV -> champ
const HEADERS: Record<string, string> = {
  matricule: "matricule",
  mat: "matricule",
  nom: "full_name",
  "nom complet": "full_name",
  "nom et prenom": "full_name",
  cin: "cin",
  cnss: "cnss",
  "n cnss": "cnss",
  site: "site",
  chantier: "site",
  contrat: "contract_type",
  "type de contrat": "contract_type",
  salaire: "monthly_salary",
  "salaire mensuel": "monthly_salary",
};

export interface ImportReport {
  created: number;
  updated: number;
  errors: { line: number; message: string }[];
}

/** Import initial du référentiel (upsert par matricule). */
export async function importEmployees(formData: FormData) {
  return runAction<ImportReport>("importEmployees", async () => {
    const user = await requirePermission("employee:manage");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new BusinessError("Fichier CSV manquant");
    if (file.size > 2 * 1024 * 1024) throw new BusinessError("Fichier trop volumineux (2 Mo max)");

    const rows = parseCsv(new TextDecoder("utf-8").decode(await file.arrayBuffer()).replace(/^\uFEFF/, ""));
    const [head, ...data] = rows;
    if (!head) throw new BusinessError("Fichier vide");
    const cols = head.map((h) => HEADERS[normHeader(h)] ?? null);
    if (!cols.includes("matricule") || !cols.includes("full_name") || !cols.includes("site")) {
      throw new BusinessError(
        "Colonnes attendues : matricule, nom, site (cin, cnss, contrat, salaire facultatifs)",
      );
    }

    const sites = await prisma.site.findMany();
    const siteByName = new Map(sites.map((s) => [normHeader(s.name), s.id]));
    const report: ImportReport = { created: 0, updated: 0, errors: [] };

    for (const [i, row] of data.entries()) {
      const obj = Object.fromEntries(cols.flatMap((c, j) => (c ? [[c, row[j] ?? ""]] : [])));
      if (Object.values(obj).every((v) => !v)) continue;
      const parsed = employeeCsvRowSchema.safeParse({
        ...obj,
        monthly_salary: obj.monthly_salary ? obj.monthly_salary.replace(",", ".") : undefined,
      });
      if (!parsed.success) {
        report.errors.push({
          line: i + 2,
          message: parsed.error.issues.map((x) => x.message).join(", "),
        });
        continue;
      }
      const r = parsed.data;
      const siteId = siteByName.get(normHeader(r.site));
      if (!siteId) {
        report.errors.push({ line: i + 2, message: `site inconnu « ${r.site} »` });
        continue;
      }
      const matricule = normMatricule(r.matricule);
      const salary = r.monthly_salary;
      const values = {
        fullName: r.full_name.toUpperCase(),
        cin: r.cin || null,
        cnss: r.cnss || null,
        siteId,
        contractType: r.contract_type || null,
        ...(salary != null
          ? { monthlySalary: salary, hourlyRate: Math.round((salary / 191) * 100) / 100 }
          : {}),
      };
      const existing = await prisma.employee.findUnique({ where: { matricule }, select: { id: true } });
      await prisma.employee.upsert({
        where: { matricule },
        update: values,
        create: { matricule, ...values },
      });
      if (existing) report.updated++;
      else report.created++;
    }

    await logEvent(
      prisma,
      user.id,
      "employee",
      "*",
      "csv_import",
      `${report.created} créés, ${report.updated} mis à jour, ${report.errors.length} erreurs`,
    );
    revalidatePath("/employees");
    const locale = await getLocale();
    report.errors = report.errors.map((e) => ({ ...e, message: errorText(locale, e.message) }));
    return report;
  });
}

/** Création (id null) ou modification depuis la fiche employé. */
export async function saveEmployee(id: string | null, input: EmployeeInput) {
  return runAction("saveEmployee", async () => {
    const user = await requirePermission("employee:manage");
    const v = employeeInputSchema.parse(input);
    const matricule = normMatricule(v.matricule);
    if (!matricule) throw new BusinessError("Matricule invalide.");

    const saved = await prisma.$transaction(
      async (tx) => {
        const before = id ? await tx.employee.findUnique({ where: { id } }) : null;
        if (id && !before) throw new BusinessError("Employé introuvable");
        const same = await tx.employee.findUnique({
          where: { matricule },
          select: { id: true, fullName: true },
        });
        if (same && same.id !== id) throw new BusinessError(`Matricule déjà attribué à ${same.fullName}.`);
        if (!(await tx.site.findUnique({ where: { id: v.siteId }, select: { id: true } })))
          throw new BusinessError("Site inconnu");

        const { hourlyDivisor } = await ruleConfigForSite(tx, v.siteId);
        const data = {
          ...v,
          matricule,
          fullName: v.fullName.toUpperCase(),
          hourlyRate:
            v.monthlySalary == null ? null : Math.round((v.monthlySalary / hourlyDivisor) * 100) / 100,
        };
        const emp = before
          ? await tx.employee.update({ where: { id: before.id }, data })
          : await tx.employee.create({ data });
        if (before)
          await writeAudit(tx, {
            userId: user.id,
            entity: "employee",
            entityId: emp.id,
            before: { ...before },
            after: data,
          });
        else await logEvent(tx, user.id, "employee", emp.id, "create", `${matricule} ${data.fullName}`);

        // les règles de calcul dépendent du site ; les mois clos restent figés
        if (before && before.siteId !== emp.siteId) {
          const open = await tx.payPeriod.findMany({ where: { status: "OPEN" } });
          const rows = await tx.timesheetEntry.findMany({
            where: {
              employeeId: emp.id,
              status: { not: "REJECTED" },
              OR: open.map((p) => ({ workDate: { gte: p.startDate, lte: p.endDate } })),
            },
            select: { employeeId: true, workDate: true },
          });
          await recomputeFor(tx, rows);
        }
        return emp;
      },
      { timeout: 30_000 },
    );
    revalidatePath("/employees");
    return saved.id;
  });
}

export async function setEmployeeActive(id: string, active: boolean) {
  return runAction("setEmployeeActive", async () => {
    const user = await requirePermission("employee:manage");
    await prisma.employee.update({ where: { id }, data: { active } });
    await logEvent(prisma, user.id, "employee", id, "active", active);
    revalidatePath("/employees");
  });
}
