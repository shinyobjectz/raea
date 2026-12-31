// A report, as it's written and as it's shown: Markdown, and a few pieces raea draws itself, each a tag on a line of its own.
// They're read here and never run, since whoever wrote them has just read what strangers post. What a piece says of a post
// comes from what was looked up, so a number in it can't be made up.
import { type Factors, fits } from "./cut.ts";
import type { Heard, Learned, Research } from "./learned.ts";

export type Line = { text: string; items: Line[]; numbered?: boolean };
export type Block =
  | { is: "head"; level: number; text: string }
  | { is: "text"; text: string }
  | { is: "quote"; text: string }
  | { is: "list"; items: Line[]; numbered: boolean }
  /** posts with something said of each: `[the trash can](URL): one line, one culprit` */
  | { is: "lines"; items: Said[] }
  | { is: "table"; rows: string[][] }
  /** posts to go along, or all at once on a wall: the ones it names, or the best of one kind */
  | { is: "posts"; title: string; of: string[]; where: Factors; most: number; wall: boolean }
  /** how each value of a factor does, against each account's own usual */
  | { is: "compare"; by: string }
  /** where posts stand against each account's usual, or how long ads have been up */
  | { is: "chart"; by: string; title: string; of: string[] }
  /** what people said: the ones it starts to quote, or the most liked */
  | { is: "comments"; title: string; of: string[]; picked: string[]; most: number }
  /** a post worth looking at, large, with anything beside it */
  | { is: "reference"; of: string[]; flip: boolean; in: Block[] }
  /** what several posts have in common, by the space's factors, and what's said of it */
  | { is: "pattern"; title: string; of: string[]; where: Factors; in: Block[] }
  | { is: "columns"; in: Block[][] }
  /** what's there for whoever wants it */
  | { is: "more"; title: string; in: Block[] }
  /** something to make: what it is by the space's factors, and the posts behind it */
  | { is: "idea"; title: string; of: string[]; where: Factors; text: string }
  /** videos made here, each as PROJECT/FILE with what's said of it */
  | { is: "videos"; items: { of: string; text: string }[] }
  | { is: "wrong"; text: string };

/** A post in a list of them: what it's called, the numbers beside it, what's said of it, and all of that as it's written. */
export type Said = { of: string; name: string; marks: Inline[]; says: string; text: string };
/** What can stand in a sentence: a number of a post's, or what a factor is. */
export type Inline =
  { is: "stat"; of: string[]; by: string } | { is: "factor"; name: string; value: string };
const TAGS = "Idea Pattern Reference Posts Columns Comments Chart Compare More Videos".split(" "),
  MARK = String.raw`<(?:Stat|Factor)(?:\s+[\w-]+="[^"]*")*\s*/>`,
  MARKS = new RegExp(MARK, "g"),
  list = (s = "") => s.split(/[\s,]+/).filter(Boolean),
  said = (s: string) =>
    Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
/** A sentence, taken apart where something else than words is in it. */
export const marked = (text: string): (string | Inline)[] =>
  text.split(new RegExp(`(${MARK})`)).map((x) => {
    if (!/^<[SF]\w+\s/.test(x)) return x;
    const { of, is = "", ...where } = said(x),
      [name = "", value = ""] = Object.entries(where)[0] ?? [];
    return x.startsWith("<Stat")
      ? { is: "stat", of: list(of), by: is }
      : { is: "factor", name, value };
  });
