import "server-only";
import { z } from "zod";
import { prisma, type Prisma } from "@pointage/db";
import { absenceLabel, LEAVE_CODES, summarizeActivity, type ActivityRow } from "@pointage/shared";
import type { SessionUser } from "@/lib/session";
import { siteScope } from "@/lib/session";
import type { ToolSpec } from "./qwen";

/** Tableau affiché sous la réponse : les vrais noms, jamais envoyés au modèle. */
export interface ResultBlock {
  title: string;
  columns: { key: string; label: string }[];
  rows: Record<string, string | number | null>[];
  note?: string;
}

export interface ToolOutput {
  /** ce que voit le modèle : matricules et chiffres, aucun nom */
  forModel: unknown;
  block: ResultBlock;
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date AAAA-MM-JJ");
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const frDay = (d: Date | string) => (typeof d === "string" ? d : iso(d)).split("-").reverse().join("/");
const MAX_SPAN_DAYS = 400;

function range(from: string, to: string) {
  const a = toDate(from);
  const b = toDate(to);
  if (b < a) throw new Error("date_fin avant date_debut");
  if ((b.getTime() - a.getTime()) / 86_400_000 > MAX_SPAN_DAYS)
    throw new Error("période limitée à 400 jours");
  return { gte: a, lte: b };
}

async function siteFilter(user: SessionUser, site?: string): Promise<Prisma.EmployeeWhereInput> {
  const scope = siteScope(user);
  const where: Prisma.EmployeeWhereInput = scope.siteId ? { siteId: scope.siteId } : {};
  if (site) {
    const found = await prisma.site.findFirst({ where: { name: { contains: site, mode: "insensitive" } } });
    if (!found) throw new Error(`site inconnu : ${site}`);
    where.AND = [{ siteId: found.id }];
  }
  return where;
}

// entrées utiles aux analyses : tout sauf les lignes rejetées par la RH
const liveEntry = { status: { not: "REJECTED" } } as const;

function situation(
  e:
    | {
        absenceCode: string | null;
        normalHours: unknown;
        overtime25: unknown;
        overtime50: unknown;
        overtime100: unknown;
      }
    | undefined,
) {
  if (!e) return "aucun pointage";
  if (e.absenceCode && e.absenceCode !== "P") return absenceLabel(e.absenceCode);
  const h = [e.normalHours, e.overtime25, e.overtime50, e.overtime100].reduce<number>(
    (s, v) => s + Number(v),
    0,
  );
  return h > 0 ? `présent (${h.toFixed(2).replace(".", ",")} h)` : "présent";
}

// ---------------------------------------------------------------------------

const searchArgs = z.object({
  recherche: z.string().max(80).optional(),
  site: z.string().max(80).optional(),
  actif: z.boolean().optional(),
  limite: z.number().int().min(1).max(50).default(20),
});

async function searchEmployees(user: SessionUser, raw: unknown): Promise<ToolOutput> {
  const a = searchArgs.parse(raw);
  const where: Prisma.EmployeeWhereInput = { ...(await siteFilter(user, a.site)) };
  if (a.actif !== undefined) where.active = a.actif;
  if (a.recherche) {
    // le modèle cherche surtout par matricule (les noms lui sont masqués)
    const terms = a.recherche.split(/[\s,;]+/).filter(Boolean);
    where.OR = terms.flatMap((t) => [
      { matricule: { equals: t.toUpperCase() } },
      { fullName: { contains: t, mode: "insensitive" as const } },
    ]);
  }
  const employees = await prisma.employee.findMany({
    where,
    take: a.limite,
    orderBy: { matricule: "asc" },
    include: { site: { select: { name: true } } },
  });
  const last = await prisma.timesheetEntry.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, ...liveEntry },
    orderBy: { workDate: "desc" },
    distinct: ["employeeId"],
  });
  const lastBy = new Map(last.map((e) => [e.employeeId, e]));

  const rows = employees.map((e) => {
    const l = lastBy.get(e.id);
    return {
      matricule: e.matricule,
      nom: e.fullName,
      site: e.site.name,
      contrat: e.contractType ?? "—",
      actif: e.active ? "oui" : "non",
      dernier_pointage: l ? frDay(l.workDate) : "—",
      situation: situation(l),
    };
  });
  return {
    forModel: { employes: rows.map(({ nom: _n, ...r }) => r), total: rows.length },
    block: {
      title: "Employés",
      columns: [
        { key: "matricule", label: "Matricule" },
        { key: "nom", label: "Nom" },
        { key: "site", label: "Site" },
        { key: "contrat", label: "Contrat" },
        { key: "actif", label: "Actif" },
        { key: "dernier_pointage", label: "Dernier pointage" },
        { key: "situation", label: "Situation ce jour-là" },
      ],
      rows,
    },
  };
}

