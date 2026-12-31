// What a space has learned, in one matrix of its factors with three layers: what others run (research), what was made here
// (creative), and how that did (results). Only results say something works: what others do is a reason to try it.
import type { Ads, Posted } from "../ads.ts";
import { type Factors, fits } from "./cut.ts";
import { times } from "./report.ts";

/** What an ad account counts of an ad, as a column of results.csv. */
export const COUNTS = [
  "spend",
  "value",
  "signups",
  "sales",
  "installs",
  "clicks",
  "seen",
  "held",
  "ended",
] as const;
type Count = (typeof COUNTS)[number];
export type Counts = Partial<Record<Count, number>>;
export type Result = {
  factors: Factors;
  name: string;
  video?: string;
  /** how many ads it ran as */
  runs?: number;
} & Counts;
/** Where a post was, by how its id starts. */
export const SOURCES: Record<string, string> = {
  ads: "Meta ads",
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube",
};
/** The shapes videos and pictures are made in, wide over high. */
const SHAPES = { "9:16": 9 / 16, "4:5": 4 / 5, "1:1": 1, "16:9": 16 / 9 };
export const shape = (width: number, height: number) =>
  Object.entries(SHAPES).find(([, s]) => Math.abs(width / height / s - 1) < 0.06)?.[0];
/** What's so of a post by itself, which nobody has to sort it by. */
export const FACTS = ["source", "size"];
const facts = (r: { id: string; size?: string }): Factors => ({
  ...(SOURCES[r.id.split("-")[0]] && { source: SOURCES[r.id.split("-")[0]] }),
  ...(r.size && { size: r.size }),
});
/** Research as what was said of it leaves it: on the matrix, waiting, or left out. `picks` is the last word on a post by its
 *  id, a value as opening=price, or a factor by its name. Without a value or a factor its posts stay, and aren't sorted by
 *  it. */
export function sorted(
  rows: { post: Omit<Research, "factors">; as: Factors }[],
  given: Record<string, Meaning>,
  picks: Map<string, string>,
): Pick<Learned, "research" | "proposed" | "left" | "meanings"> {
  const off = (k: string) => picks.get(k) === "no",
    research: Research[] = [],
    meanings: Learned["meanings"] = {},
    proposed: Learned["proposed"] = { research: [], meanings: {} },
    left: Learned["left"] = { research: [], meanings: {}, factors: [] },
    known: Record<string, Meaning> = structuredClone(given);
  for (const { post, as } of rows) {
    const is = picks.get(post.id),
      // what's so of a post comes after what it was sorted as
      its = Object.entries({ ...as, ...facts(post) });
    (is === "no" ? left : is === "yes" ? { research } : proposed).research.push({
      ...post,
      factors: Object.fromEntries(its.filter(([k, v]) => !off(k) && !off(`${k}=${v}`))),
    });
    for (const [k, v] of Object.entries(facts(post))) (known[k] ??= {})[v] ??= {};
  }
  const on = new Set(
    research.flatMap((r) => Object.entries(facts(r)).map(([k, v]) => `${k}=${v}`)),
  );
  for (const [k, values] of Object.entries(known)) {
    if (off(k)) left.factors.push(k);
    for (const [v, means] of Object.entries(values)) {
      const is = picks.get(`${k}=${v}`),
        to =
          off(k) || is === "no" ? left : is === "yes" || on.has(`${k}=${v}`) ? undefined : proposed;
      ((to?.meanings ?? meanings)[k] ??= {})[v] = means;
    }
  }
  return { research, meanings, proposed, left };
}
/** What's known, as it will be once the server has heard what somebody just chose: for the page to show meanwhile. What only
 *  the server can say, such as what a factor that's put back says of each post, comes with its answer. */
