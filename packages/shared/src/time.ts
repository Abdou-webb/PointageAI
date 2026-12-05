// Lecture tolérante des heures saisies à la main ou venues d'Excel.
// Retourne des minutes depuis minuit, ou null si illisible.

const CONFUSIONS: Record<string, string> = {
  o: "0",
  O: "0",
  D: "0",
  Q: "0",
  l: "1",
  I: "1",
  i: "1",
  "|": "1",
  "!": "1",
  S: "5",
  s: "5",
  B: "8",
  Z: "2",
  z: "2",
  g: "9",
  q: "9",
  G: "6",
  b: "6",
};

export function fixDigitConfusions(input: string) {
  return input.replace(/[oODQlIi|!SsBZzgqGb]/g, (c) => CONFUSIONS[c] ?? c);
}

export function parseTime(input: unknown): number | null {
  if (input == null || input === "") return null;

  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) return null;
    // fraction de jour Excel (0.354 = 08:30)
    if (input < 1) return Math.round(input * 1440) % 1440;
    // heure décimale (8.5 = 08:30)
    if (input < 24) return Math.round(input * 60);
    // 830 / 1745
    if (Number.isInteger(input) && input <= 2359) return fromHM(Math.floor(input / 100), input % 100);
    return null;
  }

  if (input instanceof Date) return input.getHours() * 60 + input.getMinutes();

  // "8h", "8 h 30", "08H30min", "8:30", "8.30", "8,5", "830", "0830"
  const s = fixDigitConfusions(
    String(input)
      .trim()
      .replace(/\s+/g, "")
      .replace(/(min|mn|m)$/i, ""),
  );
  let m = /^(\d{1,2})([hH:.,])(\d{1,2})?$/.exec(s);
  if (m) {
    const hh = Number(m[1]);
    const mm = m[3] ?? "";
    if (mm.length !== 1) return fromHM(hh, Number(mm || 0));
    // un seul chiffre : "8h5" = 08:05, mais "8,5" / "8.5" = 8 heures et demie
    return m[2] === "," || m[2] === "."
      ? fromHM(hh, Math.round(Number(`0.${mm}`) * 60))
      : fromHM(hh, Number(mm));
  }
  m = /^(\d{3,4})$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    return fromHM(Math.floor(n / 100), n % 100);
  }
  m = /^(\d{1,2})$/.exec(s);
  if (m) return fromHM(Number(m[1]), 0);
  return null;
}

function fromHM(hh: number, mm: number) {
  if (hh === 24 && mm === 0) return 0;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function formatTime(minutes: number | null | undefined) {
  if (minutes == null) return "";
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Durée en heures : 8,5 / "8h30" / "8:30" -> minutes. */
export function parseDuration(input: unknown): number | null {
  if (input == null || input === "") return null;
  if (typeof input === "number") return Number.isFinite(input) && input >= 0 ? Math.round(input * 60) : null;
  const s = String(input).trim().replace(/\s+/g, "");
  const dec = /^(\d+)(?:[.,](\d+))?$/.exec(s);
  if (dec) return Math.round(Number(`${dec[1]}.${dec[2] ?? 0}`) * 60);
  const hm = /^(\d+)[hH:](\d{1,2})?$/.exec(s);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  return null;
}

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
