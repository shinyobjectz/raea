// The commands that work on a space: raea add, find, keep, remove and the rest. Each gives back data, which is the same for
// the command line, an agent and the page; say.ts puts it in words. Every time in it is in samples, 48,000 a second.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, projectFile, join, relative } from "../path.ts";
import {
  around,
  type Cut,
  type Edit,
  type Entry,
  type Factors,
  type Ink,
  type Op,
  plays,
  RATE,
  spoken,
  standing,
  those,
  without,
  type Word,
} from "./cut.ts";
import {
  filmIn,
  answers,
  type By,
  type Finding,
  find,
  found,
  identity,
  job,
  decide,
  readBy,
  readers,
  star,
  finds,
  learned,
  open,
  opened,
  pages,
  type Project,
  Refused,
  follow,
  links,
  start,
} from "./project.ts";
import { like } from "../alike.ts";
import { OURS, purse } from "../identity.ts";
import { type Account, choices, postings, ran, read as readAds, say as sayAd } from "../ads.ts";
import { goalOf, known, type Learned, type Trial, trial, verdict } from "./learned.ts";
import { amiss } from "./report.ts";
import {
  caption,
  entry,
  type Example,
  examples,
  note,
  PIECES,
  rendered,
  shared,
  toPost,
  type Video,
  videosOf,
  where,
} from "./review.ts";
import { clock, seconds, type Span, stretch, talk } from "./say.ts";
import { hasToBe } from "./so.ts";
import { flow, now, onward, others, type Stage, stage } from "./steps.ts";
import type { Way } from "./ways.ts";

/** "0:14.5" or "14.5", in samples. */
export function moment(t: string) {
  const m = `${t}`.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!m) throw new Refused(`"${t}" isn't a time like 0:14.5`);
  return Math.round((+(m[1] ?? 0) * 60 + +m[2]) * RATE);
}
/** Nobody finds one of these by trying. */
export const newToken = () => randomBytes(18).toString("base64url");
/** Where a link leads: this workspace's own address, where it has one. */
export const linkOf = (token: string) =>
  /^https:/.test(token) ? token : `${process.env.RAEA_AT ?? "http://localhost:4100/"}for/${token}/`;
/** What lets whoever it's for see all that's made so far. Nobody can open a link to somebody's own computer. */
export function shows(p: Project) {
  if (!process.env.RAEA_AT)
    throw new Refused("others can't open a link to this computer: send the file itself");
  return { op: "share" as const, token: shared(p.log())?.token ?? newToken() };
}
/** Factors as they're typed: "opening=price,body=short". */
export const factorsOf = (s?: string): Factors =>
  Object.fromEntries(
    (s ? s.split(",") : []).map((one) => {
      const m = one.match(/^([^=]+)=(.+)$/);
      if (!m) throw new Refused(`"${one}" isn't a factor like opening=price`);
      return [m[1].trim(), m[2].trim()];
    }),
  );
const number = (s: string) => {
    if (!/^\d+$/.test(`${s}`)) throw new Refused(`"${s}" isn't a number`);
    return +s;
  },
  /** the number of something that was made, which goes by r12 */
  made = (s: string) => number(s.replace(/^r/, "")),
  isPick = (s?: string) => /^p\d+$/.test(s ?? "");
/** For what no agent decides. */
const onlyPerson = ({ by }: By, does: string) => {
  if (by !== "person") throw new Refused(`only a person ${does}`);
};

/** An edit, and what it did in words. */
export type Logged = Edit & { did: string };
type Both = [least: number, most: number];
/** What an edit did, with what the automations made of it, and how long the videos were and are. */
export type Done = {
  edits: Logged[];
  automated: Logged[];
  was: Both;
  now: Both;
  failed: { name: string; error?: string }[];
};
export type Noted = Entry<"note"> & {
  /** where its moment is now, if it's still in the cut */
  now?: number;
  render?: { id: number; for: Factors; file: string };
  /** the moment as it was, and as it is since it was answered */
  picture?: string;
  after?: string;
  answers: Logged[];
};
type Where = { source: number; name: string; at: number; pick: number };
type Seen = { source: number; from: number; to: number; what: string } | { not: string };
/** What each command gives back. */
export type Answers = {
  add: (Awaited<ReturnType<Project["add"]>> & { file: string })[];
  find: {
    sources: {
      id: number;
      name: string;
      file?: string;
      length: number;
      words: (Word & { voice?: string; used: boolean })[];
      /** what's seen and written in it, by name */
      seen: string[];
    }[];
    words: Word[];
    said: (Span & { first: number; last: number })[];
    seen: Seen[];
    none: string;
  };
  cut: {
    videos: { factors: Factors; length: number }[];
    picks: (Span & {
      id: number;
      for: Factors;
      over: boolean;
      start?: number;
      length: number;
      parts: number;
      words?: [first: number, last: number];
      text: string;
    })[];
    uses: Cut["uses"];
    length: number;
  };
  videos: Video[];
  why: { at: number; sound: Where; picture?: Where; word?: Cut["words"][number]; edits: Logged[] };
  log: (Logged & { stands: boolean })[];
  back: Done & { files: string[]; skipped: string[] };
  note: { notes: Noted[] } | { id: number; on?: number; kept: boolean };
  made: { id: number; file: string };
  share: { link?: string };
  learn: Learned & { known: string[] };
  trial: { test?: Trial; report?: string };
  ads: { choices: Account[] };
  alike: { posts: string[] };
  read: Pick<Stage, "read">;
  stage: Stage;
  brief: ReturnType<typeof job> & {
    /** the workflow it goes through, what it's asked for, and what's done now */
    way: Stage & {
      about: string;
      now?: {
        title: string;
        text: string;
        ways: Way[];
        /** why it was sent here, and from where */
        why?: string;
        from?: string;
      };
      next: string;
    };
    skills: { title: string; text: string }[];
    notes: Noted[];
    examples: Example[];
    /** what results say for sure */
    known: string[];
  };
  check: Finding[];
} & Record<
  | "fix"
  | "keep"
  | "remove"
  | "restore"
  | "move"
  | "split"
  | "replace"
  | "picture"
  | "use"
  | "undo"
  | "answer"
  | "approve"
  | "step"
  | "ask",
  Done