export function chosen(was: Learned, does: string, what: string[], who: string): Learned {
  const is = structuredClone(was),
    { proposed, left } = is;
  if (does === "like" || does === "unlike" || does === "pass") {
    const [kind, ...named] = what,
      each = kind === "reference" ? named.map((id) => ["", id]) : [named];
    for (const [list, on] of [
      [is.liked, does === "like"],
      [is.passed, does === "pass"],
    ] as const)
      for (const [project, title] of each) {
        let one = list.find((x) => x.kind === kind && x.project === project && x.title === title);
        if (!one) {
          const its = kind === "pattern" && !project ? title.split("; ") : [],
            factors = Object.fromEntries(its.map((x) => x.split("=")));
          one = { kind: kind as Liked["kind"], project, title, text: "", factors, of: [], who: [] };
          list.push(one);
        }
        one.who = [...one.who.filter((w) => w !== who), ...(on ? [who] : [])];
      }
    is.liked = is.liked.filter((x) => x.who.length);
    is.passed = is.passed.filter((x) => x.who.length);
    return is;
  }
  const move = (from: Learned["meanings"], to: Learned["meanings"], k: string, v: string) => {
      if (!from[k]?.[v]) return;
      (to[k] ??= {})[v] = from[k][v];
      delete from[k][v];
      if (!Object.keys(from[k]).length) delete from[k];
    },
    unsort = (k: string, v?: string) => {
      for (const r of [...is.research, ...proposed.research])
        if (v === undefined || r.factors[k] === v) delete r.factors[k];
    },
    to = { add: is.research, leave: left.research, back: proposed.research }[does]!,
    on = { add: is.meanings, leave: left.meanings, back: proposed.meanings }[does]!;
  if (what.includes("all"))
    what = [
      ...proposed.research.map((r) => r.id),
      ...Object.entries(proposed.meanings).flatMap(([k, l]) =>
        Object.keys(l).map((v) => `${k}=${v}`),
      ),
    ];
  for (const w of new Set(what)) {
    const [k, v] = w.split(/=(.*)/);
    for (const l of [is.research, proposed.research, left.research]) {
      const i = l.findIndex((r) => r.id === w);
      if (i >= 0 && l !== to) to.push(...l.splice(i, 1));
    }
    if (v !== undefined) {
      for (const from of [is.meanings, proposed.meanings, left.meanings])
        if (from !== on) move(from, on, k, v);
      if (does === "leave") unsort(k, v);
    } else if (does === "leave" && (is.meanings[k] || proposed.meanings[k])) {
      left.factors = [...new Set([...left.factors, k])];
      for (const from of [is.meanings, proposed.meanings])
        for (const x of Object.keys(from[k] ?? {})) move(from, left.meanings, k, x);
      unsort(k);
    } else if (does === "back" && left.factors.includes(k)) {
      left.factors = left.factors.filter((x) => x !== k);
      for (const x of Object.keys(left.meanings[k] ?? {}))
        move(left.meanings, proposed.meanings, k, x);
    }
  }
  return is;
}
/** How far one factor says what another does already, 0 to 1: Cramér's V, less what chance alone would give. */
export function overlap(all: Factors[], a: string, b: string) {
  const l = all.filter((f) => f[a] && f[b]),
    n = l.length,
    count = (key: (f: Factors) => string) =>
      new Map([...Map.groupBy(l, key)].map(([k, its]) => [k, its.length])),
    x = count((f) => f[a]),
    y = count((f) => f[b]),
    both = count((f) => JSON.stringify([f[a], f[b]]));
  if (n < 30 || x.size < 2 || y.size < 2) return 0;
  let off = 0;
  for (const [i, p] of x)
    for (const [j, q] of y)
      off += ((both.get(JSON.stringify([i, j])) ?? 0) - (p * q) / n) ** 2 / ((p * q) / n);
  const less = (k: number) => k - (k - 1) ** 2 / (n - 1),
    phi = Math.max(0, off / n - ((x.size - 1) * (y.size - 1)) / (n - 1));
  return Math.sqrt(phi / (Math.min(less(x.size), less(y.size)) - 1));
}
/** What's wrong with how research was sorted, to whoever sorted it. */
export function muddled(
  l: Pick<Learned, "research" | "meanings" | "own"> & Partial<Pick<Learned, "proposed">>,
): string[] {
  const posts = [...l.research, ...(l.proposed?.research ?? [])].map((r) => r.factors),
    own = Object.values(l.own),
    // a factor can have values that are in already and others that still wait for a yes
    known: Record<string, Meaning> = { ...l.meanings };
  for (const [k, m] of Object.entries(l.proposed?.meanings ?? {})) known[k] = { ...m, ...known[k] };
  const names = [...new Set([...Object.keys(known), ...posts.flatMap(Object.keys)])].filter(
      (k) => !FACTS.includes(k),
    ),
    out: string[] = [];
  for (const [i, k] of names.entries()) {
    const has = posts.filter((f) => f[k]);
    if (has.length < posts.length * 0.6)
      out.push(
        `${k} is empty on ${posts.length - has.length} of ${posts.length} posts: ask something that can be seen on most of them, or drop it`,
      );
    for (const v of new Set([...Object.keys(known[k] ?? {}), ...has.map((f) => f[k])])) {
      const n = has.filter((f) => f[k] === v).length;
      if (!known[k]?.[v]) out.push(`${k}=${v} isn't in factors/${k}.csv`);
      else if (n < 3 && !own.some((f) => f[k] === v))
        out.push(`${k}=${v} has ${n} posts: it takes three to be worth a value of its own`);
    }
    for (const b of names.slice(i + 1)) {
      const v = overlap(posts, k, b);
      if (v >= OVERLAP)
        out.push(
          `${k} and ${b} mostly say the same (${v.toFixed(2)} of 1): keep the one that's more use to somebody planning a video, or make one of them`,
        );
    }
  }
  return out;
}
const OVERLAP = 0.6;
/** Somebody else's post or ad. */
export type Research = {
  factors: Factors;
  id: string;
  who: string;
  /** the folder in the workspace that its picture and its account are in */
  from: string;
  url: string;
  text: string;
  picture?: string;
  /** its shape, where that's known: 9:16 */
  size?: string;
  /** its video, or each of its pictures, for as long as they're kept */
  files?: string[];
  /** what's said in its video */
  said?: string;
  says?: string;
  score?: number;
  times?: number;
  views?: number;
  likes?: number;
  comments?: number;
  /** likes, comments, shares and saves */
  did?: number;
  /** whether it plainly did well or badly, for its account */
  went?: "well" | "badly";
  /** an ad's other copies: it counts once */
  copies?: { id: string; url: string }[];
  /** when it went up, and an ad's last day */
  at?: number;
  until?: number;
};
/** What somebody said under a post. Who they are is nobody's business here. */
export type Heard = { on: string; text: string; likes: number };
/** A factor as it's told apart: what each value means, so two people would sort a video the same way. */
export type Meaning = Record<string, { means?: string; also?: string }>;
/** What can be starred: something to make, what several posts have in common, or one post. */
export const STARRED = ["idea", "pattern", "reference"] as const;
/** Something research came up with, as it was when it was starred, and who did. A reference goes by its post's id. */
export type Liked = {
  kind: (typeof STARRED)[number];
  project: string;
  title: string;
  text: string;
  factors: Factors;
  of: string[];
  who: string[];
};
export type Learned = {
  goal?: string;
  /** who's watched, as links */
  watch: string[];
  meanings: Record<string, Meaning>;
  research: Research[];
  /** what research found that nobody has said yes or no to: posts, and the factors' values that came with them */
  proposed: { research: Research[]; meanings: Record<string, Meaning> };
  /** what somebody left out of it, which can be put back */
  left: { research: Research[]; meanings: Record<string, Meaning>; factors: string[] };
  /** what somebody starred, the most starred first */
  liked: Liked[];
  /** and what they said isn't for them, each with who said so */
  passed: Liked[];
  /** what was looked up and never sorted, and what the space's own identity posted: to be shown, not learned from */
  loose: Research[];
  /** what people said under any of them, the most liked first */
  heard: Heard[];
  /** what a video made here is, by its file, as PROJECT/FILE */
  own: Record<string, Factors>;
  results: Result[];
  /** the ad accounts its results come from, and the ads that aren't known to be any video here */
  ads?: Ads;
  /** what its own accounts posted, and which video made here each is, where that's known */
  posts?: Did[];
};
export type Did = Posted & { video?: string; factors: Factors };