function piece(name: string, given: string, text: string): Block {
  const {
      of: posts,
      by = "",
      is = "",
      look,
      side,
      most,
      mood = "",
      title = "",
      ...where
    } = said(given),
    of = list(posts);
  if (name === "Compare") return { is: "compare", by };
  if (name === "Chart") return { is: "chart", by: is || "usual", title, of };
  if (name === "Idea") return { is: "idea", title, of, where, text };
  if (name === "Posts")
    return { is: "posts", title, of, where, most: +(most ?? 0) || 12, wall: look === "wall" };
  if (name === "Reference")
    return { is: "reference", of, flip: side === "right", in: report(text) };
  if (name === "Pattern") return { is: "pattern", title, of, where, in: report(text) };
  if (name === "Columns") return { is: "columns", in: text.split(/^---$/m).map(report) };
  if (name === "More") return { is: "more", title, in: report(text) };
  if (name === "Videos")
    return {
      is: "videos",
      items: [...text.matchAll(/^- (.+?\.\w+): (.+)$/gm)].map(([, of, text]) => ({ of, text })),
    };
  if (name === "Comments") {
    const picked = text.split("\n").flatMap((l) => l.replace(/^[-*>\s]+/, "").trim() || []);
    return { is: "comments", title, of, picked, most: +(most ?? 0) || 6 };
  }
  return { is: "wrong", text: `<${name}>` };
}
/** A line that starts with a post and then says something of it, as those in a list of posts do. */
function saidOf(text: string): Said | undefined {
  const [, name, of, marks, says] =
    new RegExp(
      String.raw`^\*{0,2}\[([^\]]+)\]\((https?:[^)\s]+)\)\*{0,2}((?:[\s,;(]*${MARK}\)?)*)\s*(?:[:–—]\s*(.+))?$`,
    ).exec(text) ?? [];
  if (!of || (!says && !marks)) return;
  return {
    ...{ of, name, says: says ?? "", text },
    marks: marked(marks).filter((m) => typeof m !== "string"),
  };
}
/** The lines of a list, those further in under the one above. */
function items(lines: string[]): Line[] {
  const out: Line[] = [],
    up: { in: number; items: Line[] }[] = [{ in: -1, items: out }];
  for (const l of lines) {
    const [, space, mark, text] = /^(\s*)([-*]|\d+[.)]) (.*)$/.exec(l) ?? [];
    if (mark === undefined) {
      const last = up.at(-1)!.items.at(-1);
      if (last) last.text += ` ${l.trim()}`;
      continue;
    }
    while (up.length > 1 && space.length < up.at(-1)!.in) up.pop();
    if (up.length === 1 || space.length > up.at(-1)!.in) {
      const under = up.length === 1 ? out : up.at(-1)!.items.at(-1)!.items;
      up.push({ in: space.length, items: under });
    }
    up.at(-1)!.items.push({ text, items: [], numbered: /\d/.test(mark) });
  }
  return out;
}
const START = /^(#{1,6} |> |\s*([-*]|\d+[.)]) |\||<\/?(?!Stat\b|Factor\b)[A-Z])/;
export function report(text: string): Block[] {
  const lines = text.replace(/\r/g, "").split("\n"),
    out: Block[] = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i],
      take = (on: (l: string) => boolean) => {
        const from = i;
        while (i < lines.length && on(lines[i])) i++;
        return lines.slice(from, i);
      },
      [, name, given, end] =
        /^<(?!Stat\b|Factor\b)([A-Z]\w*)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>\s*$/.exec(l) ?? [];
    if (!l.trim()) i++;
    else if (name) {
      i++;
      let inside = "";
      if (!end) {
        const close = lines.indexOf(`</${name}>`, i);
        if (close < 0) {
          out.push({ is: "wrong", text: `<${name}> that never ends` });
          continue;
        }
        inside = lines.slice(i, close).join("\n").trim();
        i = close + 1;
      }
      out.push(piece(name, given, inside));
    } else if (/^<\/?(?!Stat\b|Factor\b)[A-Z]/.test(l)) {
      out.push({ is: "wrong", text: l.trim() });
      i++;
    } else if (/^#{1,6} /.test(l)) {
      out.push({ is: "head", level: l.indexOf(" "), text: l.replace(/^#+ /, "") });
      i++;
    } else if (l.startsWith("> "))
      out.push({
        is: "quote",
        text: take((x) => x.startsWith(">"))
          .map((x) => x.replace(/^> ?/, ""))
          .join(" "),
      });
    else if (l.startsWith("|"))
      out.push({
        is: "table",
        rows: take((x) => x.startsWith("|"))
          .filter((x) => !/^\|[\s:|-]+$/.test(x))
          .map((x) =>
            x
              .replace(/^\||\|\s*$/g, "")
              .split("|")
              .map((c) => c.trim()),
          ),
      });
    else if (/^\s*([-*]|\d+[.)]) /.test(l)) {
      const all = items(take((x) => /^\s*([-*]|\d+[.)]) |^\s+\S/.test(x)));
      const posts = all.flatMap((x) => (!x.items.length && saidOf(x.text)) || []);
      out.push(
        posts.length === all.length
          ? { is: "lines", items: posts }
          : { is: "list", items: all, numbered: !!all[0]?.numbered },
      );
    } else {
      i++;
      out.push({ is: "text", text: [l, ...take((x) => !!x.trim() && !START.test(x))].join(" ") });
    }
  }
  // paragraphs that are really a list of posts are shown as one
  return out.reduce<Block[]>((l, b, i) => {
    const one = b.is === "text" && saidOf(b.text),
      last = l.at(-1),
      after = out[i + 1];
    if (one && out[i - 1]?.is === "text" && last?.is === "lines") last.items.push(one);
    else if (one && after?.is === "text" && saidOf(after.text))
      l.push({ is: "lines", items: [one] });
    else l.push(b);
    return l;
  }, []);
}

