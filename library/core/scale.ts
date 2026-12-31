// Where things stand on a line that goes by how many times the usual they are, so twice as many is as far from it as half.
const TICKS = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
/** A line long enough for these: where on it each goes, from 0 to 100, and what to write under it. */
export function scale(values: number[]) {
  const from = Math.max(0.2, Math.min(0.5, ...values)),
    to = Math.max(2, ...values) * 1.15,
    [a, b] = [Math.log(from), Math.log(to)],
    all = TICKS.filter((t) => t >= from && t <= to);
  return {
    at: (n: number) => Math.max(0, Math.min(100, ((Math.log(n) - a) / (b - a)) * 100)),
    ticks: all.length > 6 ? all.filter((t) => [1, 10, 100, 1000].includes(t)) : all,
  };
}
/** Things in a line, from the left, each in the lowest lane where it covers none before it. */
export function lanes<T>(items: T[], at: (x: T) => number, wide = 16) {
  const last: number[] = [],
    placed = items
      .toSorted((a, b) => at(a) - at(b))
      .map((item) => {
        const x = at(item);
        let lane = last.findIndex((l) => x - l > wide);
        if (lane < 0) lane = last.length;
        last[lane] = x;
        return { item, x, lane };
      });
  return { placed, count: last.length };
}