export const money = (x: number, currency = "USD") =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: x < 10 ? 2 : 0,
    maximumFractionDigits: x < 10 ? 2 : 0,
  }).format(x);
/** What a space can go by: its name, one count over another, and whether less is better. */
const GOALS: [name: string, top: Count, under: Count, says: string][] = [
  ["cost per purchase", "spend", "sales", "a purchase"],
  ["cost per signup", "spend", "signups", "a signup"],
  ["cost per install", "spend", "installs", "an install"],
  ["cost per click", "spend", "clicks", "a click"],
  ["return on spend", "value", "spend", "back for each dollar"],
  ["click rate", "clicks", "seen", "clicked"],
  ["hook rate", "held", "seen", "watched past the start"],
  ["hold rate", "ended", "seen", "watched to the end"],
];
export const goals = GOALS.map(([name]) => name);
export type Goal = {
  name: string;
  at: number;
  low: boolean;
  short: string;
  say: (n: number) => string;
  /** what happened, out of what, and how often it did: more of them is more to go on */
  of: (r: Result) => [got: number, from: number, times: number] | undefined;
};
/** A goal as it's written: cost per purchase 28, or click rate 1.2%. */
export function goalOf(text?: string, currency = "USD"): Goal | undefined {
  const [, name, n, pc] =
      /^(.*?)\s*\$?([\d.]+)\s*(%?)\s*$/.exec(text?.trim().toLowerCase() ?? "") ?? [],
    g = GOALS.find((x) => x[0] === name);
  if (!g || !+n) return;
  const [, top, under, short] = g,
    low = top === "spend",
    rate = !low && top !== "value";
  return {
    name: g[0],
    at: rate && (pc || +n >= 1) ? +n / 100 : +n,
    low,
    short,
    say: (x) =>
      rate
        ? `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`
        : low
          ? money(x, currency)
          : `${x.toFixed(1)}×`,
    of: (r) => {
      const a = r[low ? under : top],
        b = r[low ? top : under];
      return a === undefined || !b ? undefined : [a, b, top === "value" ? (r.sales ?? 0) : a];
    },
  };
}

