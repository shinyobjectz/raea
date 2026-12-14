// The fusion libraries' search ranks by (raea-platform docs/libraries.feature), one module for both indexes that answer it: the
// device's own local index (local.ts, Free and signed out) and raea-api's cloud index (its search.ts imports this file,
// paid plans), so a search ranks the same wherever it runs. Plain TypeScript, no Worker or Node APIs, no imports.

/** A row a ranking returns: a segment's picture (v), sound (a) or words (t) row, or a BM25 match on its text. */
export interface Row {
  seg: string;
  sha256: string;
  modality?: string;
  t0?: number;
  t1?: number;
  thumb?: string;
  text?: string;
  labels?: string[];
  /** cosine distance, for the ANN rankings */
  $dist?: number;
}

/** How much each ranking counts (RRF weights), from LB1 (11-04, 54 queries over 25 real files, two coordinate passes):
 *  R@1 0.778 -> 0.907, R@5 0.87 -> 0.926 over the first guess {1, 0.6, 1, 1} at margin 0.12. Only the ratios matter. */
export const WEIGHTS = { v: 2.5, a: 0.6, t: 1.5, bm25: 0.6 };
/** An ANN ranking lists every row, the unrelated ones too, so rank alone would let a file that is far in all three
 *  rankings beat the one close in two (seen on real turbopuffer 11-04). A row counts only within this cosine distance
 *  of its ranking's best. LB1 swept 0.03-2: 0.06 was best (R@1 0.833 at the old weights, 0.778 at 0.12, 0.648 with no
 *  cut); 0.03 cut too much (R@1 0.685). */
export const MARGIN = 0.06;
export const K = 60;
/** at most this many segments of one file in the results */
export const PER_FILE = 3;

export interface Ranking {
  rows: Row[];
  weight: number;
  /** what a hit from it is said to have matched: picture, sound, words or text */
  why: string;
}

export interface Fused {
  score: number;
  why: string[];
  hit: Row;
  text?: string;
  labels?: string[];
}

/** Reciprocal rank fusion by segment, ANN rows past MARGIN of their ranking's best dropped, PER_FILE a file. */
export function fuse(rankings: Ranking[], limit: number, margin = MARGIN): Fused[] {
  const fused = new Map<string, Fused>();
  for (const { rows, weight, why } of rankings) {
    const best = rows[0]?.$dist;
    rows.forEach((h, rank) => {
      if (best !== undefined && h.$dist !== undefined && h.$dist > best + margin) return;
      const e = fused.get(h.seg) ?? { score: 0, why: [], hit: h };
      e.score += weight / (K + rank + 1);
      e.why.push(why);
      if (h.modality === "t" || h.text) (e.text ??= h.text), (e.labels ??= h.labels);
      fused.set(h.seg, e);
    });
  }
  const perFile = new Map<string, number>();
  return [...fused.values()].sort((a, b) => b.score - a.score).filter((e) => {
    const c = perFile.get(e.hit.sha256) ?? 0;
    if (c >= PER_FILE) return false;
    perFile.set(e.hit.sha256, c + 1);
    return true;
  }).slice(0, limit);
}

/** The tuning a search may carry (LB1's sweeps): weights and margin over the defaults. */
export function tuned(tune: unknown): { W: typeof WEIGHTS; margin: number } {
  const t = (tune && typeof tune === "object" ? tune : {}) as { weights?: Record<string, unknown>; margin?: unknown };
  const W = { ...WEIGHTS };
  for (const k of Object.keys(W) as (keyof typeof W)[]) if (Number.isFinite(t.weights?.[k])) W[k] = Number(t.weights![k]);
  return { W, margin: Number.isFinite(t.margin) ? Number(t.margin) : MARGIN };
}
