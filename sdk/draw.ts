// How long a drawn line is, so one can draw itself: `pathLength={1}` counts its dashes in shares of the whole, which what
// paints an <svg> here doesn't know.
type Point = [number, number];
/** A line, by where it is at each share of the way. */
type Line = (t: number) => Point;

function measure(line: Line) {
  let long = 0,
    [x, y] = line(0);
  for (let i = 1; i <= 100; i++) {
    const [X, Y] = line(i / 100);
    long += Math.hypot(X - x, Y - y);
    [x, y] = [X, Y];
  }
  return long;
}
/** A curve by its points: a straight line has two, and the bendiest four. */
const curve =
  (...points: number[][]): Line =>
  (t) => {
    let l = points;
    while (l.length > 1)
      l = l
        .slice(1)
        .map((q, i) => [l[i][0] + (q[0] - l[i][0]) * t, l[i][1] + (q[1] - l[i][1]) * t]);
    return l[0] as Point;
  };
/** An arc's middle, and from which angle to which it goes, as SVG's own notes work it out. */
function arc(x: number, y: number, a: number[]): Line {
  const [, , turn, large, sweep, X, Y] = a,
    r = (turn * Math.PI) / 180,
    [c, s] = [Math.cos(r), Math.sin(r)],
    [dx, dy] = [(x - X) / 2, (y - Y) / 2],
    [u, v] = [c * dx + s * dy, c * dy - s * dx];
  let [rx, ry] = [Math.abs(a[0]), Math.abs(a[1])];
  if (!rx || !ry || (!dx && !dy)) return curve([x, y], [X, Y]);
  const over = Math.max(1, Math.hypot(u / rx, v / ry));
  rx *= over;
  ry *= over;
  const k =
      (large === sweep ? -1 : 1) *
      Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * v) ** 2 + (ry * u) ** 2) - 1)),
    [mx, my] = [(k * rx * v) / ry, (-k * ry * u) / rx],
    from = Math.atan2((v - my) / ry, (u - mx) / rx),
    all = 2 * Math.PI,
    on = (((Math.atan2((-v - my) / ry, (-u - mx) / rx) - from) % all) + all) % all,
    by = sweep ? on : on - all;
  return (t) => {
    const [p, q] = [rx * Math.cos(from + by * t), ry * Math.sin(from + by * t)];
    return [c * p - s * q, s * p + c * q];
  };
}
/** How many numbers each letter of a path takes. */
const TAKES: Record<string, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};
/** The least that holds a shape for certain: left, top, right, bottom. */
export type Box = [number, number, number, number];
type Drawn = { long: number; box: Box };
/** A stroke of a path: where it starts and ends, what it bends towards, and an arc's own numbers. */
type Stroke = { at: number[]; bends: number[][]; end: number[]; a: number[] };
/** Goes along a path, stroke by stroke, with every place written out. */
export function trace(d: string, each: (to: string, stroke: Stroke) => void) {
  let [at, start, bend, was] = [[0, 0], [0, 0], [0, 0], ""] as [
    number[],
    number[],
    number[],
    string,
  ];
  for (const [, letter, rest] of d.matchAll(/([a-df-z])([^a-df-z]*)/gi)) {
    let to = letter.toUpperCase();
    const own = letter !== to,
      // an arc's two flags may be written with nothing after them
      apart =
        to === "A"
          ? rest.replace(/((?:[-+.\de]+[\s,]+){3})([01])[\s,]*([01])/gi, "$1$2 $3 ")
          : rest,
      n = (apart.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    do {
      const [x, y] = at,
        a = n.splice(0, TAKES[to]).map((v, i) => {
          if (!own || (to === "A" && i < 5)) return v;
          return v + (to === "V" || (to !== "H" && (to === "A" ? i === 6 : i % 2)) ? y : x);
        }),
        end = to === "H" ? [a[0], y] : to === "V" ? [x, a[0]] : to === "Z" ? start : a.slice(-2),
        // a smooth one goes on as the one before it came in
        smooth = (to === "S" ? /[CS]/ : /[QT]/).test(was) ? [2 * x - bend[0], 2 * y - bend[1]] : at,
        bends =
          to === "C"
            ? [a.slice(0, 2), a.slice(2, 4)]
            : to === "S"
              ? [smooth, a.slice(0, 2)]
              : to === "Q"
                ? [a.slice(0, 2)]
                : to === "T"
                  ? [smooth]
                  : [];
      if (to === "M") start = end;
      each(to, { at, bends, end, a });
      bend = bends.at(-1) ?? end;
      at = end;
      was = to;
      if (to === "M") to = "L";
    } while (n.length && TAKES[to]);
  }
}
function along(d: string): Drawn {
  let long = 0;
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity],
    // a curve is inside its points, and an arc within its own size of where it starts
    holds = ([x, y]: number[], by = 0) => {
      box[0] = Math.min(box[0], x - by);
      box[1] = Math.min(box[1], y - by);
      box[2] = Math.max(box[2], x + by);
      box[3] = Math.max(box[3], y + by);
    };
  trace(d, (to, { at, bends, end, a }) => {
    if (to === "M") return;
    const [x, y] = at;
    holds(at, to === "A" ? 2 * Math.max(a[0], a[1]) + 2 * Math.hypot(a[5] - x, a[6] - y) : 0);
    for (const b of [...bends, end]) holds(b);
    long += measure(to === "A" ? arc(x, y, a) : curve(at, ...bends, end));
  });
  return { long, box };
}
const kept = new Map<string, Drawn>();
const drawn = (d: string) => {
  if (!kept.has(d)) {
    if (kept.size > 500) kept.clear();
    kept.set(d, along(d));
  }
  return kept.get(d)!;
};
const outline = (tag: string, p: any) =>
  tag === "path" ? `${p.d ?? ""}` : `M${p.points ?? ""}${tag === "polygon" ? "Z" : ""}`;
