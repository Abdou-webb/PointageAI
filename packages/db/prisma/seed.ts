// Données de démo pour le dev et la recette. Ne jamais lancer en production.
import { hash } from "@node-rs/argon2";
import { PrismaClient, type HolidayKind, type Role } from "@prisma/client";
import { NON_AGRICOLE } from "@pointage/rules";
import { DEFAULT_ABSENCE_CODES, weeklyStandardLayout } from "@pointage/shared";

const prisma = new PrismaClient();
const d = (s: string) => new Date(`${s}T00:00:00Z`);

// Fêtes 2026. Les dates religieuses suivent l'observation du croissant :
// à corriger dès l'annonce officielle du ministère des Habous.
const HOLIDAYS_2026: [string, string, HolidayKind][] = [
  ["2026-01-01", "Nouvel an", "NATIONAL"],
  ["2026-01-11", "Manifeste de l'indépendance", "NATIONAL"],
  ["2026-01-14", "Nouvel an amazigh", "NATIONAL"],
  ["2026-03-20", "Aïd al-Fitr (estimé)", "RELIGIEUX"],
  ["2026-03-21", "Aïd al-Fitr, 2e jour (estimé)", "RELIGIEUX"],
  ["2026-05-01", "Fête du travail", "NATIONAL"],
  ["2026-05-27", "Aïd al-Adha (estimé)", "RELIGIEUX"],
  ["2026-05-28", "Aïd al-Adha, 2e jour (estimé)", "RELIGIEUX"],
  ["2026-06-17", "1er Moharram (estimé)", "RELIGIEUX"],
  ["2026-07-30", "Fête du Trône", "NATIONAL"],
  ["2026-08-14", "Allégeance Oued Eddahab", "NATIONAL"],
  ["2026-08-20", "Révolution du Roi et du Peuple", "NATIONAL"],
  ["2026-08-21", "Fête de la jeunesse", "NATIONAL"],
  ["2026-08-26", "Aïd al-Mawlid (estimé)", "RELIGIEUX"],
  ["2026-08-27", "Aïd al-Mawlid, 2e jour (estimé)", "RELIGIEUX"],
  ["2026-10-31", "Fête de l'Unité", "NATIONAL"],
  ["2026-11-06", "Marche verte", "NATIONAL"],
  ["2026-11-18", "Fête de l'indépendance", "NATIONAL"],
];

const EMPLOYEES: [string, string, string, string][] = [
  // matricule, nom, site, contrat
  ["C1001", "EL AMRANI Youssef", "chantier", "CDD chantier"],
  ["C1002", "BENNANI Hamza", "chantier", "CDD chantier"],
  ["C1003", "OUAZZANI Rachid", "chantier", "CDI"],
  ["C1004", "TAZI Abdelilah", "chantier", "CDD chantier"],
  ["C1005", "AIT BENHADDOU Lahcen", "chantier", "Intérim"],
  ["U2001", "SAIDI Fatima Zahra", "usine", "CDI"],
  ["U2002", "CHRAIBI Mehdi", "usine", "CDI"],
  ["U2003", "FASSI FIHRI Nadia", "usine", "CDI"],
  ["U2004", "IDRISSI Khalid", "usine", "CDD"],
  ["S3001", "ALAOUI Karim", "siege", "CDI"],
  ["S3002", "BERRADA Salma", "siege", "CDI"],
  ["S3003", "LAHLOU Imane", "siege", "CDI"],
];

const DEV_PASSWORD = process.env.SEED_PASSWORD ?? "pointage-dev";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("seed interdit en production");

  const company = await prisma.company.upsert({
    where: { ice: "001234567000089" },
    update: {},
    create: { name: "Atlas Bâtiment & Industrie", ice: "001234567000089", cnssNumber: "1234567" },
  });

  const site = async (key: string, name: string, city: string, type: "CHANTIER" | "USINE" | "SIEGE") =>
    [
      key,
      await prisma.site.upsert({
        where: { companyId_name: { companyId: company.id, name } },
        update: {},
        create: { companyId: company.id, name, city, type },
      }),
    ] as const;

  const sites = Object.fromEntries(
    await Promise.all([
      site("chantier", "Chantier Anfa Park", "Casablanca", "CHANTIER"),
      site("usine", "Usine Kénitra", "Kénitra", "USINE"),
      site("siege", "Siège", "Rabat", "SIEGE"),
    ]),
  );

  for (const c of DEFAULT_ABSENCE_CODES) {
    await prisma.absenceCode.upsert({ where: { code: c.code }, update: c, create: c });
  }
  for (const [date, label, kind] of HOLIDAYS_2026) {
    await prisma.holiday.upsert({
      where: { date: d(date) },
      update: { label, kind },
      create: { date: d(date), label, kind },
    });
  }

  for (const [matricule, fullName, siteKey, contractType] of EMPLOYEES) {
    const salary = siteKey === "siege" ? 9500 : 3800;
    await prisma.employee.upsert({
      where: { matricule },
      update: {},
      create: {
        matricule,
        fullName,
        siteId: sites[siteKey]!.id,
        contractType,
        monthlySalary: salary,
        hourlyRate: Math.round((salary / 191) * 100) / 100,
        cin: `BK${matricule.slice(1)}${matricule.length}`,
      },
    });
  }

  const passwordHash = await hash(DEV_PASSWORD);
  const users: [string, string, Role, string[]][] = [
    ["admin@pointage.local", "Administrateur", "ADMIN", []],
    ["rh@pointage.local", "Gestionnaire RH", "RH", []],
    ["pointeur@pointage.local", "Chef d'équipe Anfa", "POINTEUR", [sites.chantier!.id]],
  ];
  for (const [email, name, role, siteIds] of users) {
    await prisma.user.upsert({
      where: { email },
      update: {},
      create: { email, name, role, siteIds, passwordHash },
    });
  }

  await prisma.payPeriod.upsert({
    where: { companyId_startDate: { companyId: company.id, startDate: d("2026-10-01") } },
    update: {},
    create: {
      companyId: company.id,
      label: "Octobre 2026",
      startDate: d("2026-10-01"),
      endDate: d("2026-10-31"),
      status: "EXPORTED",
    },
  });
  await prisma.payPeriod.upsert({
    where: { companyId_startDate: { companyId: company.id, startDate: d("2026-11-01") } },
    update: {},
    create: {
      companyId: company.id,
      label: "Novembre 2026",
      startDate: d("2026-11-01"),
      endDate: d("2026-11-30"),
    },
  });
  await prisma.payPeriod.upsert({
    where: { companyId_startDate: { companyId: company.id, startDate: d("2026-12-01") } },
    update: {},
    create: {
      companyId: company.id,
      label: "Décembre 2026",
      startDate: d("2026-12-01"),
      endDate: d("2026-12-31"),
    },
  });

  const existing = await prisma.sheetTemplate.findFirst({ where: { name: "Fiche hebdo standard" } });
  if (!existing) {
    await prisma.sheetTemplate.create({
      data: { name: "Fiche hebdo standard", kind: "SCAN", layout: weeklyStandardLayout(20) },
    });
  }

  await prisma.setting.upsert({
    where: { key: "rules" },
    update: {},
    create: { key: "rules", value: NON_AGRICOLE as object },
  });

  console.log(`seed ok — comptes *@pointage.local, mot de passe : ${DEV_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