export type Does = { name: string; value: string; who: number; posts: number; times: number };
/** How each value does for those who are watched, the best first: the middle one of its posts, each over its own account's
 *  usual. An ad is left out, since how long one ran is another kind of number. */
export function compared(research: Research[], only?: string): Does[] {
  const by = new Map<string, { name: string; value: string; who: Set<string>; of: number[] }>();
  for (const r of research)
    if (r.score && !r.id.startsWith("ads-"))
      for (const [name, value] of Object.entries(r.factors)) {
        if (only && name !== only) continue;
        const key = JSON.stringify([name, value]),
          is = by.get(key) ?? { name, value, who: new Set(), of: [] };
        is.who.add(r.who);
        is.of.push(r.score);
        by.set(key, is);
      }
  return [...by.values()]
    .map(({ name, value, who, of }) => ({
      name,
      value,
      who: who.size,
      posts: of.length,
      times: of.sort((a, b) => a - b)[of.length >> 1],
    }))
    .sort((a, b) => b.times - a.times);
}
/** What there is to go on, and what does well for more than one of those who are watched: one brand's luck isn't a
 *  pattern. */
export const standing = ({ research, results }: Pick<Learned, "research" | "results">) => ({
  posts: research.length,
  brands: new Set(research.map((r) => r.who)).size,
  results: results.length,
  good: compared(research)
    .filter((x) => x.who > 1 && x.posts > 2 && x.times >= 1.2)
    .slice(0, 3),
});
/* How sure it is. Each ad says something of its square, and more when more people answered. A square with little of its own
   leans on its row and its column, and lets go of them as its own ads come in. */
