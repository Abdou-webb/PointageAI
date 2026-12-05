const DAY = 1440;

export interface Segment {
  start: number;
  end: number;
  night: boolean;
}

function isNightMinute(m: number, dayStart: number, nightStart: number) {
  const t = ((m % DAY) + DAY) % DAY;
  return t < dayStart || t >= nightStart;
}

/**
 * Découpe une plage [start, end[ en tranches jour / nuit.
 * end peut dépasser 1440 pour un poste qui passe minuit.
 */
export function splitDayNight(start: number, end: number, dayStart: number, nightStart: number): Segment[] {
  if (end <= start) return [];
  const cuts = new Set<number>([start, end]);
  for (let k = Math.floor(start / DAY); k * DAY < end; k++) {
    for (const b of [k * DAY + dayStart, k * DAY + nightStart]) {
      if (b > start && b < end) cuts.add(b);
    }
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const s = points[i]!;
    const e = points[i + 1]!;
    const night = isNightMinute(s, dayStart, nightStart);
    const prev = out[out.length - 1];
    if (prev && prev.night === night && prev.end === s) prev.end = e;
    else out.push({ start: s, end: e, night });
  }
  return out;
}

/**
 * Bornes absolues d'un poste. Sortie avant l'entrée (22:00 -> 06:00) acceptée
 * seulement pour un poste de nuit déclaré ; sinon null = incohérence à revoir.
 */
export function shiftBounds(timeIn: number, timeOut: number, nightShift: boolean): [number, number] | null {
  if (timeOut > timeIn) return [timeIn, timeOut];
  if (nightShift && timeOut < timeIn) return [timeIn, timeOut + DAY];
  return null;
}

export const toHours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

/** "YYYY-MM-DD" -> jour de semaine UTC (0 = dimanche). */
export function weekday(isoDate: string) {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

export function weekKey(isoDate: string, weekStartsOn = 1) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const diff = (d.getUTCDay() - weekStartsOn + 7) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}