// ---------------------------------------------------------------------------

const statusArgs = z.object({
  matricules: z.array(z.string().max(20)).min(1).max(20),
  date: day.optional(),
});

async function employeeStatus(user: SessionUser, raw: unknown, today: string): Promise<ToolOutput> {
  const a = statusArgs.parse(raw);
  const date = a.date ?? today;
  const employees = await prisma.employee.findMany({
    where: { matricule: { in: a.matricules.map((m) => m.toUpperCase()) }, ...(await siteFilter(user)) },
    include: { site: { select: { name: true } } },
  });
  const d = toDate(date);
  // fenêtre de ±31 jours pour retrouver le début et la fin d'un congé en cours
  const around = await prisma.timesheetEntry.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      workDate: {
        gte: new Date(d.getTime() - 31 * 86_400_000),
        lte: new Date(d.getTime() + 31 * 86_400_000),
      },
      ...liveEntry,
    },
    orderBy: { workDate: "asc" },
  });

  const rows = employees.map((e) => {
    const mine = around.filter((x) => x.employeeId === e.id);
    const that = mine.find((x) => iso(x.workDate) === date);
    let conge: string | null = null;
    if (that?.absenceCode && (LEAVE_CODES as readonly string[]).includes(that.absenceCode)) {
      // jours consécutifs pointés avec le même code autour de la date
      const same = mine.filter((x) => x.absenceCode === that.absenceCode).map((x) => iso(x.workDate));
      let i = same.indexOf(date);
      let j = i;
      const next = (s: string, k: number) => iso(new Date(toDate(s).getTime() + k * 86_400_000));
      while (i > 0 && same[i - 1] === next(same[i]!, -1)) i--;
      while (j < same.length - 1 && same[j + 1] === next(same[j]!, 1)) j++;
      conge = `du ${frDay(same[i]!)} au ${frDay(same[j]!)}`;
    }
    const before = mine.filter((x) => iso(x.workDate) <= date).at(-1);
    return {
      matricule: e.matricule,
      nom: e.fullName,
      site: e.site.name,
      actif: e.active ? "oui" : "non (sorti des effectifs)",
      situation: e.active ? situation(that) : "inactif",
      conge_en_cours: conge ?? "—",
      dernier_pointage: before ? frDay(before.workDate) : "—",
    };
  });
  const missing = a.matricules.filter((m) => !employees.some((e) => e.matricule === m.toUpperCase()));
  return {
    forModel: { date, statuts: rows.map(({ nom: _n, ...r }) => r), matricules_inconnus: missing },
    block: {
      title: `Situation au ${frDay(date)}`,
      columns: [
        { key: "matricule", label: "Matricule" },
        { key: "nom", label: "Nom" },
        { key: "site", label: "Site" },
        { key: "actif", label: "Actif" },
        { key: "situation", label: "Situation" },
        { key: "conge_en_cours", label: "Congé" },
        { key: "dernier_pointage", label: "Dernier pointage" },
      ],
      rows,
      note: missing.length ? `Matricules introuvables : ${missing.join(", ")}` : undefined,
    },
  };
}

// ---------------------------------------------------------------------------

const absencesArgs = z.object({
  date_debut: day,
  date_fin: day,
  codes: z.array(z.string().max(4)).optional(),
  site: z.string().max(80).optional(),
});