export type Guess = {
  ads: number;
  /** the middle guess, as the goal is counted */
  at: number;
  /** 0 to 1: that it meets the goal */
  sure: number;
  call: "works" | "not" | "early";
};
const phi = (z: number) => {
  const t = 1 / (1 + (0.3275911 * Math.abs(z)) / Math.SQRT2),
    y =
      1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        Math.exp((-z * z) / 2);
  return (1 + Math.sign(z) * y) / 2;
};
/** How much ads differ in the same square, rows and columns from each other, and squares from what their two would say. */
const AD = 0.3,
  LINE = 0.25,
  PAIR = 0.18;
const pool = (l: { x: number; v: number }[], mean: number, sd: number) => {
  const w = l.reduce((a, o) => a + 1 / o.v, 1 / sd ** 2);
  return { m: (mean / sd ** 2 + l.reduce((a, o) => a + o.x / o.v, 0)) / w, v: 1 / w };
};
/** A goal as more of what's wanted for each of what it takes, so what's higher is better. */
const aimed = (g: Goal) => (g.low ? 1 / g.at : g.at);
/** One thing that was tried: what it was, how it did as a logarithm, and how far off that may be, squared. */
type Seen = { at: Factors; x: number; v: number };
/** How far one post's views land from what its like usually gets: measured on accounts with ten posts and more, it's three
 *  or four times either way. What it was explains a good deal less than that. */
const POST = 1.2,
  KIND = 0.5;
function seenAds(results: Result[], goal: Goal): Seen[] {
  const all = results.flatMap((r) => {
      const n = goal.of(r);
      return n ? [{ at: r.factors, n }] : [];
    }),
    // half of one more, at just the goal: a dollar spent and nothing sold says next to nothing, and thousands say a lot
    half =
      0.5 * (all.reduce((a, { n }) => a + n[0], 0) / all.reduce((a, { n }) => a + n[2], 0) || 1);
  return all.map(({ at, n: [got, from, times] }) => ({
    at,
    x: Math.log((got + half) / (from + half / aimed(goal))),
    v: 1 / (times + 0.5) + AD ** 2,
  }));
}
/** A post under a week old is still being watched, and one that was paid for says nothing: neither has a score. */
const seenPosts = (posts: Did[]): Seen[] =>
  posts.flatMap((p) =>
    p.times && p.score !== undefined ? [{ at: p.factors, x: Math.log(p.times), v: POST ** 2 }] : [],
  );
function judged(l: Seen[], want: number, say: (m: number) => number, line = LINE, pair = PAIR) {
  const middle = pool(l, want, 1).m;
  return (at: Factors): Guess => {
    const mine = l.filter((o) => fits(at, o.at)),
      lines = Object.entries(at).map(([k, v]) =>
        pool(
          l.filter((o) => o.at[k] === v),
          middle,
          line,
        ),
      ),
      g =
        lines.length < 2
          ? (lines[0] ?? pool(l, want, 1))
          : pool(
              mine,
              middle + lines.reduce((a, x) => a + x.m - middle, 0),
              Math.sqrt(pair ** 2 + lines.reduce((a, x) => a + x.v, 0) / 2),
            ),
      sure = phi((g.m - want) / Math.sqrt(g.v));
    return {
      ads: mine.length,
      at: say(g.m),
      sure,
      call: mine.length < 3 ? "early" : sure > 0.9 ? "works" : sure < 0.1 ? "not" : "early",
    };
  };
}
export const judge = (results: Result[], goal: Goal) =>
  judged(seenAds(results, goal), Math.log(aimed(goal)), (m) => Math.exp(goal.low ? -m : m));