>;

type Given = {
  p: Project;
  args: string[];
  v: any;
  by: By;
  text: (e: Edit) => string;
  edit: (make: (cut: Cut, log: Edit[]) => Op[]) => Promise<Done>;
  one: () => Factors;
};
/** A pick by its name, still in the cut. */
function pick(s: string | undefined, cut: Cut) {
  const k = cut.picks.find((q) => `p${q.id}` === s);
  if (!k)
    throw new Refused(
      `${s ? `"${s}" isn't a pick in the cut` : "which pick?"}: raea cut lists them, as p7`,
    );
  if (k.gone) throw new Refused(`${s} isn't in the cut any more`);
  return k;
}
const after = (v: any, cut: Cut) =>
  v.after === undefined ? undefined : v.after === "start" ? 0 : pick(v.after, cut).id;
const bare = ({ source, from, to }: Span): Span => ({ source, from, to });
const lengths = (p: Project): Both => {
  const all = p.videos().map((f) => p.cut(f).length);
  return [Math.min(...all), Math.max(...all)];
};
function sightings(p: Project, one?: number, want = "") {
  const out: Seen[] = [];
  for (const r of p.rows()) {
    if (one && r.id !== one) continue;
    const s = p.seen(r.id),
      [places, things, writing] = [s.places, s.things, s.writing].map((l) =>
        Map.groupBy(l, (t) => t.from),
      ),
      lines = s.sounds.map(({ from, to, name }) => ({
        from,
        to,
        what: `hears ${name.toLowerCase()}`,
      }));
    if (s.deaf && !want) out.push({ not: `s${r.id} wasn't listened to: ${s.deaf}` });
    if (s.blind && !want) out.push({ not: `s${r.id} wasn't looked at: ${s.blind}` });
    for (const from of new Set([places, things, writing].flatMap((m) => [...m.keys()]))) {
      const [where = [], names = [], words = []] = [places, things, writing].map((m) =>
          m.get(from),
        ),
        { to } = [...where, ...names, ...words][0],
        close = s.people.filter((q) => q.at >= from && q.at < to && q.h > 0.4),
        near = Math.max(0, ...[...Map.groupBy(close, (q) => q.at).values()].map((l) => l.length)),
        says = [...new Set(words.map((t) => `"${t.name}"`))].join(" "),
        what = [
          where.at(-1)?.name,
          near && `${near} ${near === 1 ? "person" : "people"} near`,
          ...new Set(names.map((t) => ("like" in t && t.like ? `${t.name} (${t.like})` : t.name))),
          says && `says ${says}`,
        ];
      lines.push({ from, to, what: what.filter(Boolean).join("; ") });
    }
    for (const l of lines.sort((a, b) => a.from - b.from))
      if (!want || l.what.toLowerCase().includes(want)) out.push({ source: r.id, ...l });
  }
  return out;
}

