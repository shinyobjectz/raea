// What was made and what was said about it: renders, notes on their moments, and what a note teaches the next job. It's
// all in the log; beside it, in notes/, is what each note was about to look at, before and after.
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, projectKey, resolve as full } from "../path.ts";
import type { Posted } from "../ads.ts";
import { ffmpegNow, probe } from "../ffmpeg.ts";
import {
  type Cut,
  type Edit,
  type Entry,
  type Factors,
  type Files,
  fits,
  type Ink,
  RATE,
  playing,
  sourceAt,
  standing,
  those,
} from "./cut.ts";
import { answers, type By, job, lineage, named, type Project, Refused } from "./project.ts";
import { seconds } from "./say.ts";

/** What's written under a project's videos where they're posted: an earlier step's words, or its name. */
export const caption = (p: Project) => {
  const own = join(p.dir, "caption.txt");
  return (existsSync(own) && readFileSync(own, "utf8").trim()) || job(p).title;
};
/** The videos that would be posted: what somebody said yes to, and only the ones as tall as a phone where there are some. */
export function toPost(videos: { yes?: number; factors: Factors; versions: Video["versions"] }[]) {
  const yes = videos.filter((v) => v.yes && v.versions.at(-1)?.there),
    tall = yes.filter((v) => v.factors.size === "1080x1920");
  return (tall.length ? tall : yes).map((v) => v.versions.at(-1)!.file);
}

/** Whether a file is still the one that was stamped. A copy keeps its size and its time, but often only to the second. */
const kept = (file: string, was: string) => {
  if (!existsSync(file)) return false;
  const [size, when] = was.split(" ").map(Number),
    is = statSync(file);
  return is.size === size && Math.floor(is.mtimeMs / 1000) === Math.floor(when / 1000);
};
const stamp = (file: string) => {
  const s = statSync(file);
  return `${s.size} ${s.mtimeMs}`;
};
export const entry = <K extends Edit["op"]>(log: Edit[], op: K, id: number) =>
  log.find((e): e is Entry<K> => e.id === id && e.op === op && standing(log).has(id));

/** Lines as they were drawn, yellow with a dark edge so they show on anything. */
function drawn(ink: Ink, w: number, h: number) {
  const out = new Uint8Array(w * h * 4);
  for (const [r, colour] of [
    [5, [0, 0, 0, 150]],
    [3, [255, 214, 10, 255]],
  ] as const)
    for (const line of ink)
      line.forEach(([x, y], i) => {
        const [px, py] = line[i - 1] ?? [x, y],
          steps = Math.ceil(Math.hypot((x - px) * w, (y - py) * h)) || 1;
        for (let s = 0; s <= steps; s++) {
          const cx = Math.round((px + ((x - px) * s) / steps) * w),
            cy = Math.round((py + ((y - py) * s) / steps) * h);
          for (let dy = -r; dy <= r; dy++)
            for (let dx = -r; dx <= r; dx++) {
              const at = [cx + dx, cy + dy];
              if (dx * dx + dy * dy <= r * r && at[0] >= 0 && at[1] >= 0 && at[0] < w && at[1] < h)
                out.set(colour, (at[1] * w + at[0]) * 4);
            }
        }
      });
  return out;
}
/** A picture of a moment of a video, with what was drawn on it, and three seconds around it to watch. */
async function keep(
  p: Project,
  r: Entry<"render">,
  note: Entry<"note">,
  at: number,
  when: "before" | "after",
) {
  const file = full(p.dir, r.file);
  if (!r.length || !kept(file, r.stamp)) return false;
  const out = join(p.dir, "notes", `${note.id}-${when}`),
    s = Math.min(at, r.length - RATE / 20) / RATE;
  mkdirSync(dirname(out), { recursive: true });
  const { width, height } = (await probe(file)).video!,
    high = Math.round((540 * height) / width / 2) * 2,
    ink = when === "before" ? note.ink : undefined;
  ffmpegNow(
    [
      ...["-ss", `${Math.max(0, s)}`, "-i", file],
      ...(ink ? ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `540x${high}`, "-i", "pipe:0"] : []),
      ...["-frames:v", "1", "-filter_complex"],
      `[0:v]scale=540:${high}${ink ? "[a];[a][1:v]overlay" : ""}`,
      `${out}.jpg`,
    ],
    ink && drawn(ink, 540, high),
  );
  ffmpegNow([
    ...["-ss", `${Math.max(0, s - 1.5)}`, "-t", "3", "-i", file],
    ...["-vf", "scale=360:-2", "-pix_fmt", "yuv420p", `${out}.mp4`],
  ]);
  return true;
}

/** What can be handed in that isn't a video: a picture, a report, and something to play, which is a page. */
export const PIECES = /\.(png|jpe?g|webp|md|html)$/i;