/** The same for posts, against what their own account usually gets. A view isn't a sale, so the two are never added up. */
export const judgePosts = (posts: Did[]) => judged(seenPosts(posts), 0, Math.exp, KIND, PAIR);

/** A test: videos that differ in one thing, and how each side of it did, the best first. */
export type Trial = {
  by: string;
  on: "ads" | "posts";
  sides: { value: string; n: number; at: number; says: string; video: string }[];
  /** 0 to 1: that the first really is better than the next */
  sure: number;
  won: boolean;
  /** how long all its sides have been out, in days */
  days: number;
  /** how many more posts of each would settle it, if they go on as they have */
  more?: number;
};
/** How a test stands, from what its own videos did: as ads where there's a goal to go by, or else as posts. */
export function trial(
  by: string[],
  results: Result[],
  posts: Did[],
  goal?: Goal,
  /** when each video was made, for ads, which don't say when they began */
  made: Record<string, number> = {},
): Trial | undefined {
  const paid = goal ? results.filter((r) => goal.of(r)) : [],
    free = posts.filter((p) => p.times && p.score !== undefined);
  for (const on of ["ads", "posts"] as const) {
    const tests = by.flatMap((name): Trial[] => {
      const all: (Result | Did)[] = on === "ads" ? paid : free,
        values = [...new Set(all.flatMap((r) => r.factors[name] ?? []))];
      if (values.length < 2) return [];
      const l = on === "ads" ? seenAds(paid, goal!) : seenPosts(free),
        middle = pool(l, on === "ads" ? Math.log(aimed(goal!)) : 0, 1).m,
        sides = values
          .map((value) => {
            const its = all.filter((r) => r.factors[name] === value),
              g = pool(
                l.filter((o) => o.at[name] === value),
                middle,
                on === "ads" ? LINE : KIND,
              ),
              at = Math.exp(on === "ads" && goal!.low ? -g.m : g.m);
            return { value, n: its.length, at, g, video: its[0].video!, its };
          })
          .sort((a, b) => b.g.m - a.g.m),
        [a, b] = sides,
        sure = phi((a.g.m - b.g.m) / Math.sqrt(a.g.v + b.g.v)),
        // what each did as it was counted: the guess leans to the middle, and that isn't what anybody saw
        did = (its: (Result | Did)[]) => {
          if (on === "posts")
            return Math.exp(its.reduce((n, p) => n + Math.log((p as Did).times!), 0) / its.length);
          let [got, from] = [0, 0];
          for (const r of its) {
            const [g, f] = goal!.of(r as Result)!;
            got += g;
            from += f;
          }
          return goal!.low ? from / got : got / from;
        },
        gap = Math.abs(Math.log(did(a.its) / did(b.its)));
      const is: Trial = {
        by: name,
        on,
        sure,
        days:
          (Date.now() -
            Math.max(
              ...sides.map((s) =>
                Math.min(...s.its.map((r) => ("at" in r ? r.at : (made[r.video!] ?? Date.now())))),
              ),
            )) /
          86400e3,
        // three each is the least: two can always be luck
        won: sure > 0.9 && a.n > 2 && b.n > 2,
        ...(on === "posts" && {
          more: Math.max(1, Math.ceil((2 * POST ** 2 * 1.64) / gap ** 2) - Math.min(a.n, b.n)),
        }),
        sides: sides.map(({ g: _, its, ...s }) => {
          const x = did(its);
          return {
            ...s,
            says:
              on === "posts"
                ? `${times(x)} its usual`
                : Number.isFinite(x)
                  ? `${goal!.say(x)} ${goal!.short}`
                  : "none yet",
          };
        }),
      };
      return [is];
    });
    // where they differ in several things, it's the one there's the most to go on for, and never the one that looks best
    const least = (t: Trial) => t.sides.map((s) => s.n).sort((a, b) => b - a)[1];
    if (tests.length) return tests.reduce((a, b) => (least(b) > least(a) ? b : a));
  }
}
/** What came of a test, as a report: every number in it is counted, so none of it's anybody's opinion. */
export function verdict(t: Trial, title: string) {
  const [a, b] = t.sides,
    what = t.on === "ads" ? "ad" : "post",
    n = (s: Trial["sides"][number]) => `${s.n} ${what}${s.n === 1 ? "" : "s"}`,
    // said once of the first, it goes for the other too
    beside = b.says.replace(" its usual", ""),
    up = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
  return `# ${t.won ? `${up(a.value)} won` : `Too early to say which ${t.by} is better`}

${
  t.won
    ? `**${up(a.value)}** did better than ${b.value} in ${title}: ${a.says}, beside ${beside}. There are ${Math.floor(t.sure * 100)} chances in 100 that it really is better.`
    : `In ${title}, **${a.value}** is ahead with ${a.says}, beside ${beside} for ${b.value}. That could still be luck: there are only ${Math.floor(t.sure * 100)} chances in 100 that it really is better.`
}

<Videos>
${t.sides.map((s) => `- ${s.video}: **${up(s.value)}**, ${s.says}, ${n(s)}`).join("\n")}
</Videos>

## What to do next

${
  t.won
    ? `Make the next ones with ${a.value}, and test something else beside it.`
    : t.more && t.more <= 12
      ? `If it goes on like this, about ${t.more} more ${t.more === 1 ? "post" : "posts"} of each would settle it.`
      : t.on === "posts"
        ? "They're so close that it would take dozens of posts to tell them apart. Use whichever you like better, and test something bolder."
        : "Let both go on until each has sold more, or test something bolder."
}

<More title="How sure is this?">
${
  t.on === "posts"
    ? "Each post is held against what its own account usually gets. One post's views land three or four times above or below that by luck alone, so it takes several of each. Posts under a week old, and ones that look paid for, aren't counted."
    : "Every video's ads are added up. One that sold little says little, so it counts for less."
}
</More>
`;
}
/** What's known for sure, a line each: what an agent is told before it makes something. */
export function known({ results, goal: text, ads, posts = [] }: Learned): string[] {
  const goal = goalOf(text, ads?.accounts[0]?.currency);
  return [
    ...(goal
      ? certain(
          results,
          judge(results, goal),
          (g) =>
            `${goal.say(g.at)} ${goal.short}, from ${g.ads} videos, for a goal of ${goal.say(goal.at)}`,
        )
      : []),
    ...certain(
      posts,
      judgePosts(posts),
      (g) => `${g.at.toFixed(1)}× what the account usually gets, from ${g.ads} posts`,
      " as a post",
    ),
  ];
}
function certain(
  l: { factors: Factors }[],
  guess: (at: Factors) => Guess,
  says: (g: Guess) => string,
  where = "",
) {
  const all = new Map<string, Factors>();
  for (const { factors } of l) {
    const l = Object.entries(factors);
    for (const [i, a] of l.entries())
      for (const b of [a, ...l.slice(i + 1)]) {
        const at = Object.fromEntries([a, b]);
        all.set(JSON.stringify(at), at);
      }
  }
  const sure = [...all.values()]
    .map((at) => ({ at, g: guess(at) }))
    .filter(({ g }) => g.call !== "early");
  return sure
    .filter(
      // two together say nothing new when one of them does the same alone
      ({ at, g }) =>
        !sure.some(
          (x) =>
            x.g.call === g.call &&
            Object.keys(x.at).length < Object.keys(at).length &&
            fits(x.at, at),
        ),
    )
    .sort((a, b) => Math.abs(b.g.sure - 0.5) - Math.abs(a.g.sure - 0.5) || b.g.ads - a.g.ads)
    .slice(0, 12)
    .map(
      ({ at, g }) =>
        `${Object.entries(at)
          .map(([k, v]) => `${k} ${v}`)
          .join(" with ")} ${g.call === "works" ? "works" : "doesn't work"}${where}: ${says(g)}`,
    );
}
