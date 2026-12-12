/**
 * T-355 (owner, 2026-12-12): an improved Real Event accuracy, shown as a separate "Adjusted" figure next to the current one until the owner has
 * compared them. Real events only give an ALLIANCE's accuracy, shared by every scout on it, so a good scout paired with a weak partner looks worse
 * than they are. This compares the alliances a scout was on with the alliances they were not on, allowing for who they were paired with:
 *
 *   alliance accuracy  ≈  event average  +  the average of its scouts' own effects
 *
 * Every scout's effect is found from all alliances together (a ridge regression, solved by repeated passes), and a scout with few alliances is
 * pulled toward the average (SHRINK_K alliances' worth), so one bad match cannot swing it. A scout's Adjusted figure = average + their effect.
 * Alongside it, how often the scout's alliances landed in each accuracy range, against every alliance without them. Pure; 0-1 scale throughout.
 */
import type { ScoutEntry } from "@/lib/scout-entries";

export const ADJUSTED_ACCURACY_CONFIG = {
  /** How many alliances' worth of pull toward the average (the same strength as the plain Real Event estimate's prior). */
  SHRINK_K: 2,
  /** Passes over the scouts; the effects settle long before this. */
  ITERATIONS: 60,
};

/** One scored alliance: its accuracy (0-1) and who scouted its robots (one uid per robot entry). */
export type AllianceObservation = { accuracy: number; scouts: string[] };

/** Accuracy ranges, best first: [low, high) except the top one, which includes 100%. */
export const ACCURACY_RANGES: readonly { label: string; low: number; high: number }[] = [
  { label: "90-100%", low: 0.9, high: Infinity },
  { label: "80-89%", low: 0.8, high: 0.9 },
  { label: "70-79%", low: 0.7, high: 0.8 },
  { label: "60-69%", low: 0.6, high: 0.7 },
  { label: "Below 60%", low: -Infinity, high: 0.6 },
];

export type AccuracyRangeRow = { label: string; mine: number; minePercent: number | null; others: number; othersPercent: number | null };

const rangeIndex = (accuracy: number) => ACCURACY_RANGES.findIndex((r) => accuracy >= r.low && accuracy < r.high);

/**
 * Real-event entries grouped into alliances. The stored accuracy is one alliance-level value written on every entry of the alliance, so entries of
 * the same match with the same value, scouted total and official score are one alliance. Pass entries already scoped (event, exclusions, duplicates).
 * An entry with no scout uid stands for its own unknown scout.
 */
export function allianceObservations(entries: readonly ScoutEntry[]): AllianceObservation[] {
  const groups = new Map<string, AllianceObservation>();
  for (const e of entries) {
    const acc = e.accuracy;
    if (!acc || acc.status !== "complete" || acc.value === null) continue;
    const key = `${e.eventCode}|${e.matchType}|${e.matchNumber}|${acc.value}|${acc.scoutedTotal}|${acc.officialScore}`;
    const group = groups.get(key) ?? { accuracy: acc.value, scouts: [] };
    group.scouts.push(e.uid || `unknown:${e.id}`);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Every scout's Adjusted accuracy (0-1, kept within 0-1), and the average they are measured from. A scout on no alliance is absent. */
export function computeAdjustedAccuracy(alliances: readonly AllianceObservation[]): { average: number | null; byScout: Map<string, number> } {
  const byScout = new Map<string, number>();
  const usable = alliances.filter((a) => a.scouts.length > 0 && Number.isFinite(a.accuracy));
  if (usable.length === 0) return { average: null, byScout };
  const average = usable.reduce((s, a) => s + a.accuracy, 0) / usable.length;

  // each alliance's scouts with their weight (share of the alliance's robots: a scout who scouted 2 of 2 robots carries it all)
  const members = usable.map((a) => {
    const w = new Map<string, number>();
    for (const s of a.scouts) w.set(s, (w.get(s) ?? 0) + 1 / a.scouts.length);
    return w;
  });
  const alliancesOf = new Map<string, number[]>();
  members.forEach((w, i) => {
    for (const s of w.keys()) alliancesOf.set(s, [...(alliancesOf.get(s) ?? []), i]);
  });
  let wSquares = 0;
  let wCount = 0;
  for (const w of members) for (const v of w.values()) {
    wSquares += v * v;
    wCount += 1;
  }
  const lambda = ADJUSTED_ACCURACY_CONFIG.SHRINK_K * (wSquares / wCount);

  const effect = new Map<string, number>([...alliancesOf.keys()].map((s) => [s, 0]));
  const predicted = (i: number, without: string) => {
    let p = average;
    for (const [s, w] of members[i]) if (s !== without) p += w * (effect.get(s) ?? 0);
    return p;
  };
  const scouts = [...alliancesOf.keys()].sort();
  for (let pass = 0; pass < ADJUSTED_ACCURACY_CONFIG.ITERATIONS; pass++) {
    for (const s of scouts) {
      let num = 0;
      let den = lambda;
      for (const i of alliancesOf.get(s)!) {
        const w = members[i].get(s)!;
        num += w * (usable[i].accuracy - predicted(i, s));
        den += w * w;
      }
      effect.set(s, num / den);
    }
  }
  for (const s of scouts) byScout.set(s, Math.min(1, Math.max(0, average + effect.get(s)!)));
  return { average, byScout };
}

/** How often the scout's alliances landed in each accuracy range, against the alliances they were not on (counts and percents 0-100). */
export function accuracyRanges(alliances: readonly AllianceObservation[], uid: string): AccuracyRangeRow[] {
  const mine = ACCURACY_RANGES.map(() => 0);
  const others = ACCURACY_RANGES.map(() => 0);
  for (const a of alliances) {
    const i = rangeIndex(a.accuracy);
    if (i < 0) continue;
    if (a.scouts.includes(uid)) mine[i] += 1;
    else others[i] += 1;
  }
  const mineTotal = mine.reduce((s, n) => s + n, 0);
  const othersTotal = others.reduce((s, n) => s + n, 0);
  return ACCURACY_RANGES.map((r, i) => ({
    label: r.label,
    mine: mine[i],
    minePercent: mineTotal > 0 ? (mine[i] / mineTotal) * 100 : null,
    others: others[i],
    othersPercent: othersTotal > 0 ? (others[i] / othersTotal) * 100 : null,
  }));
}