async function absences(user: SessionUser, raw: unknown): Promise<ToolOutput> {
  const a = absencesArgs.parse(raw);
  const codes = a.codes?.length ? a.codes.map((c) => c.toUpperCase()) : undefined;
  const entries = await prisma.timesheetEntry.findMany({
    where: {
      workDate: range(a.date_debut, a.date_fin),
      absenceCode: codes ? { in: codes } : { notIn: ["P", "F"] },
      employee: await siteFilter(user, a.site),
      ...liveEntry,
    },
    include: { employee: { include: { site: { select: { name: true } } } } },
    orderBy: { workDate: "asc" },
  });

  const by = new Map<
    string,
    { matricule: string; nom: string; site: string; codes: Map<string, number>; first: Date; last: Date }
  >();
  for (const e of entries) {
    if (!e.employee || !e.absenceCode) continue;
    const k = e.employee.matricule;
    const cur = by.get(k) ?? {
      matricule: k,
      nom: e.employee.fullName,
      site: e.employee.site.name,
      codes: new Map(),
      first: e.workDate,
      last: e.workDate,
    };
    cur.codes.set(e.absenceCode, (cur.codes.get(e.absenceCode) ?? 0) + 1);
    cur.last = e.workDate;
    by.set(k, cur);
  }
  const rows = [...by.values()].map((r) => ({
    matricule: r.matricule,
    nom: r.nom,
    site: r.site,
    motifs: [...r.codes].map(([c, n]) => `${absenceLabel(c)} : ${n} j`).join(", "),
    jours: [...r.codes.values()].reduce((s, n) => s + n, 0),
    du: frDay(r.first),
    au: frDay(r.last),
  }));
  return {
    forModel: { periode: [a.date_debut, a.date_fin], absences: rows.map(({ nom: _n, ...r }) => r) },
    block: {
      title: `Absences du ${frDay(a.date_debut)} au ${frDay(a.date_fin)}`,
      columns: [
        { key: "matricule", label: "Matricule" },
        { key: "nom", label: "Nom" },
        { key: "site", label: "Site" },
        { key: "motifs", label: "Motifs" },
        { key: "jours", label: "Jours" },
        { key: "du", label: "Premier jour" },
        { key: "au", label: "Dernier jour" },
      ],
      rows,
    },
  };
}

// ---------------------------------------------------------------------------

const productivityArgs = z.object({
  date_debut: day,
  date_fin: day,
  site: z.string().max(80).optional(),
  matricules: z.array(z.string().max(20)).max(50).optional(),
  tri: z.enum(["heures", "heures_sup", "absences", "moyenne"]).default("heures"),
  limite: z.number().int().min(1).max(100).default(30),
});

async function productivity(user: SessionUser, raw: unknown): Promise<ToolOutput> {
  const a = productivityArgs.parse(raw);
  const employeeWhere = await siteFilter(user, a.site);
  if (a.matricules?.length) employeeWhere.matricule = { in: a.matricules.map((m) => m.toUpperCase()) };
  const entries = await prisma.timesheetEntry.findMany({
    where: { workDate: range(a.date_debut, a.date_fin), employee: employeeWhere, ...liveEntry },
    include: { employee: { include: { site: { select: { name: true } } } } },
  });

  const names = new Map<string, string>();
  const rowsIn: ActivityRow[] = entries.flatMap((e) => {
    if (!e.employee) return [];
    names.set(e.employee.matricule, e.employee.fullName);
    return [
      {
        matricule: e.employee.matricule,
        site: e.employee.site.name,
        workDate: iso(e.workDate),
        normal: Number(e.normalHours),
        overtime: Number(e.overtime25) + Number(e.overtime50) + Number(e.overtime100),
        absenceCode: e.absenceCode,
        validated: e.status === "VALIDATED",
      },
    ];
  });
  const key = {
    heures: "hours",
    heures_sup: "overtime",
    absences: "absenceDays",
    moyenne: "avgPerDay",
  } as const;
  const stats = summarizeActivity(rowsIn)
    .sort((x, y) => y[key[a.tri]] - x[key[a.tri]])
    .slice(0, a.limite);

  const totals = stats.reduce(
    (t, s) => ({
      heures: t.heures + s.hours,
      heures_sup: t.heures_sup + s.overtime,
      jours_absence: t.jours_absence + s.absenceDays,
    }),
    { heures: 0, heures_sup: 0, jours_absence: 0 },
  );
  const forModel = {
    periode: [a.date_debut, a.date_fin],
    employes: stats.map((s) => ({
      matricule: s.matricule,
      site: s.site,
      jours_travailles: s.daysWorked,
      heures: s.hours,
      heures_sup: s.overtime,
      moyenne_par_jour: s.avgPerDay,
      jours_absence: s.absenceDays,
      taux_absence: s.absenceRate,
      lignes_a_valider: s.toValidate,
    })),
    totaux: {
      ...totals,
      heures: Math.round(totals.heures * 100) / 100,
      heures_sup: Math.round(totals.heures_sup * 100) / 100,
    },
  };
  const h = (n: number) => n.toFixed(2).replace(".", ",");
  return {
    forModel,
    block: {
      title: `Productivité du ${frDay(a.date_debut)} au ${frDay(a.date_fin)}`,
      columns: [
        { key: "matricule", label: "Matricule" },
        { key: "nom", label: "Nom" },
        { key: "site", label: "Site" },
        { key: "jours", label: "Jours travaillés" },
        { key: "heures", label: "Heures" },
        { key: "sup", label: "Dont HS" },
        { key: "moyenne", label: "Moy. / jour" },
        { key: "absences", label: "Jours d'absence" },
        { key: "taux", label: "Taux d'absence" },
      ],
      rows: stats.map((s) => ({
        matricule: s.matricule,
        nom: names.get(s.matricule) ?? "",
        site: s.site,
        jours: s.daysWorked,
        heures: h(s.hours),
        sup: h(s.overtime),
        moyenne: h(s.avgPerDay),
        absences: s.absenceDays,
        taux: `${Math.round(s.absenceRate * 100)} %`,
      })),
      note: stats.some((s) => s.toValidate)
        ? "Certaines lignes ne sont pas encore validées par la RH : chiffres provisoires."
        : undefined,
    },
  };
}

