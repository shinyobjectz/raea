// The cut, worked out: sources and the log of edits in, a timeline out. Nothing here is stored or read from anywhere, so
// the same log always gives the same cut. Every time is a whole number of samples, 48,000 a second, in its source's own time.
export const RATE = 48000;
export type Who = "person" | "agent" | "automation";
export type Word = { id: number; source: number; from: number; to: number; text: string };
export type Source = {
  id: number;
  length: number /** loudness every 5 ms, in dB */;
  level: Int8Array;
  words: Word[];
};
export type Range = { source: number; from: number; to: number };
/** What a video is, by names people gave: { opening: "price", body: "short" }. */
export type Factors = Record<string, string>;
/** Values someone listed for a factor, whether or not any footage is for them. */
export type Lists = Record<string, string[]>;
/** What's in the log. A pick is a stretch of a source put in the cut, named by the edit that put it there. One with
 *  factors is only for the videos that have them, so every video of a project is worked out from one list. */
export type Op =
  | ({
      op: "keep";
      after?: number;
      for?: Factors /** a picture shown over this, which takes no time of its own */;
      over?: Range;
    } & Range)
  | { op: "split"; pick: number; at: number }
  | { op: "move"; pick: number; after: number }
  | { op: "drop"; pick: number }
  | ({ op: "replace"; pick: number } & Range)
  | {
      op: "picture";
      pick: number /** how long after its sound a pick's picture starts; before it, under 0 */;
      late: number;
    }
  | ({ op: "remove" | "restore"; pick?: number; for?: Factors } & Range)
  | { op: "say"; word: number; text?: string; from?: number; to?: number }
  | { op: "use"; name: string; options: Record<string, unknown>; for?: Factors }
  | { op: "undo"; edit: number }
  /** where a project goes on its way through a workflow; "" is the end */
  | { op: "step"; to: string; why?: string }
  /** something only a person can say, which the work waits for */
  | {
      op: "ask";
      text: string;
      /** answers to tap, the best first */
      picks?: string[];
      /** it's about whose posts to look at, which the space watches from then on */
      accounts?: boolean;
    }
  | { op: "back"; to: number /** the scene as it was before */; files: Files }
  | {
      op: "render";
      file: string;
      stamp: string;
      head: number;
      for: Factors;
      length: number;
      pictures: Part[];
      parts: Part[];
      files: Files;
    }
  | {
      op: "note";
      text: string;
      on?: number;
      shown: number;
      /** the end of the stretch it's about, if it's more than a moment */
      until?: number;
      for: Factors;
      /** what was drawn on the picture */
      ink?: Ink;
      /** the note it's a reply to */
      re?: number;
      pick?: number;
      source?: number;
      at?: number;
    }
  | {
      op: "answer";
      note: number;
      text: string;
      /** a note that said the same before */
      like?: number;
    }
  | { op: "approve"; on: number }
  /** a link that whoever it's for watches it by, with what was made up to now; none ends it */
  | {
      op: "share";
      token: string;
      /** where it was sent, as the step says it */
      to?: string;
      /** what each file is called where it was posted, for how it does there to be read */
      posts?: Record<string, string>;
    };
export type Files = Record<string, string>;
/** Lines drawn on a picture, each from point to point, in shares of its width and height. */
export type Ink = [x: number, y: number][][];
export type Entry<K extends Op["op"]> = Edit & { op: K };
export type Edit = Op & {
  id: number;
  /** when it was done, once it's in the log */
  when?: string;
  by: Who;
  who: string;
  why?: string;
  note?: number /** the first edit of the command that made it, if it made several */;
  with?: number;
};
export const named = (f: Factors) =>
  Object.entries(f)
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
/** An automation by the videos it's on for: the same one can be on for some with one setting and others with another. */
export const usedAs = (e: { name: string; for?: Factors }) =>
  e.for ? `${e.name} in ${named(e.for)}` : e.name;
/** What happened, which going back to an earlier cut doesn't change. */
const HAPPENED = ["step", "ask", "note", "render", "approve", "share"];
export const fits = (want: Factors | undefined, have: Factors) =>
  Object.entries(want ?? {}).every(([k, v]) => have[k] === v);