/** What a space has learned, each result with the factors of the video it's of. */
function ownResults(p: Project): Learned {
  const all = learned(p.space),
    sent = new Map<string, string>(),
    made = new Map<string, Factors>(),
    counts = all.results.some((r) => r.video) || existsSync(join(p.space, "ads.json"));
  let since = Number.POSITIVE_INFINITY;
  for (const [name, q] of counts ? opened(p.space) : [])
    for (const e of q.log())
      if (e.op === "share")
        for (const [file, id] of Object.entries(e.posts ?? {})) sent.set(id, `${name}/${file}`);
      else if (e.op === "render") {
        made.set(`${name}/${e.file}`, e.for);
        since = Math.min(since, Date.parse(e.when ?? "") || since);
      }
  const { ads, results, posts } = ran(p.space, made, sent, since),
    is = (video = ""): Factors => ({ ...all.own[video], ...made.get(video) });
  return {
    ...all,
    ads,
    posts: posts.flatMap((x) => (x.video ? { ...x, factors: is(x.video) } : [])),
    results: [...all.results, ...results].map((r) => ({
      ...r,
      factors: { ...is(r.video), ...r.factors },
    })),
  };
}
/** Every command here: how it's used, how many words it needs, and what it does. */
const LIST: {
  [K in keyof Answers]: [
    usage: string,
    needs: number,
    run: (g: Given) => Answers[K] | Promise<Answers[K]>,
  ];
} = {
  add: [
    "add FILE... [--words FILE.json]        read footage into the library",
    1,
    async ({ p, args, v }) => {
      const out: Answers["add"] = [];
      for (const file of args) out.push({ file, ...(await p.add(file, { words: v.words })) });
      return out;
    },
  ],
  find: [
    "find [sN] [IDS|TEXT] [--seen]          what's said, with the numbers edits use; what's seen; or where TEXT is",
    0,
    ({ p, args, v }) => {
      const only = /^s\d+$/.test(args[0] ?? "") ? +args.shift()!.slice(1) : undefined,
        all = p.spoken(),
        want = args.join(" ").toLowerCase();
      if (only && !all.has(only)) throw new Refused(`there's no source s${only}`);
      const nothing = { sources: [], words: [], said: [], seen: [] };
      if (/^[\d,\s-]+$|^s\d+:|^p\d+$/.test(want))
        return {
          ...nothing,
          words: p
            .ranges(want)
            .flatMap((r) =>
              all
                .get(r.source)!
                .words.filter((w, i) =>
                  r.words ? i >= r.words[0] && i <= r.words[1] : w.to > r.from && w.from < r.to,
                ),
            ),
          none: "nothing is said there",
        };
      if (!want && v.seen)
        return { ...nothing, seen: sightings(p, only), none: "nothing was seen" };
      if (!want) {
        const used = new Set(p.cut().words.flatMap((w) => (plays(w) ? w.id : [])));
        return {
          ...nothing,
          sources: p
            .rows()
            .filter((r) => !only || r.id === only)
            .map(({ id, name, length }) => {
              const by = p.voice(id),
                { words } = all.get(id)!,
                { places, things, writing } = p.seen(id),
                file = relative(p.space, p.file(id));
              return {
                id,
                name,
                /** from the space, if it's in it */
                file: /^(\.\.|\/)/.test(file) ? undefined : file,
                length,
                words: words.map((w) => ({ ...w, voice: by(w), used: used.has(w.id) })),
                seen: [...new Set([...places, ...things, ...writing].map((t) => t.name))],
              };
            }),
          none: "nothing has been added",
        };
      }
      const many = want.split(/\s+/).length,
        said = [...all.values()]
          .filter((s) => !only || s.id === only)
          .flatMap(({ words }) =>
            words.flatMap((w, i) => {
              const run = words.slice(i, i + many),
                last = run.at(-1)!;
              return plain(run.map((x) => x.text).join(" ")) === plain(want)
                ? [{ source: w.source, from: w.from, to: last.to, first: w.id, last: last.id }]
                : [];
            }),
          );
      return {
        ...nothing,
        said: v.seen ? [] : said,
        seen: sightings(p, only, want),
        none: `nothing like "${want}" was said or seen`,
      };
    },
  ],
  fix: [
    "fix WORD [TEXT] [--at 1.5-1.9]         correct a word, or where it's said (fix 63-64 --at 3.9-4.8,5.1-5.2), or every one: fix Jon John",
    1,
    ({ p, args, v, edit }) => {
      if (!/^\d/.test(args[0])) {
        const [was, ...to] = args,
          hits = [...p.spoken().values()].flatMap((s) =>
            s.words.filter((w) => plain(w.text) === plain(was)),
          );
        if (!to.length) throw new Refused("to what? raea fix Jon John");
        if (!hits.length) throw new Refused(`nobody says "${was}"`);
        return edit(() =>
          hits.map((w) => ({
            op: "say",
            word: w.id,
            text: w.text.replace(/[\p{L}\p{N}'’-]+/u, to.join(" ")),
          })),
        );
      }
      const text = args.slice(1).join(" "),
        [r, more] = p.ranges(args[0]);
      if (!r.words || more) throw new Refused("which word? raea fix 212, or 212-214 in one source");
      const { words } = p.spoken().get(r.source)!,
        [a, b] = r.words,
        mine = words.slice(a, b + 1);
      if (!text && !v.at) throw new Refused("to what? raea fix 212 Text, or --at 1.5-1.9");
      if (text && a !== b) throw new Refused("one word's text at a time");
      const times = v.at?.split(",").map((t: string) => {
        const m = t.trim().match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
        if (!m || +m[2] <= +m[1]) throw new Refused(`"${t}" isn't a stretch like 1.5-1.9`);
        return [Math.round(+m[1] * RATE), Math.round(+m[2] * RATE)];
      });
      if (times && times.length !== mine.length)
        throw new Refused(
          `${mine.length} words need ${mine.length} stretches: this is ${times.length}`,
        );
      const said = (w: { id: number; text: string; from: number; to: number }) =>
          `"${w.text}" (${w.id}), at ${seconds(w.from)}-${seconds(w.to)}`,
        before = words[a - 1],
        next = words[b + 1];
      if (times) {
        times.forEach((t: number[], i: number) => {
          if (i && t[0] < times[i - 1][1]) throw new Refused("those run into each other");
        });
        if (before && times[0][0] <= before.from)
          throw new Refused(`that starts before ${said(before)}: fix them together`);
        if (next && times.at(-1)[1] >= next.to)
          throw new Refused(`that runs past ${said(next)}: fix them together`);
        if (times.at(-1)[1] > p.sources().get(r.source)!.length)
          throw new Refused("that's past the end of the file");
      }
      const says = mine.map((w, i): Op & { op: "say" } => ({
        op: "say",
        word: w.id,
        ...(text && { text }),
        ...(times && { from: times[i][0], to: times[i][1] }),
      }));
      // a pick that begins or ends on a word still does, wherever the word turns out to be
      const was = p.spoken().get(r.source)!,
        now = spoken(
          new Map([[r.source, was]]),
          says.map((o, i) => ({ ...o, id: i + 1, by: "agent", who: "" })),
        ).get(r.source)!,
        near = was.words.flatMap((_, i) => (i >= a - 1 && i <= b + 1 && now.words[i] ? [i] : []));
      const edge = (at: number, end: "from" | "to") => {
        const i = near.find((n) => around(was, n, n)[end] === at);
        return i === undefined ? at : around(now, i, i)[end];
      };
      return edit((cut) => [
        ...says,
        ...cut.picks.flatMap((k): Op[] => {
          const from = edge(k.from, "from"),
            to = edge(k.to, "to");
          return k.gone || k.source !== r.source || to <= from || (from === k.from && to === k.to)
            ? []
            : [{ op: "replace", pick: k.id, source: k.source, from, to }];
        }),
      ]);
    },
  ],
  keep: [
    "keep IDS [--after pN|start] [--in F=V] [--over IDS]  put words (212-240), seconds (s2:1.5-4) or a name (dog) in the cut; only for some videos (--in opening=price); or only its picture, over what's said, until either ends",
    1,
    ({ p, args, v, edit }) =>
      edit((cut) => {
        const only = v.in ? factorsOf(v.in) : undefined,
          names = (f: Factors = {}) => Object.keys(f).join(),
          spans = v.over ? p.ranges(v.over) : undefined,
          over = spans && { ...bare(spans[0]), to: spans.at(-1)!.to },
          first = p.head() + 1;
        if (spans?.some((r) => r.source !== spans[0].source))
          throw new Refused("--over is one stretch of one source");
        // another opening goes where the openings are
        let at =
          after(v, cut) ??
          (only && cut.picks.findLast((k) => !k.gone && names(k.for) === names(only))?.id);
        return p.ranges(args.join(",")).map((r, i) => {
          const o: Op = { op: "keep", ...bare(r), after: at, for: only, over };
          if (at !== undefined) at = first + i;
          return o;
        });
      }),
  ],
  remove: [
    "remove IDS|pN [--in pN|F=V]            take them out, everywhere or in one pick or some videos",
    1,
    ({ p, args, v, edit }) =>
      edit((cut) =>
        isPick(args[0])
          ? args.map((a) => {
              const { id, source, from, to } = pick(a, cut);
              // taken out of some videos, it's still in the others
              return v.in
                ? { op: "remove", source, from, to, pick: id, for: factorsOf(v.in) }
                : { op: "drop", pick: id };
            })
          : p
              .ranges(args.join(","), without)
              .map((r) => ({ op: "remove", ...bare(r), ...within(v, cut) })),
      ),
  ],
  restore: [
    "restore IDS [--in pN|F=V]              put back what was taken out",
    1,
    ({ p, args, v, edit }) =>
      edit((cut) =>
        p
          .ranges(args.join(","), around)
          .map((r) => ({ op: "restore", ...bare(r), ...within(v, cut) })),
      ),
  ],
  move: [
    "move pN --after pN|start               put a pick somewhere else",
    1,
    ({ args, v, edit }) => {
      if (v.after === undefined) throw new Refused("where to? --after pN or --after start");
      return edit((cut) => [{ op: "move", pick: pick(args[0], cut).id, after: after(v, cut)! }]);
    },
  ],
  split: [
    "split pN --at WORD|SECONDS             make two picks of one, before a word or at a second of the source",
    1,
    ({ p, args, v, edit }) => {
      if (!v.at) throw new Refused("where? --at WORD, or --at SECONDS of the source, as 12.5");
      return edit((cut) => {
        const k = pick(args[0], cut),
          at = /^\d+$/.test(v.at)
            ? p.ranges(v.at)[0]
            : { source: k.source, from: Math.round(+v.at * RATE) };
        if (at.source !== k.source || !(at.from > k.from && at.from < k.to))
          throw new Refused(`that isn't inside p${k.id}, which is ${stretch(k)}`);
        return [{ op: "split", pick: k.id, at: at.from }];
      });
    },
  ],
  replace: [
    "replace pN IDS                         another take in a pick's place; what's tied to the pick stays",
    2,
    ({ p, args, edit }) =>
      edit((cut) => {
        const [r, more] = p.ranges(args.slice(1).join(","));
        if (more) throw new Refused("one stretch at a time");
        return [{ op: "replace", pick: pick(args[0], cut).id, ...bare(r) }];
      }),
  ],
  picture: [
    "picture pN --early S|--late S           a pick's picture starts this long before or after its sound; the one beside it fills in",
    1,
    ({ args, v, edit }) => {
      const late = +(v.late ?? -v.early);
      if (!Number.isFinite(late)) throw new Refused("by how long? raea picture p7 --early 0.3");
      return edit((cut) => [
        { op: "picture", pick: pick(args[0], cut).id, late: Math.round(late * RATE) },
      ]);
    },
  ],
  use: [
    "use NAME [--set key=value]... [--in F=V]  turn on an automation, or run it again: pauses (longest=0.3 leave=0.15, in seconds: what is heard in one stays), fillers, repeats, retakes (a line said again: the last go stays), beats (song=FILE every=bar, or every=energy: quick where the song is full and slow where it's calm), or automations/NAME.ts; only for some videos, or with other settings for them",
    1,
    ({ args, v, edit }) => {
      const options = Object.fromEntries(
        [v.set ?? []].flat().map((s: string) => {
          const [k, ...r] = s.split("="),
            x = r.join("=");
          return [k, x !== "" && Number.isFinite(+x) ? +x : x];
        }),
      );
      return edit(() => [
        { op: "use", name: args[0], options, ...(v.in && { for: factorsOf(v.in) }) },
      ]);
    },
  ],
  undo: [
    "undo [N|NAME]                          undo an edit: the last, number N, or an automation",
    0,
    ({ p, args, edit }) =>
      edit((_, log) => p.undoing(log, args[0] && /^\d+$/.test(args[0]) ? +args[0] : args[0])),
  ],
  cut: [
    "cut [--in F=V]                         the videos there are, and the cut, pick by pick",
    0,
    ({ p, v }) => {
      const all = p.videos(factorsOf(v.in)),
        cut = p.cut(all.length > 1 ? undefined : all[0]);
      return {
        videos: all.map((factors) => ({ factors, length: p.cut(factors).length })),
        picks: cut.picks
          .filter((k) => !k.gone)
          .map((k) => {
            const parts = (k.over ? cut.pictures : cut.parts).filter((q) => q.pick === k.id),
              words = cut.words.filter((w) => w.pick === k.id && plays(w));
            return {
              id: k.id,
              ...bare(k),
              for: k.for ?? {},
              over: !!k.over,
              start: parts[0]?.start,
              length: parts.reduce((n, q) => n + q.to - q.from, 0),
              parts: parts.length,
              ...(words.length && {
                words: [words[0].id, words.at(-1)!.id] as [number, number],
              }),
              text: words.map((w) => w.text).join(" "),
            };
          }),
        uses: cut.uses,
        length: cut.length,
      };
    },
  ],
  videos: [
    "videos                                 every video there is, the last time it was made, and where it stands",
    0,
    ({ p }) => {
      const name = basename(p.dir),
        // a workspace that posts nothing doesn't read every project for it
        posts = existsSync(join(p.space, "ads.json")) ? (ownResults(p).posts ?? []) : [];
      return videosOf(p).map((v) => {
        const its = posts.filter((x) => v.versions.some((r) => x.video === `${name}/${r.file}`));
        if (!its.length) return v;
        return {
          ...v,
          posted: its.map(({ on, url, says, went, at }) => ({ on, url, says, went, at })),
        };
      });
    },
  ],
  why: [
    "why TIME [--in F=V]                    what plays at a moment, and the edits that made it so",
    1,
    ({ p, args, one, text }) => {
      const at = moment(args[0]),
        w = p.why(at, one());
      if (!w)
        throw new Refused(
          `the cut is ${clock(p.cut(one()).length)} long, so nothing of it plays at ${args[0]}: that's the scene's own`,
        );
      const names = new Map(p.rows().map((r) => [r.id, r.name])),
        is = ({ part, at }: { part: Span & { pick: number }; at: number }): Where => ({
          source: part.source,
          name: names.get(part.source)!,
          at,
          pick: part.pick,
        }),
        apart = w.seen && (w.seen.part.pick !== w.part.pick || w.seen.at !== w.at);
      return {
        at,
        sound: is(w),
        ...(apart && { picture: is(w.seen!) }),
        word: w.word,
        edits: w.edits.map((e) => ({ ...e, did: text(e) })),
      };
    },
  ],
  log: [
    "log                                    everything done, who by and why",
    0,
    ({ p, text }) => {
      const log = p.log(),
        on = standing(log);
      return log.map((e) => ({ ...e, did: text(e), stands: on.has(e.id) }));
    },
  ],
  back: [
    "back rN                                the cut and the scene as they were for a video",
    1,
    ({ p, args, edit }) => {
      const id = made(args[0]),
        log = p.log(),
        to =
          entry(log, "render", id) ??
          log.find((e): e is Entry<"back"> => e.id === id && e.op === "back");
      if (!to)
        throw new Refused(
          `there's no video ${args[0]}: ${
            log
              .filter((e) => e.op === "render")
              .map((e) => `r${e.id}`)
              .join(", ") || "none was made"
          }`,
        );
      const skipped: string[] = [],
        moved = new Map<string, string>();
      const files = Object.fromEntries(
        Object.keys(to.files).flatMap((f) => {
          const at = projectFile(p.dir, f, true);
          if (!at) {
            skipped.push(f);
            return [];
          }
          const exists = existsSync(at),
            before = exists ? readFileSync(at, "utf8") : "";
          if (!exists || before !== to.files[f]) moved.set(f, at);
          return [[f, before]];
        }),
      );
      return edit(() => [{ op: "back", to: to.op === "render" ? to.head : to.id - 1, files }]).then(
        (d) => {
          const restored: string[] = [];
          for (const [f, at] of moved) {
            // The edit awaited the log. Check the path again, then replace rather than
            // truncating a file which might have other links outside the project.
            if (projectFile(p.dir, f, true) !== at) {
              skipped.push(f);
              continue;
            }
            const tmp = join(dirname(at), ".restore-" + randomBytes(16).toString("hex"));
            const mode = statSync(at, { throwIfNoEntry: false })?.mode;
            writeFileSync(tmp, to.files[f], { flag: "wx", mode });
            try {
              renameSync(tmp, at);
              restored.push(f);
            } finally {
              rmSync(tmp, { force: true });
            }
          }
          return { ...d, files: restored, skipped };
        },
      );
    },
  ],
  note: [
    "note [TIME TEXT] [--on rN|now] [--ink 'X,Y X,Y; ...'] [--in F=V] [--re N]  say something about a moment of a video, or a stretch, 0:02-0:04; or list what's been said",
    0,
    async ({ p, args, v, by, text, one }) => {
      if (!args.length) return { notes: notes(p, text, one()) };
      if (args.length < 2) throw new Refused("raea note 0:14 TEXT");
      const ink = v.ink?.split(";").map((l: string) =>
          l
            .trim()
            .split(/\s+/)
            .map((p) => p.split(",").map(Number)),
        ) as Ink,
        log = p.log(),
        re = v.re === undefined ? undefined : entry(log, "note", number(v.re));
      if (ink?.flat().some((p) => p.length !== 2 || !p.every((n) => n >= 0 && n <= 1)))
        throw new Refused(
          "--ink is lines on the picture, each from point to point in shares of it: 0.1,0.7 0.9,0.7",
        );
      if (v.re !== undefined && !re) throw new Refused(`there's no note ${v.re}`);
      const [from, until] = args[0].split("-").map(moment);
      if (until !== undefined && until <= from) throw new Refused("a stretch ends after it starts");
      return note(p, by, from, args.slice(1).join(" "), {
        on: v.on === "now" ? "now" : v.on ? made(v.on) : re?.on,
        ink,
        until,
        re: re?.id,
        for: v.in === undefined ? re?.for : factorsOf(v.in),
      });
    },
  ],
  answer: [
    "answer N TEXT [--like N]              say what was done about note N; --like, if an earlier note said the same",
    2,
    async ({ p, args, v, edit, text }) => {
      const id = number(args[0]),
        asked = entry(p.log(), "ask", id),
        said = args.slice(1).join(" "),
        like = v.like ? number(v.like) : undefined;
      if (!asked && !entry(p.log(), "note", id)) throw new Refused(`there's no note ${id}`);
      if (like && !examples(p, text).some((e) => e.id === like))
        throw new Refused(`${like} isn't an earlier note with an answer: raea brief shows them`);
      if (asked?.accounts) follow(p.space, links(said));
      return edit(() => [{ op: "answer", note: id, text: said, like }]);
    },
  ],
  made: [
    "made FILE [--in opening=price]         hand in what isn't a video: a picture, a report.md, or a playable as one .html",
    1,
    async ({ p, args, one }) => {
      const file = projectFile(p.dir, args[0]);
      if (!file) throw new Refused("that's outside the project");
      if (!PIECES.test(file))
        throw new Refused("a picture, .md or .html is handed in; a video is rendered: raea render");
      if (!existsSync(file)) throw new Refused(`there's no ${args[0]} here`);
      const wrong = file.endsWith(".md") ? amiss(readFileSync(file, "utf8"), learned(p.space)) : [];
      if (wrong.length) throw new Refused(`${args[0]} can't be shown yet:\n${wrong.join("\n")}`);
      const factors = one();
      return {
        id: await rendered(p, file, p.head(), factors, p.cut(factors), 0, {}),
        file: args[0],
      };
    },
  ],
  approve: [
    "approve rN...                          a person's yes to a video, or to several",
    1,
    async ({ p, args, by, edit }) => {
      onlyPerson(by, "approves: --person NAME");
      const ids = args.map(made),
        log = p.log(),
        not = ids.find((id) => !entry(log, "render", id));
      if (not) throw new Refused(`there's no video r${not}`);
      return edit(() => ids.map((on) => ({ op: "approve", on })));
    },
  ],
  read: [
    "read rN                                a person has read a report, so it's no longer new to them",
    1,
    async ({ p, args: [on], by }) => {
      onlyPerson(by, "reads it: --person NAME");
      const id = made(on);
      if (!entry(p.log(), "render", id)) throw new Refused(`there's no r${id}`);
      readBy(p.space, basename(p.dir), id, by.who);
      return { read: readers(p.space, basename(p.dir)) };
    },
  ],
  share: [
    "share [off]                            the link whoever it's for watches, comments and approves by, showing what's made so far",
    0,
    async ({ p, args, by, edit }) => {
      onlyPerson(by, "sends it to somebody: --person NAME");
      if (args[0] === "off") {
        await edit(() => [{ op: "share", token: "" }]);
        return {};
      }
      if (!p.log().some((e) => e.op === "render"))
        throw new Refused("there's nothing made to show yet");
      const is = shows(p);
      await edit(() => [is]);
      return { link: linkOf(is.token) };
    },
  ],
  stage: [
    "stage                                  where it is on its way, and what's been asked",
    0,
    ({ p }) => {
      const { steps, ...s } = stage(p),
        log = p.log(),
        is = shared(log),
        places = postings(p.space, now({ ...s, steps }));
      return {
        ...s,
        ...(places.length && {
          posting: { places, files: toPost(videosOf(p)), text: caption(p) },
        }),
        read: readers(p.space, basename(p.dir)),
        film: filmIn(p.dir)?.at,
        ...(is && {
          shared: {
            link: linkOf(is.token),
            when: log.find((e) => e.id === is.until)?.when,
            newer: those(log, "render").some((e) => e.id > is.until),
          },
        }),
      };
    },
  ],
  step: [
    "step [NAME] [WHY]                      a person hands it on to the next step, or to the one that's named; raea, only where its part says",
    0,
    ({ p, args, by, edit }) => {
      const to = onward(p, by.by === "person" ? "person" : "agent", by.who, args[0]),
        why = args.slice(1).join(" ").trim();
      if (by.by !== "person" && !why)
        throw new Refused(`say why, for whoever has it next: raea step ${args[0]} "..."`);
      return edit(() => [{ op: "step", to, why: why || undefined }]);
    },
  ],
  ask: [
    "ask TEXT [--why TEXT] [--pick TEXT]... [--accounts]  one short question for whoever sent the job, what's behind it, and answers to tap; --accounts when it's whose posts to look at",
    1,
    ({ args, v, edit }) => {
      const text = args.join(" ").trim(),
        picks: string[] | undefined = v.pick;
      // it's read in a list, between other things
      if (text.length > 140 || (text.match(/\?/g)?.length ?? 0) > 1)
        throw new Refused(
          `one question to a raea ask, in 140 letters (that's ${text.length}): what's behind it goes in --why, and the next one in a raea ask of its own`,
        );
      if (v.accounts && picks && !picks.every((x) => links(x).length))
        throw new Refused("with --accounts, each --pick is a link: https://oak.example");
      return edit(() => [{ op: "ask", text, picks, accounts: v.accounts ? true : undefined }]);
    },
  ],
  brief: [
    "brief                                  the job, the notes to answer, and what people said of work like it",
    0,
    ({ p, text, one }) => {
      const the = job(p),
        root = dirname(p.space),
        who = the.who ? identity(root, the.who) : undefined,
        way = stage(p),
        at = now(way),
        all = flow(root),
        next = at && way.steps[way.steps.indexOf(at) + 1],
        moves = those(p.log(), "step"),
        why = moves.at(-1)?.why,
        from = moves.at(-2)?.to ?? way.path[0],
        elsewhere = all.steps.filter((s) => s !== at).flatMap((s) => s.skills);
      return {
        ...the,
        way: {
          product: way.product,
          path: way.path,
          at: way.at,
          asks: way.asks,
          about: all.products.find((x) => x.name === way.product)?.text ?? "",
          ...(at && {
            now: {
              title: at.title,
              text: at.text,
              ways: others(way),
              ...(why && { why, from: way.steps.find((x) => x.name === from)?.title ?? "" }),
            },
          }),
          next: next ? next.title : "it's done",
        },
        skills: [
          ...[
            who && { title: who.title, text: who.about },
            who && { title: `What was found about ${who.title}`, text: found(root, who.name) },
          ].flatMap((s) => (s?.text ? s : [])),
          // one that a step names is for that step alone
          ...pages(root, "skills").filter(
            (s) => at?.skills.includes(s.name) || !elsewhere.includes(s.name),
          ),
        ],
        notes: notes(p, text, one()).filter((n) => !n.answers.length),
        examples: examples(p, text),
        known: known(ownResults(p)),
      };
    },
  ],
  trial: [
    "trial                                  how this project's test stands: what its videos differ in, how each side did, and whether that's sure",
    0,
    ({ p }) => {
      const all = ownResults(p),
        name = basename(p.dir),
        mine = <T extends { video?: string }>(l: T[]) =>
          l.filter((r) => r.video?.startsWith(`${name}/`)),
        made = videosOf(p).map((v) => v.factors),
        by = [...new Set(made.flatMap(Object.keys))].filter(
          (k) =>
            !["size", "identity", "version"].includes(k) && new Set(made.map((f) => f[k])).size > 1,
        ),
        test = trial(
          by,
          mine(all.results),
          mine(all.posts ?? []),
          goalOf(all.goal, all.ads?.accounts[0]?.currency),
          Object.fromEntries(
            p
              .log()
              .flatMap((e) =>
                e.op === "render" ? [[`${name}/${e.file}`, Date.parse(e.when!)]] : [],
              ),
          ),
        );
      return { test, ...(test && { report: verdict(test, job(p).title) }) };
    },
  ],
  learn: [
    "learn [add | leave | back WHAT...]     what this space has learned: what others run, how its own did, and what's sure; or a person's say on what research found: a post, opening=price, a factor, or all; learn like idea PROJECT TITLE, like pattern PROJECT TITLE or like reference POST... stars it, pass says it isn't for them, and unlike takes either back",
    0,
    ({ p, args: [does, ...what], by }) => {
      if (does) {
        onlyPerson(by, "says what's added: what's found waits for them");
        if (does === "like" || does === "unlike" || does === "pass")
          star(p.space, what, does, by.who);
        else if (does === "add" || does === "leave" || does === "back")
          decide(p.space, does, what, by.who);
        else throw new Refused(`learn doesn't know what ${does} is`);
      }
      const all = ownResults(p);
      return { ...all, known: known(all) };
    },
  ],
  alike: [
    "alike POST | WORDS... [--on made|footage]  the posts here most like one of them, by its id, or like what's said; or the videos made here, or moments of footage, as s5@120 seconds",
    0,
    async ({ p, args, v }) => {
      if (!args.length) throw new Refused("alike needs a post's id, or a few words");
      const root = dirname(p.space),
        own = Object.hasOwn(OURS, v.on ?? "") && OURS[v.on as keyof typeof OURS];
      if (process.env.RAEA_APPS && !v.asked)
        return (await import("../relay.ts")).likened(args, v.on) as Promise<{ posts: string[] }>;
      if (v.on && !own) throw new Refused(`--on is ${Object.keys(OURS).join(" or ")}`);
      return {
        posts: await like(
          args.join(" "),
          own ? [join(p.space, own)] : finds(p.space),
          purse(root, basename(p.space)),
        ),
      };
    },
  ],
  ads: [
    "ads [read | is AD [PROJECT/FILE]]      the ad and social accounts that can be picked for this space; read its own again; or say which video an ad or a post is",
    0,
    async ({ p, args: [does, ad, video] }) => {
      if (does === "read") await readAds(p.space);
      else if (does === "is") sayAd(p.space, ad, video);
      else if (does) throw new Refused(`ads doesn't know what ${does} is`);
      return { choices: does ? [] : await choices() };
    },
  ],
  check: [
    "check [SCENE.tsx] [--in F=V]           what's wrong, before drawing anything",
    0,
    ({ p, v }) => p.check(factorsOf(v.in)),
  ],
};
export const COMMANDS: Record<string, string> = Object.fromEntries(
  Object.entries(LIST).map(([k, [usage]]) => [k, usage]),
);
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' ]/gu, "")
    .trim();
const within = (v: any, cut: Cut) =>
  !v.in ? {} : isPick(v.in) ? { pick: pick(v.in, cut).id } : { for: factorsOf(v.in) };
function notes(p: Project, text: (e: Edit) => string, factors: Factors): Noted[] {
  const log = p.log(),
    on = standing(log);
  return those(log, "note", on).map((n) => {
    const r = n.on ? entry(log, "render", n.on) : undefined,
      [picture, after] = ["before", "after"]
        .map((w) => join("notes", `${n.id}-${w}.jpg`))
        .map((f) => (existsSync(join(p.dir, f)) ? f : undefined));
    return {
      ...n,
      now: where(p.cut(r ? r.for : factors), n),
      render: r && { id: r.id, for: r.for, file: r.file },
      picture,
      after,
      answers: answers(log, n.id, on).map((e) => ({ ...e, did: text(e) })),
    };
  });
}

/** Runs a command on the project a folder is in, or starts a space there. */
export async function command<K extends keyof Answers>(
  name: K,
  args: string[],
  v: any,
  from = process.cwd(),
): Promise<Answers[K]> {
  const here = find(from);
  if (!here && !["add", "brief", "made"].includes(name))
    throw new Refused("there's no space here yet: raea add FILE starts one");
  const [usage, needs, run] = LIST[name];
  if (args.length < needs) throw new Refused(`raea ${usage.replace(/ {2,}.*/, "")}`);
  const p = open(here ?? start(from), from),
    text = talk(p),
    whose = v.person ?? process.env.RAEA_PERSON;
  try {
    const by: By = {
      by: whose ? "person" : "agent",
      who: whose ?? process.env.RAEA_AGENT ?? "agent",
      why: v.why,
      ...(v.note !== undefined && { note: number(v.note) }),
    };
    const edit = async (make: (cut: Cut, log: Edit[]) => Op[]): Promise<Done> => {
      const was = lengths(p),
        { ids, failed } = await p.edit(by, make),
        all = p.log().map((e) => ({ ...e, did: text(e) }));
      return {
        edits: all.filter((e) => ids.includes(e.id)),
        automated: all.filter((e) => e.id > ids.at(-1)! && e.by === "automation"),
        was,
        now: lengths(p),
        failed: failed.map(({ name, error }) => ({ name, error })),
      };
    };
    return await run({ p, args, v, by, text, edit, one: () => p.videos(factorsOf(v.in))[0] });
  } finally {
    p.close();
  }
}

export type Loaded = ReturnType<typeof loaded>;
/** What a scene is given of the project. */
export function loaded(p: Project, factors: Factors = {}) {
  const cut = p.cut(factors),
    rows = p.rows(),
    sources = p.spoken(),
    text = talk(p),
    log = p.log();
  p.still = true;
  const files = new Map(
    rows.map(({ id, width, height }) => [
      id,
      { path: p.file(id), width, height, ...p.seen(id), level: sources.get(id)!.level },
    ]),
  );
  const pointed = (
    of: string,
  ): { pick?: number; spans: Span[]; ids?: number[]; on?: boolean; text: string } => {
    const k = of.match(/^p(\d+)$/),
      on = of.match(/^(\d+)-$/);
    if (k) {
      if (!cut.picks.some((q) => q.id === +k[1])) throw new Refused(`there's no pick ${of}`);
      return { pick: +k[1], spans: [], text: "" };
    }
    const spans = p.ranges(on ? on[1] : of),
      ws = spans.flatMap((r) =>
        r.words ? sources.get(r.source)!.words.slice(r.words[0], r.words[1] + 1) : [],
      );
    return {
      spans,
      ids: ws.length ? ws.map((w) => w.id) : undefined,
      on: !!on,
      text: ws.map((w) => w.text).join(" "),
    };
  };
  const gone = (of: string) => {
    const n = pointed(of),
      e = n.pick
        ? those(log, "drop").findLast((x) => x.pick === n.pick)
        : those(log, "remove").findLast((x) =>
            n.spans.some((r) => x.source === r.source && x.from < r.to && x.to > r.from),
          );
    return `<During of="${of}">${n.text ? ` ("${n.text}")` : ""} has nothing to follow: ${e ? `edit ${e.id} by ${e.who} was "${text(e)}"${e.why ? ` (${e.why})` : ""}` : "it isn't in the cut"}. Tie it to something else, or make it optional`;
  };
  const { factors: whole, given, who, brief } = job(p),
    all: Factors = { ...whole, ...factors },
    name = all.identity ?? who;
  return {
    cut,
    files,
    factors: all,
    given: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, given[k]?.[v]])),
    identity: name ? identity(dirname(p.space), name) : undefined,
    /** those who are in it, by the factor that says who */
    cast: Object.fromEntries(
      Object.entries(all).flatMap(([k, v]) => {
        const is = k !== "identity" && /^[\w-]+$/.test(v) && identity(dirname(p.space), v);
        return is ? [[k, is]] : [];
      }),
    ),
    has: [...hasToBe(brief), ...hasToBe(now(stage(p))?.text ?? "")],
    named: pointed,
    gone,
  };
}