/** Every piece of a report, those inside others too. */
export const pieces = (l: Block[]): Block[] =>
  l.flatMap((b) => ("in" in b ? [b, ...pieces(b.in.flat())] : b));

/** One finding at a time: what it's called, what's said of it, and the one thing that shows it. */
export type Slide = {
  title: string;
  /** the part it's in, when that isn't its own title */
  part: string;
  says: Block[];
  shows?: Block;
};
/** What a slide is given to, so there's one to a slide. */
const SHOWN = new Set<Block["is"]>(
  "reference idea pattern chart compare comments columns posts lines videos table more".split(
    " ",
  ) as Block["is"][],
);
/** A report as slides. A heading starts one, and so does each large piece after the first; what's said before a piece goes
 *  with it, and what's said after the last one stays there. The first is the cover, which is words. */
export function slides(text: string): Slide[] {
  const out: (Slide & { after: Block[]; cover?: boolean })[] = [];
  let part = "";
  const begin = (title: string, says: Block[] = []) =>
    out.push({ title, part: title === part ? "" : part, says, after: [] });
  for (const b of report(text)) {
    if (b.is === "head" && b.level < 3) {
      if (b.level === 2) part = b.text;
      begin(b.text);
      if (b.level === 1) out.at(-1)!.cover = out.length === 1;
      continue;
    }
    if (!out.length) begin("");
    let at = out.at(-1)!;
    if (!SHOWN.has(b.is)) (at.shows ? at.after : at.says).push(b);
    else {
      // what's there for whoever wants it goes with nothing else
      if (b.is === "more") begin("");
      else if (at.shows || (at.cover && b.is !== "videos")) begin("", at.after.splice(0));
      at = out.at(-1)!;
      at.shows = b;
    }
  }
  return out.map(({ after, cover, ...s }) => titled({ ...s, says: [...s.says, ...after] }));
}
/** What a slide is called: what its idea or pattern is, or its heading, or what it opens by saying. */
function titled(s: Slide): Slide {
  const { shows: b } = s,
    /** its own name comes before that of the part it opens */
    named = (title: string, shows: Block | undefined = b, says = s.says) => ({
      title,
      part: s.title && s.title !== title ? s.title : s.part,
      says,
      shows,
    });
  if (b?.is === "idea" || b?.is === "pattern") return named(b.title);
  if (b?.is === "more") return { ...s, title: b.title, part: "" };
  if (b?.is === "reference") {
    const [first, ...rest] = b.in;
    if (first?.is === "head") return named(first.text, { ...b, in: rest });
    const [title, then] = s.title ? [] : opening(b.in);
    if (title) return named(title, { ...b, in: then! });
  }
  if (s.title) return s;
  if (b && "title" in b && b.title) return named(b.title, { ...b, title: "" });
  const [title, then] = opening(s.says);
  return named(title ?? s.part, b, then);
}
/** What it opens by saying, when that's short enough to be a title, and what's left. */
function opening([first, ...rest]: Block[]): [title: string, then: Block[]] | [] {
  const [, bold, plain, then] =
    (first?.is === "text" &&
      /^(?:\*\*(.+?)[.:]?\*\*|(.+?[.!?:])(?=\s|$))\s*(.*)$/s.exec(first.text)) ||
    [];
  const title = (bold ?? plain)?.replace(/[.:]$/, "");
  if (!title || title.length > 80) return [];
  return [title, [...(then ? [{ is: "text" as const, text: then }] : []), ...rest]];
}
/** How much is read on a slide: its words, without its numbers and where its links go. What's folded away isn't counted. */
const read = (l: Block[]): number =>
  l
    .flatMap(function written(b): string[] {
      if (b.is === "list") return b.items.flatMap((x) => [x.text, ...x.items.map((y) => y.text)]);
      if (b.is === "lines") return b.items.map((x) => x.says);
      if ("in" in b) return b.is === "more" ? [] : b.in.flat().flatMap(written);
      return "text" in b && b.is !== "wrong" ? [b.text] : [];
    })
    .join(" ")
    .replace(MARKS, "")
    .replace(/\]\([^)]*\)/g, "")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