/** Puts a finished video in the log, with all it was made from, and takes the "after" of every note answered since. */
export async function rendered(
  p: Project,
  file: string,
  head: number,
  factors: Factors,
  cut: Cut,
  length: number,
  files: Files,
) {
  const at = full(file),
    is = { file: projectKey(p.dir, at), stamp: stamp(at), head, for: factors, length, files },
    { pictures, parts } = cut;
  const {
    ids: [id],
  } = await p.edit({ by: "agent", who: process.env.RAEA_AGENT ?? "agent" }, () => [
    { op: "render", ...is, pictures, parts },
  ]);
  const log = p.log(),
    on = standing(log),
    me = entry(log, "render", id)!,
    last =
      log.findLast((e) => e.op === "render" && e.id < id && named(e.for) === named(factors))?.id ??
      0;
  for (const n of those(log, "note", on)) {
    const from = n.on && entry(log, "render", n.on),
      done = answers(log, n.id, on).at(-1);
    if (
      !done ||
      (from && !fits(from.for, factors)) ||
      (done.id < last && existsSync(join(p.dir, "notes", `${n.id}-after.jpg`)))
    )
      continue;
    const now = where(cut, n, length);
    if (now !== undefined) await keep(p, me, n, now, "after");
  }
  return id;
}

/** Where a note's moment is now: the same moment of the same pick, or nowhere. What was only the scene's stays put. */
export function where(cut: Cut, n: Entry<"note">, length = cut.length) {
  if (n.pick === undefined) return n.shown < length ? n.shown : undefined;
  const p = [...cut.pictures, ...cut.parts].find(
    (q) =>
      q.source === n.source &&
      n.at! >= q.from &&
      n.at! < q.to &&
      lineage(cut, q.pick).includes(n.pick!),
  );
  return p && p.start + n.at! - p.from;
}

/** What someone said of a moment, tied to what was playing in the video they watched: one that was made, or the cut as it
 *  is now. */
export async function note(
  p: Project,
  by: By,
  shown: number,
  text: string,
  o: { on?: number | "now"; ink?: Ink; until?: number; re?: number; for?: Factors } = {},
) {
  const all = those(p.log(), "render"),
    latest = [...new Map(all.map((r) => [named(r.for), r])).values()];
  const list = () =>
    latest
      .slice(-6)
      .map((r) => `r${r.id} ${r.file}`)
      .join(", ");
  let r = o.on === undefined ? undefined : all.find((e) => e.id === o.on);
  if (typeof o.on === "number" && !r)
    throw new Refused(`there's no video r${o.on}: ${list() || "none was made"}`);
  if (!o.on && latest.length) {
    if (latest.length > 1 || playing(p.cut(latest[0].for)) !== playing(latest[0]))
      throw new Refused(`which video did they watch? --on ${list()}`);
    r = latest[0];
  }
  const factors = r?.for ?? p.videos().find((v) => fits(o.for, { ...job(p).factors, ...v })) ?? {},
    cut = r ?? p.cut(factors),
    seen = sourceAt(cut as Cut, shown, cut.pictures);
  if (r?.length && shown >= r.length) throw new Refused(`r${r.id} is ${seconds(r.length)} s long`);
  const {
    ids: [id],
  } = await p.edit(by, () => [
    {
      op: "note",
      text,
      shown,
      for: o.for ?? { ...job(p).factors, ...factors },
      on: r?.id,
      ink: o.ink,
      until: o.until,
      re: o.re,
      ...(seen && { pick: seen.part.pick, source: seen.part.source, at: seen.at }),
    },
  ]);
  return {
    id,
    on: r?.id,
    kept: !!r && (await keep(p, r, entry(p.log(), "note", id)!, shown, "before")),
  };
}

/** Where a video stands: not made yet, made and to be looked at, sent back, being changed since it was made, or approved. */
export type Standing = "unmade" | "review" | "changes" | "changing" | "approved";
export type Video = {
  /** its factors, which are what it goes by */
  id: string;
  factors: Factors;
  /** the yes it has, if the newest has one */
  yes?: number;
  /** every time it was made, the newest last */
  versions: {
    id: number;
    file: string;
    length: number /** its file is still that one */;
    there: boolean;
  }[];
  standing: Standing;
  /** where it was posted, and how it's doing there */
  posted?: Pick<Posted, "on" | "url" | "says" | "went" | "at">[];
};
/** Every video of a project. Where one stands is never written down: it follows from the log. */
export function videosOf(p: Project): Video[] {
  const log = p.log(),
    on = standing(log),
    own = job(p).factors,
    now = p.videos({}, log),
    all = new Map<string, Video>();
  for (const { id, file, length, stamp, for: factors } of those(log, "render", on))
    if (now.some((f) => fits(f, factors))) {
      const name = named(factors),
        v = all.get(name) ?? { id: name, factors, versions: [], standing: "review" };
      v.versions.push({ id, file, length, there: kept(full(p.dir, file), stamp) });
      all.set(name, v);
    }
  for (const v of all.values()) {
    const made = entry(log, "render", v.versions.at(-1)!.id)!,
      yes = those(log, "approve", on).findLast((e) => e.on === made.id)?.id,
      about = those(log, "note", on).filter(
        (n) => n.by === "person" && n.id > (yes ?? 0) && fits(n.for, { ...own, ...v.factors }),
      );
    v.standing = about.some((n) => !answers(log, n.id, on).length)
      ? "changes"
      : about.some((n) => n.id > made.id) || playing(p.cut(v.factors, log)) !== playing(made)
        ? "changing"
        : yes
          ? "approved"
          : "review";
    v.yes = yes;
  }
  const place = (v: Video) => now.findIndex((f) => fits(f, v.factors));
  return [
    ...all.values(),
    ...now
      .filter((f) => ![...all.values()].some((v) => fits(f, v.factors)))
      .map((f): Video => ({ id: named(f), factors: f, versions: [], standing: "unmade" })),
  ].sort((a, b) => place(a) - place(b) || (a.id < b.id ? -1 : 1));
}

