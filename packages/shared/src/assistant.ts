import { DEFAULT_ABSENCE_CODES } from "./schemas";

// ---------------------------------------------------------------------------
// Pseudonymisation : le modèle de langue est hébergé hors du Maroc. Il ne voit
// que des matricules ; les noms sont remis localement dans la réponse affichée.
// ---------------------------------------------------------------------------

const VARIANTS: Record<string, string> = {
  a: "[aàâä]",
  e: "[eéèêë]",
  i: "[iîï]",
  o: "[oôö]",
  u: "[uùûü]",
  c: "[cç]",
};

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// tolère accents, casse et tirets : « Benani-Saïd » trouve « BENANI SAID »
function tokenPattern(token: string) {
  return [...strip(token)].map((ch) => VARIANTS[ch] ?? ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
}

const bounded = (body: string) => new RegExp(`(?<![\\p{L}\\d])(?:${body})(?![\\p{L}\\d])`, "giu");

export interface PersonRef {
  matricule: string;
  fullName: string;
}

export function createPseudonymizer(people: PersonRef[]) {
  const byMatricule = new Map(people.map((p) => [p.matricule.toUpperCase(), p.fullName]));

  // noms complets, dans les deux ordres, les plus longs d'abord
  const fullNames = people
    .flatMap((p) => {
      const tokens = p.fullName.trim().split(/\s+/).filter(Boolean);
      const orders = tokens.length > 1 ? [tokens, [...tokens].reverse()] : [tokens];
      return orders.map((t) => ({
        re: bounded(t.map(tokenPattern).join("[\\s-]+")),
        len: t.join(" ").length,
        mat: p.matricule,
      }));
    })
    .sort((a, b) => b.len - a.len);

  // un nom seul (« Benani ») : remplacé s'il désigne une seule personne,
  // sinon remplacé par la liste des matricules possibles
  const owners = new Map<string, Set<string>>();
  for (const p of people) {
    for (const tok of p.fullName.split(/\s+/)) {
      if (tok.length < 4) continue;
      const key = strip(tok);
      owners.set(key, (owners.get(key) ?? new Set()).add(p.matricule));
    }
  }
  const singles = [...owners.entries()]
    .sort((a, b) => b[0].length - a[0].length)
    .map(([tok, mats]) => ({ re: bounded(tokenPattern(tok)), mats: [...mats] }));

  return {
    hide(text: string) {
      let out = text;
      for (const f of fullNames) out = out.replace(f.re, f.mat);
      for (const s of singles)
        out = out.replace(s.re, s.mats.length === 1 ? s.mats[0]! : `(${s.mats.join(" ou ")})`);
      return out;
    },
    reveal(text: string) {
      // le modèle répète parfois le matricule entre parenthèses : « S3001 (S3001) »
      const once = text.replace(/([A-Z]{1,4}\d{2,8})\s*\(\s*\1\s*\)/g, "$1");
      return once.replace(/(?<![\p{L}\d])[A-Z]{1,4}\d{2,8}(?![\p{L}\d])/gu, (mat) => {
        const name = byMatricule.get(mat.toUpperCase());
        return name ? `${name} (${mat})` : mat;
      });
    },
    nameOf: (mat: string) => byMatricule.get(mat.toUpperCase()) ?? null,
  };
}

// ---------------------------------------------------------------------------
// Indicateurs par employé, calculés ici et pas par le modèle : il ne fait que
// commenter des chiffres exacts.
// ---------------------------------------------------------------------------

export const LEAVE_CODES = ["CP", "CE"] as const;
// présence et jour férié ne comptent pas comme absence
const NOT_ABSENT = new Set(["P", "F"]);

export const absenceLabel = (code: string) =>
  DEFAULT_ABSENCE_CODES.find((c) => c.code === code)?.label ?? code;

export interface ActivityRow {
  matricule: string;
  site: string;
  workDate: string; // AAAA-MM-JJ
  normal: number;
  overtime: number;
  absenceCode: string | null;
  validated: boolean;
}

export interface EmployeeActivity {
  matricule: string;
  site: string;
  daysWorked: number;
  hours: number;
  overtime: number;
  avgPerDay: number;
  absenceDays: number;
  absenceRate: number; // jours d'absence / (jours travaillés + jours d'absence)
  absences: Record<string, number>;
  toValidate: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function summarizeActivity(rows: ActivityRow[]): EmployeeActivity[] {
  const acc = new Map<string, EmployeeActivity & { days: Set<string> }>();
  for (const r of rows) {
    let a = acc.get(r.matricule);
    if (!a) {
      a = {
        matricule: r.matricule,
        site: r.site,
        daysWorked: 0,
        hours: 0,
        overtime: 0,
        avgPerDay: 0,
        absenceDays: 0,
        absenceRate: 0,
        absences: {},
        toValidate: 0,
        days: new Set(),
      };
      acc.set(r.matricule, a);
    }
    if (!r.validated) a.toValidate++;
    const worked = r.normal + r.overtime;
    if (r.absenceCode && !NOT_ABSENT.has(r.absenceCode)) {
      a.absenceDays++;
      a.absences[r.absenceCode] = (a.absences[r.absenceCode] ?? 0) + 1;
    } else if (worked > 0 && !a.days.has(r.workDate)) {
      a.days.add(r.workDate);
      a.daysWorked++;
    }
    a.hours += worked;
    a.overtime += r.overtime;
  }
  return [...acc.values()].map(({ days: _days, ...a }) => ({
    ...a,
    hours: round2(a.hours),
    overtime: round2(a.overtime),
    avgPerDay: a.daysWorked ? round2(a.hours / a.daysWorked) : 0,
    absenceRate: a.daysWorked + a.absenceDays ? round2(a.absenceDays / (a.daysWorked + a.absenceDays)) : 0,
  }));
}