export type Pick = Range & {
  id: number;
  gone: boolean;
  parent?: number;
  born: number;
  for?: Factors;
  over?: Range;
  late?: number;
};
/** A stretch that plays without a break: `start` is where it is in the finished video. */
export type Part = Range & { pick: number; start: number };
export type Said = Word & { pick: number; heard: number };
/** Whether enough of a word is left for it to count as said. */
export const plays = (w: Said) => w.heard >= 0.5;
/** What's heard and what's seen, to tell whether two cuts play the same. */
export const playing = (c: Omit<Cut, "picks" | "length" | "words" | "uses">) =>
  JSON.stringify([c.parts, c.pictures]);
export type Cut = {
  picks: Pick[] /** what's heard, which is what sets the length */;
  parts: Part[] /** what's seen */;
  pictures: Part[];
  length: number;
  words: Said[];
  uses: {
    name: string;
    options: Record<string, unknown>;
    for?: Factors;
    who: string;
    edit: number;
  }[];
};

/** Which edits count: an undone one doesn't, nor does anything between a `back` and the point it went back to, but for
 *  what has happened: a video that was made was still made, and what someone said of it still said. */
export function standing(log: Edit[]): Set<number> {
  const off = new Set<number>(),
    on = new Set<number>();
  let floor = Infinity;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (off.has(e.id)) continue;
    if (e.id > floor) {
      if (HAPPENED.includes(e.op)) on.add(e.id);
      continue;
    }
    floor = Infinity;
    on.add(e.id);
    if (e.op === "undo") off.add(e.edit);
    else if (e.op === "back") floor = e.to;
  }
  return on;
}

/** The edits of one kind that count. */
export const those = <K extends Op["op"]>(log: Edit[], op: K, on = standing(log)) =>
  log.filter((e): e is Entry<K> => e.op === op && on.has(e.id));

const order = (picks: Pick[], id: number) => picks.findIndex((p) => p.id === id);
/** Whether an edit that named a pick means this one too: the pick itself, or one split off it since. */
function covers(picks: Pick[], pick: Pick, named: number, edit: number) {
  for (let p: Pick | undefined = pick; p; p = picks[order(picks, p.parent ?? -1)]) {
    if (p.id === named) return true;
    if (p.born < edit) return false;
  }
  return false;
}
/** A list of stretches in order, with one more taken in or taken out. */
export function join(list: [number, number][], [a, b]: [number, number]): [number, number][] {
  const out: [number, number][] = [];
  for (const [x, y] of list)
    if (y < a || x > b) out.push([x, y]);
    else {
      a = Math.min(a, x);
      b = Math.max(b, y);
    }
  out.push([a, b]);
  return out.sort((p, q) => p[0] - q[0]);
}
export const take = (list: [number, number][], [a, b]: [number, number]) =>
  list.flatMap(([x, y]): [number, number][] =>
    y <= a || x >= b
      ? [[x, y]]
      : (
          [
            [x, a],
            [b, y],
          ] as [number, number][]
        ).filter(([p, q]) => q > p),
  );

const firstAfter = (words: Word[], at: number) => {
  let lo = 0,
    hi = words.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    words[m].to <= at ? (lo = m + 1) : (hi = m);
  }
  return lo;
};
/** What's left between two removals that nobody would hear as anything: under a thirtieth of a second, with no word in it. */
const CRUMB = RATE / 30;