/** The most words on a slide. Past that it's a page. */
const ROOM = 80;

/** A post's address as it's told apart: however it was copied, it's the same post. */
const plain = (url: string) => {
  const to = url
    .replace(/^https?:\/\/(www\.|m\.)?/, "")
    .replace(/^(instagram\.com)\/(reels?|tv)\//, "$1/p/");
  return (/[?&](id|v)=/.test(to) ? to : to.replace(/[?#].*$/, "")).replace(/\/+$/, "");
};
/** Finds a post by its address or its id. */
export function finder<T extends Pick<Research, "id" | "url" | "copies">>(posts: T[]) {
  const by = new Map(
    posts.flatMap((p) =>
      [p, ...(p.copies ?? [])].flatMap(({ id, url }) => [
        [id, p] as const,
        [plain(url), p] as const,
      ]),
    ),
  );
  return (of: string) => by.get(of) ?? by.get(plain(of));
}
/** The most an idea says: enough to picture it. How it's shot is for whoever makes it. */
const SHORT = 240;
const DAY = 86400e3,
  short = (n: number) =>
    new Intl.NumberFormat("en", { notation: n < 1e4 ? "standard" : "compact" }).format(n);
export const times = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)}×`;
export const days = (r: Research, now = Date.now()) =>
  r.id.startsWith("ads-") && r.at
    ? Math.max(1, Math.round(((r.until ?? now) - r.at) / DAY))
    : undefined;
const middle = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1],
  sum = (l: number[]) => l.reduce((a, b) => a + b, 0),
  one = (n: string, l: number[], what: string) => `${n} ${sum(l) === 1 ? what.slice(0, -1) : what}`,
  STATS: Record<string, [get: (r: Research) => number | undefined, say: (l: number[]) => string]> =
    {
      views: [(r) => r.views, (l) => one(short(sum(l)), l, "views")],
      likes: [(r) => r.likes, (l) => one(short(sum(l)), l, "likes")],
      comments: [(r) => r.comments, (l) => one(short(sum(l)), l, "comments")],
      usual: [(r) => r.times, (l) => `${times(middle(l))} its usual`],
      days: [
        (r) => days(r),
        (l) => (l.length > 1 ? `${Math.min(...l)}+ days` : one(`${l[0]}`, l, "days")),
      ],
      reacted: [
        (r) => (r.views && r.did !== undefined ? (100 * r.did) / r.views : undefined),
        (l) => `${middle(l).toFixed(1)}% reacted`,
      ],
    };
/** Whether they plainly did well, all of them, or badly. */
export function fared(posts: Research[]): "good" | "bad" | undefined {
  const [{ went } = {}] = posts;
  return went && posts.every((r) => r.went === went)
    ? went === "well"
      ? "good"
      : "bad"
    : undefined;
}
/** How many of them did well, and how many badly, in words. */
export function tally(posts: Research[]) {
  const n = (went: string) => posts.filter((r) => r.went === went).length;
  return [n("well") && `${n("well")} did well`, n("badly") && `${n("badly")} did badly`]
    .filter(Boolean)
    .join(", ");
}
/** A number of a post's, or of several together, if it's known for every one of them. */
export function stat(posts: Research[], by: string): string | undefined {
  const [get, say] = STATS[by] ?? [],
    all = posts.flatMap((r) => get?.(r) ?? []);
  return all?.length && all.length === posts.length ? say(all) : undefined;
}
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
/** What people said under those posts: what's quoted, in that order, or the most liked. */
export function heardOn(heard: Heard[], ids: string[], picked: string[], most: number) {
  const on = heard.filter((h) => !ids.length || ids.includes(h.on));
  return picked.length
    ? picked.map((q) => on.find((h) => words(h.text).includes(words(q))))
    : on.slice(0, most);
}
/** What somebody outside is told of the research a report rests on: the posts it names, whole, and of those it only counts
 *  what they're counted by. */
export function drawn(text: string, known: Learned) {
  const { research, proposed, left, loose, heard } = known,
    all = [...proposed.research, ...research],
    find = finder([...loose, ...left.research, ...all]),
    found = (of: string[]) => of.flatMap((x) => find(x) ?? []),
    named = new Set<Research>(),
    counted = new Set<Research>(),
    quoted = new Set<Heard>(),
    see = (blocks: Block[]) => {
      for (const b of blocks) {
        const its = "of" in b ? found(b.of) : [];
        for (const r of its) named.add(r);
        if (b.is === "posts" || b.is === "pattern") {
          const fit = fitting(all, b.where);
          for (const r of b.of.length ? [] : fit.slice(0, b.is === "posts" ? b.most : 12))
            named.add(r);
          if (b.is === "pattern") for (const r of fit) counted.add(r);
        }
        if (b.is === "compare") for (const r of all) if (r.factors[b.by]) counted.add(r);
        if (b.is === "chart") for (const r of [...loose, ...all]) counted.add(r);
        if (b.is === "comments")
          for (const h of heardOn(
            heard,
            its.map((r) => r.id),
            b.picked,
            b.most,
          ))
            if (h) {
              quoted.add(h);
              for (const r of found([h.on])) named.add(r);
            }
        if (b.is === "columns") b.in.forEach(see);
        else if ("in" in b) see(b.in);
      }
    };
  see(report(text));
  for (const r of found(text.match(/https?:[^)\s"<>]+/g) ?? [])) named.add(r);
  for (const m of text.match(MARKS) ?? [])
    for (const x of marked(m))
      if (typeof x !== "string" && x.is === "stat") for (const r of found(x.of)) named.add(r);
  return {
    named: [...named],
    counted: [...counted]
      .filter((r) => !named.has(r))
      .map(({ id, who, factors, score, times, went, at, until }): Research => {
        const bare = { id, who, factors, score, times, went, at, until };
        return { ...bare, from: "", url: "", text: "" };
      }),
    heard: [...quoted],
  };
}
/** The posts that are all of that, the best first. */
export const fitting = (posts: Research[], where: Factors) =>
  posts
    .filter((r) => fits(where, r.factors))
    .sort((x, y) => +!!y.picture - +!!x.picture || (y.score ?? 0) - (x.score ?? 0));
/** What a report couldn't be shown with, to whoever wrote it. */
export function amiss(text: string, known: Learned): string[] {
  const { proposed, left, loose, heard, meanings } = known,
    research = [...known.research, ...proposed.research],
    find = finder([...loose, ...left.research, ...research]),
    all = (of: string[]) => of.flatMap((x) => find(x) ?? []),
    values = new Map<string, Set<string>>();
  for (const [k, v] of [
    ...research.flatMap((r) => Object.entries(r.factors)),
    ...[meanings, proposed.meanings].flatMap((m) =>
      Object.entries(m).flatMap(([k, l]) => Object.keys(l).map((v) => [k, v])),
    ),
  ])
    values.set(k, (values.get(k) ?? new Set()).add(v));
  const none = (of: string[]) =>
      of.filter((x) => !find(x)).map((x) => `${x} isn't a post that was looked up here`),
    kinds = (where: Factors) =>
      Object.entries(where)
        .filter(([k, v]) => !values.get(k)?.has(v))
        .map(([k, v]) => `${k}="${v}": no such factor and value here`),
    lacks = (is: unknown, say: string) => (is ? [] : [say]),
    mark = (m: string | Inline): string[] => {
      if (typeof m === "string") return [];
      if (m.is === "factor") return kinds({ [m.name]: m.value });
      const posts = all(m.of);
      return [
        ...none(m.of),
        ...lacks(
          posts.length < m.of.length || stat(posts, m.by),
          STATS[m.by]
            ? `<Stat is="${m.by}">: that isn't known of ${m.of.join(" ") || "nothing"}`
            : `<Stat is="${m.by}">: there's ${Object.keys(STATS).join(", ")}`,
        ),
      ];
    },
    check = (b: Block): string[] => {
      if (b.is === "wrong") return [`${b.text}: there's ${TAGS.map((t) => `<${t}>`).join(", ")}`];
      if (b.is === "compare")
        return lacks(values.has(b.by), `<Compare by="${b.by}">: no such factor here`);
      if (b.is === "reference")
        return [
          ...lacks(b.of.length, '<Reference> needs of="URL"'),
          ...none(b.of),
          ...all(b.of)
            .filter((r) => !r.went)
            .map(
              (r) =>
                `<Reference>: ${r.url} didn't plainly do well or badly (${r.says ?? "nothing is known of it"}), so it shows nothing. Pick one with \`went\``,
            ),
        ];
      if (b.is === "pattern") {
        return [
          ...lacks(b.title, "<Pattern> needs a title"),
          ...lacks(
            Object.keys(b.where).length,
            '<Pattern> needs what its posts share, like opening="question"',
          ),
          ...kinds(b.where),
          ...none(b.of),
          ...all(b.of)
            .filter((r) => !fits(b.where, r.factors))
            .map((r) => `<Pattern title="${b.title}">: ${r.url} isn't sorted as that`),
          ...lacks(
            fitting(research, b.where).filter((r) => r.went).length > 2,
            `<Pattern title="${b.title}">: it takes three posts that plainly did well or badly to say anything of it`,
          ),
        ];
      }
      if (b.is === "more") return lacks(b.title, "<More> needs a title");
      if (b.is === "chart")
        return [
          ...lacks(b.of.length, '<Chart> needs of="URL URL"'),
          ...lacks(b.by === "usual" || b.by === "days", '<Chart> is="usual" or is="days"'),
          ...none(b.of),
          ...all(b.of)
            .filter((r) => !(b.by === "days" ? days(r) : r.times))
            .map((r) => `<Chart is="${b.by}">: that isn't known of ${r.url}`),
        ];
      if (b.is === "comments") {
        const ids = all(b.of).map((r) => r.id),
          got = heardOn(heard, ids, b.picked, b.most);
        return [
          ...lacks(b.of.length, '<Comments> needs of="URL URL"'),
          ...none(b.of),
          ...lacks(got.length, `<Comments>: none were read under ${b.of.join(" ")}`),
          ...b.picked.filter((_, i) => !got[i]).map((q) => `nobody said “${q}” there`),
        ];
      }
      if (b.is === "posts")
        return [
          ...none(b.of),
          ...kinds(b.where),
          ...lacks(
            b.of.length || Object.keys(b.where).length,
            '<Posts> needs of="URL URL", or a factor',
          ),
        ];
      if (b.is === "idea")
        return [
          ...none(b.of),
          ...kinds(b.where),
          ...lacks(b.title, "<Idea> needs a title"),
          ...lacks(
            all(b.of).some((r) => r.from.includes("/research/")),
            `<Idea title="${b.title}"> comes from what others do: name a post of theirs in of=""`,
          ),
          ...lacks(
            all(b.of).some((r) => r.went === "well"),
            `<Idea title="${b.title}">: nothing it comes from plainly did well. Name a post that did, or leave the idea out`,
          ),
          ...lacks(
            b.text.length <= SHORT,
            `<Idea title="${b.title}"> says too much: one or two plain sentences, ${SHORT} letters`,
          ),
        ];
      return [];
    };
  // what didn't work is as much of an answer, when there's any of it
  const bad = research.filter((r) => r.went === "badly"),
    named = bad.some((r) => [r, ...(r.copies ?? [])].some((x) => text.includes(x.url)));
  return [
    ...lacks(
      bad.length < 3 || named,
      `it shows nothing that did badly, and ${bad.length} posts did. Show one or two beside what did well, and say what's different`,
    ),
    ...pieces(report(text)).flatMap(check),
    ...slides(text).flatMap((s, i) => {
      const n = read([...s.says, ...(s.shows ? [s.shows] : [])]),
        is = `slide ${i + 1}, “${s.title}”`;
      return [
        ...lacks(s.title, `slide ${i + 1} has no title: say what it shows, as a ## heading`),
        ...lacks(
          n <= ROOM,
          `${is}, has ${n} words, and ${ROOM} is the most: make it two, or leave out what its picture says`,
        ),
      ];
    }),
    ...(text.match(MARKS) ?? []).flatMap((x) => marked(x).flatMap(mark)),
    ...[...text.replace(MARKS, "").matchAll(/<(Stat|Factor)\b[^>]*>?/g)].map(
      ([x]) => `${x} has to end in />`,
    ),
  ];
}
