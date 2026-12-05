import { describe, expect, it } from "vitest";
import { createPseudonymizer, summarizeActivity, type ActivityRow } from "./assistant";

const people = [
  { matricule: "S3001", fullName: "BENANI Karim" },
  { matricule: "S3002", fullName: "AMRANI Said" },
  { matricule: "S3003", fullName: "AMRANI Saad" },
];

describe("pseudonymisation", () => {
  const p = createPseudonymizer(people);

  it("remplace un nom complet, dans les deux ordres, sans tenir compte des accents", () => {
    expect(p.hide("Karim Benani est-il en congé ?")).toBe("S3001 est-il en congé ?");
    expect(p.hide("statut de BENANI KARIM")).toBe("statut de S3001");
    expect(p.hide("et Saïd Amrani ?")).toBe("et S3002 ?");
  });

  it("un nom de famille partagé donne la liste des matricules possibles", () => {
    expect(p.hide("heures de Amrani")).toBe("heures de (S3002 ou S3003)");
  });

  it("ne touche pas aux mots qui contiennent un nom", () => {
    expect(p.hide("les karimiens")).toBe("les karimiens");
  });

  it("ne double pas un matricule répété entre parenthèses", () => {
    expect(p.reveal("S3001 (S3001) a fait 3,5 h sup")).toBe("BENANI Karim (S3001) a fait 3,5 h sup");
  });

  it("remet les noms dans la réponse", () => {
    expect(p.reveal("S3001 a fait 12 h sup, S9999 est inconnu.")).toBe(
      "BENANI Karim (S3001) a fait 12 h sup, S9999 est inconnu.",
    );
  });
});

describe("summarizeActivity", () => {
  const row = (over: Partial<ActivityRow>): ActivityRow => ({
    matricule: "S3001",
    site: "Anfa",
    workDate: "2026-11-02",
    normal: 8,
    overtime: 0,
    absenceCode: null,
    validated: true,
    ...over,
  });

  it("compte jours travaillés, heures, absences et taux", () => {
    const [a] = summarizeActivity([
      row({}),
      row({ workDate: "2026-11-03", normal: 8, overtime: 2 }),
      row({ workDate: "2026-11-04", normal: 0, absenceCode: "CP" }),
      row({ workDate: "2026-11-05", normal: 8, absenceCode: "F" }),
      row({ workDate: "2026-11-06", normal: 0, absenceCode: "M", validated: false }),
    ]);
    expect(a).toMatchObject({
      daysWorked: 3,
      hours: 26,
      overtime: 2,
      absenceDays: 2,
      absences: { CP: 1, M: 1 },
      toValidate: 1,
    });
    expect(a!.avgPerDay).toBe(8.67);
    expect(a!.absenceRate).toBe(0.4);
  });
});