/** The sources with what's been corrected in their words: what one says, and where it's said. */
export function spoken(
  sources: Map<number, Source>,
  log: Edit[],
  on = standing(log),
): Map<number, Source> {
  const says = new Map<number, { text?: string; from?: number; to?: number }>();
  for (const e of log)
    if (e.op === "say" && on.has(e.id))
      says.set(e.word, {
        ...says.get(e.word),
        ...(e.text !== undefined && { text: e.text }),
        ...(e.to !== undefined && { from: e.from, to: e.to }),
      });
  if (!says.size) return sources;
  return new Map(
    [...sources].map(([id, s]) => {
      if (!s.words.some((w) => says.has(w.id))) return [id, s];
      const words = s.words
        .map((w) => {
          const { text = w.text, from = w.from, to = w.to } = says.get(w.id) ?? {};
          return { ...w, text, from, to };
        })
        .sort((a, b) => a.from - b.from);
      // one put right pushes its neighbours aside
      for (let i = 1; i < words.length; i++) {
        const a = words[i - 1],
          b = words[i];
        if (b.from >= a.to) continue;
        if (says.get(b.id)?.to !== undefined) a.to = Math.max(a.from + 1, b.from);
        b.from = Math.max(b.from, a.to);
        b.to = Math.max(b.to, b.from + 1);
      }
      return [id, { ...s, words: words.filter((w) => w.to <= s.length) }];
    }),
  );
}

/** The cut of the video with these factors; with none given, every pick there is, one after another. */
export function resolve(
  read: Map<number, Source>,
  log: Edit[],
  factors?: Factors,
  automations = Infinity,
): Cut {
  const on = standing(log),
    sources = spoken(read, log, on),
    picks: Pick[] = [],
    uses: Cut["uses"] = [];
  const place = (p: Pick, after?: number) => {
    const i = after === undefined ? picks.length : after === 0 ? 0 : order(picks, after) + 1;
    picks.splice(after && !i ? picks.length : i, 0, p);
  };
  for (const e of log) {
    const live = on.has(e.id),
      p = "pick" in e ? picks[order(picks, e.pick ?? -1)] : undefined;
    // one that was undone still holds its place, for whatever was put after it
    if (e.op === "keep")
      place(
        {
          id: e.id,
          source: e.source,
          from: e.from,
          to: e.to,
          gone: !live || (!!factors && !fits(e.for, factors)),
          born: e.id,
          for: e.for,
          over: e.over,
        },
        e.after,
      );
    else if (e.op === "split" && p) {
      const can = live && e.at > p.from && e.at < p.to,
        { id: parent, source, to } = p;
      place(
        {
          id: e.id,
          source,
          from: can ? e.at : to,
          to,
          gone: !can || p.gone,
          parent,
          born: e.id,
          for: p.for,
        },
        parent,
      );
      if (can) p.to = e.at;
    } else if (!live) continue;
    else if (e.op === "use") {
      const who = usedAs(e),
        i = uses.findIndex((u) => u.who === who),
        u = { name: e.name, options: e.options, for: e.for, who, edit: e.id };
      if (i < 0) uses.push(u);
      else uses[i] = u;
    } else if (!p) continue;
    else if (e.op === "drop") p.gone = true;
    else if (e.op === "replace") Object.assign(p, { source: e.source, from: e.from, to: e.to });
    else if (e.op === "picture") p.late = e.late;
    else if (e.op === "move" && e.after !== e.pick) {
      picks.splice(picks.indexOf(p), 1);
      place(p, e.after);
    }
  }
  // automations first, in the order they were turned on, so whatever a person or an agent says goes over them
  const rank = new Map(uses.slice(0, automations).map((u, i) => [u.who, i]));
  const trims = log.filter(
    (e): e is Entry<"remove" | "restore"> =>
      (e.op === "remove" || e.op === "restore") &&
      on.has(e.id) &&
      (e.by !== "automation" || rank.has(e.who)),
  );
  const turn = (e: Edit) => (e.by === "automation" ? rank.get(e.who)! : uses.length);
  trims.sort((a, b) => turn(a) - turn(b) || a.id - b.id);
  const parts: Part[] = [],
    words: Said[] = [];
  let at = 0;
  for (const p of picks) {
    if (p.gone || p.over) continue;
    const { words: all } = sources.get(p.source)!;
    let out: [number, number][] = [];
    for (const e of trims)
      if (
        e.source === p.source &&
        e.to > p.from &&
        e.from < p.to &&
        (e.pick === undefined || covers(picks, p, e.pick, e.id)) &&
        fits(e.for, { ...factors, ...p.for })
      )
        out = e.op === "remove" ? join(out, [e.from, e.to]) : take(out, [e.from, e.to]);
    let kept: [number, number][] = [[p.from, p.to]];
    for (const o of out) kept = take(kept, o);
    if (out.length)
      kept = kept.filter(([a, b]) => {
        if (b - a >= CRUMB) return true;
        const w = all[firstAfter(all, a)];
        return !!w && Math.min(w.to, b) - Math.max(w.from, a) >= (w.to - w.from) / 2;
      });
    const said = new Map<number, Said>();
    for (const [from, to] of kept) {
      parts.push({ pick: p.id, source: p.source, from, to, start: at });
      for (let i = firstAfter(all, from); i < all.length && all[i].from < to; i++) {
        const w = all[i],
          a = Math.max(w.from, from),
          b = Math.min(w.to, to),
          was = said.get(w.id);
        if (was) {
          was.heard += (b - a) / (w.to - w.from);
          was.to = at + b - from;
        } else
          said.set(w.id, {
            ...w,
            pick: p.id,
            from: at + a - from,
            to: at + b - from,
            heard: (b - a) / (w.to - w.from),
          });
      }
      at += to - from;
    }
    words.push(...said.values());
  }
  return { picks, parts, pictures: seen(picks, parts, sources), length: at, words, uses };
}