// ---------------------------------------------------------------------------

export const TOOL_SPECS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "chercher_employes",
      description:
        "Recherche des employés par matricule ou nom, site et statut actif/inactif. Donne aussi leur dernier pointage et leur situation ce jour-là.",
      parameters: {
        type: "object",
        properties: {
          recherche: {
            type: "string",
            description: "matricule(s) séparés par des espaces, ou partie du nom",
          },
          site: { type: "string", description: "nom du site" },
          actif: { type: "boolean", description: "true : en poste ; false : sortis des effectifs" },
          limite: { type: "integer", description: "nombre maximal de résultats (20 par défaut)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "situation_employes",
      description:
        "Situation d'un ou plusieurs employés à une date : présent, en congé (avec dates de début et fin), malade, absent, inactif ou sans pointage.",
      parameters: {
        type: "object",
        properties: {
          matricules: { type: "array", items: { type: "string" } },
          date: { type: "string", description: "AAAA-MM-JJ, aujourd'hui par défaut" },
        },
        required: ["matricules"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "lister_absences",
      description:
        "Liste les employés absents ou en congé sur une période, avec les motifs et le nombre de jours. Codes : CP congé payé, CE congé exceptionnel, M maladie, AT accident du travail, A absence injustifiée, AJ absence justifiée.",
      parameters: {
        type: "object",
        properties: {
          date_debut: { type: "string", description: "AAAA-MM-JJ" },
          date_fin: { type: "string", description: "AAAA-MM-JJ" },
          codes: { type: "array", items: { type: "string" }, description: 'ex. ["CP","CE"] pour les congés' },
          site: { type: "string" },
        },
        required: ["date_debut", "date_fin"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "analyser_productivite",
      description:
        "Indicateurs par employé sur une période : jours travaillés, heures, heures supplémentaires, moyenne par jour, jours et taux d'absence. Triable pour faire un classement.",
      parameters: {
        type: "object",
        properties: {
          date_debut: { type: "string", description: "AAAA-MM-JJ" },
          date_fin: { type: "string", description: "AAAA-MM-JJ" },
          site: { type: "string" },
          matricules: { type: "array", items: { type: "string" } },
          tri: { type: "string", enum: ["heures", "heures_sup", "absences", "moyenne"] },
          limite: { type: "integer" },
        },
        required: ["date_debut", "date_fin"],
      },
    },
  },
];

export async function runTool(
  name: string,
  args: unknown,
  user: SessionUser,
  today: string,
): Promise<ToolOutput> {
  switch (name) {
    case "chercher_employes":
      return searchEmployees(user, args);
    case "situation_employes":
      return employeeStatus(user, args, today);
    case "lister_absences":
      return absences(user, args);
    case "analyser_productivite":
      return productivity(user, args);
    default:
      throw new Error(`outil inconnu : ${name}`);
  }
}