/** How long the line of a shape is, by what it's drawn with. */
export function length(tag: string, p: any): number {
  const n = (k: string) => Number(p[k] ?? 0);
  if (tag === "circle") return 2 * Math.PI * n("r");
  if (tag === "line") return Math.hypot(n("x2") - n("x1"), n("y2") - n("y1"));
  if (tag === "rect") return 2 * (n("width") + n("height"));
  if (tag !== "ellipse") return drawn(outline(tag, p)).long;
  const half = (by: number) => `a${n("rx")} ${n("ry")} 0 0 1 ${by * n("rx")} 0`;
  return drawn(`M0 0${half(2)}${half(-2)}`).long;
}

/** Where a shape is, before it's moved. */
function boxOf(tag: string, p: any): Box {
  const n = (k: string) => Number(p[k] ?? 0),
    round = (rx: number, ry: number): Box => [
      n("cx") - rx,
      n("cy") - ry,
      n("cx") + rx,
      n("cy") + ry,
    ];
  if (tag === "circle") return round(n("r"), n("r"));
  if (tag === "ellipse") return round(n("rx"), n("ry"));
  if (tag === "rect") return [n("x"), n("y"), n("x") + n("width"), n("y") + n("height")];
  if (tag !== "line") return drawn(outline(tag, p)).box;
  const [x, X, y, Y] = ["x1", "x2", "y1", "y2"].map(n);
  return [Math.min(x, X), Math.min(y, Y), Math.max(x, X), Math.max(y, Y)];
}
/** What a transform does, as a matrix: a, b, c, d, e, f. */
export type Moved = number[];
const times = (m: Moved, n: Moved) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
/** Where what's in it is then, or nothing if it's written in a way that isn't known here. */
export function moved(at: Moved, transform: unknown): Moved | undefined {
  let left = `${transform ?? ""}`,
    m = at;
  left = left.replace(/(\w+)\s*\(([^)]*)\)/g, (all, name, list) => {
    const [a, b, ...more] = list
        .trim()
        .split(/[\s,]+/)
        .map(Number),
      turn = (a * Math.PI) / 180,
      [x = 0, y = 0] = more,
      [c, s] = [Math.cos(turn), Math.sin(turn)],
      by =
        name === "translate"
          ? [1, 0, 0, 1, a, b ?? 0]
          : name === "scale"
            ? [a, 0, 0, b ?? a, 0, 0]
            : name === "rotate"
              ? [c, s, -s, c, (b ?? 0) - c * (b ?? 0) + s * x, x - s * (b ?? 0) - c * x]
              : name === "matrix"
                ? [a, b, x, y, more[2], more[3]]
                : [];
    if (by.length < 6 || by.some((n) => !Number.isFinite(n))) return all;
    m = times(m, by);
    return "";
  });
  return /[^\s,]/.test(left) ? undefined : m;
}
/** Whether a shape is wholly outside what's seen, with a line `wide` round it. */
export function outside(tag: string, p: any, wide: number, m: Moved, [l, t, r, b]: Box) {
  const [x, y, X, Y] = boxOf(tag, p),
    far = [x - wide, X + wide].flatMap((u) =>
      [y - wide, Y + wide].map((v) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]]),
    ),
    all = (is: (q: number[]) => boolean) => far.every(is);
  return (
    all((q) => q[0] < l) || all((q) => q[0] > r) || all((q) => q[1] < t) || all((q) => q[1] > b)
  );
}