/** Where a stretch ends in the finished video. */
export const end = (p: Omit<Part, "pick" | "source">) => p.start + p.to - p.from;
/** The picture for what's heard: the same stretches, but where one starts sooner or later than its sound, or something
 *  else is shown over them. */
function seen(picks: Pick[], heard: Part[], sources: Map<number, Source>): Part[] {
  let out = heard.map((p) => ({ ...p }));
  const of = new Map(picks.map((p) => [p.id, p]));
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1],
      b = out[i],
      want = a.pick === b.pick ? 0 : (of.get(b.pick)!.late ?? 0);
    if (!want) continue;
    // as far as there's footage for it
    const by = Math.min(
      Math.max(want, -b.from, a.from - a.to + 1),
      b.to - b.from - 1,
      sources.get(a.source)!.length - a.to,
    );
    a.to += by;
    b.from += by;
    b.start += by;
  }
  for (const p of picks)
    for (const [a, b] of p.gone || !p.over ? [] : spans(heard, p.over)) {
      const to = Math.min(b, a + p.to - p.from);
      out = out.flatMap((q) =>
        end(q) <= a || q.start >= to
          ? [q]
          : [
              { ...q, to: q.from + a - q.start },
              { ...q, from: q.from + to - q.start, start: to },
            ].filter((x) => x.to > x.from),
      );
      out.push({ pick: p.id, source: p.source, from: p.from, to: p.from + to - a, start: a });
    }
  return out.sort((a, b) => a.start - b.start);
}
/** When a stretch of a source is in the finished video: from its first moment to its last, for each pick it's in. */
export function spans(parts: Part[], r: Range): [number, number][] {
  const out = new Map<number, [number, number]>();
  for (const p of parts) {
    const a = Math.max(p.from, r.from),
      b = Math.min(p.to, r.to);
    if (p.source !== r.source || b <= a) continue;
    out.set(p.pick, [out.get(p.pick)?.[0] ?? p.start + a - p.from, p.start + b - p.from]);
  }
  return [...out.values()];
}

/** Every video the log has the makings of: each name's values, with each of the others'. */
export function videos(log: Edit[], lists: Lists = {}): Factors[] {
  const on = standing(log),
    names = new Map(Object.entries(lists).map(([k, l]) => [k, new Set(l)]));
  for (const e of those(log, "keep", on))
    for (const [k, v] of Object.entries(e.for ?? {}))
      names.set(k, (names.get(k) ?? new Set()).add(v));
  // a shot for one size doesn't do away with the others there have been
  for (const e of those(log, "render", on)) if (e.for.size) names.get("size")?.add(e.for.size);
  return [...names].reduce<Factors[]>(
    (all, [k, values]) => all.flatMap((f) => [...values].map((v) => ({ ...f, [k]: v }))),
    [{}],
  );
}