/** Whoever something is made for goes by the name they gave, after this. */
export const CLIENT = "client:";
/** The link somebody outside watches a project by, if there is one, and the last thing it shows. */
export function shared(log: Edit[]) {
  const s = those(log, "share").at(-1);
  return s?.token ? { token: s.token, until: s.id } : undefined;
}
/** The videos as whoever they're for sees them: only what had been made when they were last sent, and only what they
 *  decided themselves. */
export function theirs(p: Project): Video[] {
  const log = p.log(),
    on = standing(log),
    { until } = shared(log) ?? { until: 0 },
    own = job(p).factors;
  return videosOf(p).flatMap((v) => {
    const versions = v.versions.filter((r) => r.id < until && r.there),
      last = versions.at(-1);
    if (!last) return [];
    const mine = log.filter((e) => e.who.startsWith(CLIENT)),
      yes = those(mine, "approve", on).findLast((e) => e.on === last.id)?.id,
      open = those(mine, "note", on).some(
        (e) =>
          e.id > Math.max(yes ?? 0, last.id) &&
          fits(e.for, { ...own, ...v.factors }) &&
          !answers(log, e.id, on).length,
      );
    return { ...v, versions, yes, standing: open ? "changes" : yes ? "approved" : "review" };
  });
}

export type Example = {
  /** the note's number, and the project it was said in */
  id: number;
  project: string;
  text: string;
  who: string;
  did: string[];
  for: Factors;
  like?: number;
  approved: boolean;
  pictures: string[];
  /** how many times it's been said */
  times: number;
};
/** What people said and what was done about it. One that says what another did is the same one again: it's about only
 *  what the two have in common, so a note said of two openings isn't about the opening. */
export function examples(p: Project, says: (e: Edit) => string): Example[] {
  const all: Example[] = [];
  // this project's own come last, as the newest word on them
  for (const q of p.projects().sort((a, b) => +(a.id === p.id) - +(b.id === p.id))) {
    const log = p.log(q.id),
      on = standing(log);
    for (const { id, text, who, by, for: about } of those(log, "note", on)) {
      const done = answers(log, id, on);
      if (by !== "person" || !done.length) continue;
      all.push({
        id,
        project: q.name,
        text,
        who,
        did: done.map((e) => (e.op === "answer" ? e.text : says(e))),
        for: about,
        like: those(done, "answer", on).findLast((e) => e.like)?.like,
        approved: those(log, "approve", on).some((a) => a.on > done.at(-1)!.id),
        pictures: ["before", "after"]
          .map((w) => join(q.dir, "notes", `${id}-${w}.jpg`))
          .filter((f) => existsSync(f)),
        times: 1,
      });
    }
  }
  const by = new Map(all.map((e) => [e.id, e])),
    first = (e: Example, n = 0): Example =>
      e.like && by.has(e.like) && n < 50 ? first(by.get(e.like)!, n + 1) : e,
    groups = new Map<Example, Example[]>();
  for (const e of all) groups.set(first(e), [...(groups.get(first(e)) ?? []), e]);
  const { factors } = job(p),
    mine = new Map<string, Set<string>>();
  for (const f of [factors, ...p.videos()])
    for (const [k, v] of Object.entries(f)) mine.set(k, (mine.get(k) ?? new Set()).add(v));
  const out = [...groups.values()].map((g) => ({
    ...(g.findLast((e) => e.approved) ?? g.at(-1)!),
    times: g.length,
    for: Object.fromEntries(
      Object.entries(g[0].for).filter(([k, v]) => g.every((e) => e.for[k] === v)),
    ),
  }));
  const near = (e: Example) =>
    Object.entries(e.for).reduce(
      (n, [k, v]) => n + (!mine.has(k) ? 0 : mine.get(k)!.has(v) ? 1 : -2),
      0,
    ) +
    Math.log2(e.times) +
    (e.approved ? 0.5 : 0);
  return out.sort((a, b) => near(b) - near(a));
}