/** What plays at a moment of the finished video, and where that is in its source. */
export function sourceAt(
  cut: Cut,
  at: number,
  list = cut.parts,
): { part: Part; at: number } | undefined {
  let lo = 0,
    hi = list.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1,
      p = list[m];
    if (at < p.start) hi = m - 1;
    else if (at >= end(p)) lo = m + 1;
    else return { part: p, at: p.from + at - p.start };
  }
}

const HOP = RATE / 200;
/** The quietest moment between two, so a cut lands where it's least heard. */
function quiet(s: Source, a: number, b: number) {
  let best = a,
    low = Infinity;
  for (let i = Math.ceil(a / HOP); i <= Math.floor(b / HOP); i++) {
    const l = (s.level[i - 1] ?? -99) + (s.level[i] ?? -99);
    if (l < low) {
      low = l;
      best = i * HOP;
    }
  }
  return Math.round(Math.min(Math.max(best, a), b));
}
const ms = (n: number) => (n * RATE) / 1000;
/** Where to cut to have these words and no others: into the pause on each side, a little way. */
export function around(s: Source, first: number, last: number): Range {
  const a = s.words[first],
    b = s.words[last],
    half = (w?: Word) => w && (w.from + w.to) / 2,
    before = s.words[first - 1]?.to ?? 0,
    after = s.words[last + 1]?.from ?? s.length;
  const from =
    a.from - before > ms(20)
      ? quiet(s, Math.max(before, a.from - ms(120)), a.from - ms(5))
      : quiet(s, Math.max(half(s.words[first - 1]) ?? 0, a.from - ms(20)), a.from + ms(10));
  const to =
    after - b.to > ms(20)
      ? quiet(s, b.to + ms(10), Math.min(after, b.to + ms(160)))
      : quiet(s, b.to - ms(10), Math.min(half(s.words[last + 1]) ?? s.length, b.to + ms(20)));
  // never past the word itself, however short it is
  const start = Math.max(0, Math.min(from, a.from + ms(10), b.to - 1));
  return { source: s.id, from: start, to: Math.min(s.length, Math.max(to, start + 1)) };
}
/** Where to cut to lose these words: the pause that was before them is the one that stays. */
export function without(s: Source, first: number, last: number): Range {
  const near = around(s, first, last),
    next = s.words[last + 1]?.from ?? s.length,
    before = s.words[first].from - (s.words[first - 1]?.to ?? 0);
  // with no pause before, some of the one after stays, so the words on either side don't run together
  const leave = before > ms(80) ? ms(20) : ms(80);
  return {
    ...near,
    to: next - s.words[last].to > leave + ms(20) ? Math.round(next - leave) : near.to,
  };
}

/** The cut with each part a whole number of the film's frames long, as an editor cuts: nothing in a part then moves by less
 *  than a frame because of what's before it. */
export function onFrames(cut: Cut, fps: number): Cut {
  let frames = 0;
  const at = () => Math.floor((frames * RATE) / fps + 1e-6),
    parts = cut.parts.map((p) => {
      const start = at();
      frames += Math.max(1, Math.round(((p.to - p.from) * fps) / RATE));
      return { ...p, start, to: p.from + at() - start };
    }),
    length = at();
  /** where a moment of the cut has gone */
  const moved = (t: number) => {
    const i = cut.parts.findLastIndex((p) => p.start <= t);
    if (i < 0 || t >= cut.length) return length;
    return parts[i].start + Math.min(t - cut.parts[i].start, parts[i].to - parts[i].from);
  };
  return {
    ...cut,
    parts,
    length,
    pictures: cut.pictures.map((p) => {
      const start = moved(p.start);
      return { ...p, start, to: p.from + moved(p.start + p.to - p.from) - start };
    }),
    words: cut.words.map((w) => {
      const from = moved(w.from);
      return { ...w, from, to: Math.max(from, moved(w.to - 1) + 1) };
    }),
  };
}
