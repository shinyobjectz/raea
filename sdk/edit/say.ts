// How what a command found or did is put in words, for whoever typed it.
import { type Edit, RATE } from "./cut.ts";
import { type Finding, named, type Project } from "./project.ts";
import type { Answers, Done, Logged, Noted } from "./commands.ts";

/** What the apps keep clear on an upright ad, as shares of it: the least that TikTok, Meta and Google each ask for. Under
 *  it are the account's name, the caption and the button. */
export const CLEAR = { top: 0.125, bottom: 0.656, side: 0.05 };

export const clock = (samples: number) => {
  const s = Math.floor(samples / (RATE / 100) + 1e-6) / 100;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;
};
const clip = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export type Span = { source: number; from: number; to: number };
export const seconds = (n: number) => (n / RATE).toFixed(2),
  stretch = (r: Span) => `s${r.source}:${seconds(r.from)}-${seconds(r.to)}`;
/** What an entry in the log did, in the words of the command that does it. */
export function says(e: Edit, word: (r: Span) => string): string {
  const span = (r: Span) => {
      const t = word(r);
      return `${t ? `"${clip(t, 50)}" ` : ""}${stretch(r)}`;
    },
    only = "for" in e && e.for && named(e.for) ? ` for ${named(e.for)}` : "";
  switch (e.op) {
    case "keep":
      return `keep p${e.id} ${span(e)}${e.over ? ` over ${span(e.over)}` : ""}${only}${e.after !== undefined ? ` after ${e.after ? `p${e.after}` : "the start"}` : ""}`;
    case "remove":
    case "restore":
      return `${e.op} ${span(e)}${e.pick ? ` in p${e.pick}` : ""}${only}`;
    case "split":
      return `split p${e.pick} at ${seconds(e.at)}, making p${e.id}`;
    case "move":
      return `move p${e.pick} to ${e.after ? `after p${e.after}` : "the start"}`;
    case "drop":
      return `remove p${e.pick}`;
    case "replace":
      return `replace p${e.pick} with ${span(e)}`;
    case "picture":
      return `p${e.pick}'s picture ${seconds(Math.abs(e.late))} s ${e.late < 0 ? "before" : "after"} its sound`;
    case "undo":
      return `undo ${e.edit}`;
    case "back":
      return `back to how it was after ${e.to}`;
    case "say":
      return `word ${e.word} is${e.text === undefined ? "" : ` "${e.text}"`}${e.to === undefined ? "" : ` at ${seconds(e.from!)}-${seconds(e.to)}`}`;
    case "use":
      return `turn on ${e.name}${Object.keys(e.options).length ? ` ${JSON.stringify(e.options)}` : ""}${only}`;
    case "render":
      return `made r${e.id} ${e.file}, ${clock(e.length)}${only}`;
    case "note":
      return `note "${e.text}" at ${clock(e.shown)}${e.on ? ` of r${e.on}` : ""}`;
    case "answer":
      return `answer note ${e.note}: ${e.text}${e.like ? ` (as note ${e.like})` : ""}`;
    case "approve":
      return `approve r${e.on}`;
    case "step":
      return e.to ? `on to ${e.to}` : "done with every step";
    case "share":
      return e.to
        ? `sent it: ${e.to}`
        : e.token
          ? "gave out the link, with what's made so far"
          : "ended the link";
    case "ask":
      return `ask "${e.text}"`;
  }
}
export function talk(p: Project) {
  const sources = p.spoken();
  return (e: Edit) =>
    says(
      e,
      (r) =>
        sources
          .get(r.source)
          ?.words.filter(
            (w) =>
              w.from < r.to &&
              w.to > r.from &&
              Math.min(w.to, r.to) - Math.max(w.from, r.from) > (w.to - w.from) / 2,
          )
          .map((w) => w.text)
          .join(" ") ?? "",
    );
}

const written = (e: Logged) =>
  `${e.who.padEnd(9)} ${e.did}${e.why ? `  (${e.why})` : ""}${e.note && e.op !== "answer" ? `  [note ${e.note}]` : ""}`;
const some = (n: number, m: number) => (n === m ? clock(n) : `${clock(n)} to ${clock(m)}`);
const first = (d: Done) => `${d.edits[0].id}  ${d.edits[0].did}`;
const done = (d: Done) =>
  [
    ...d.edits.map((e) => `${e.id}  ${e.did}`),
    ...(d.automated.length
      ? [
          `    and ${d.automated.length} by ${[...new Set(d.automated.map((e) => e.who))].join(", ")}`,
        ]
      : []),
    `    ${some(...d.was)} -> ${some(...d.now)}`,
    ...d.failed.map((f) => `    ${f.name} failed, and what it did before was kept: ${f.error}`),
  ].join("\n");
const notes = (all: Noted[]) =>
  all
    .map((n) => {
      const moved =
          n.now === undefined
            ? ", which has since been cut"
            : n.now !== n.shown
              ? `, now ${clock(n.now)}`
              : "",
        of = n.render && ` of r${n.render.id}${named(n.render.for) && ` (${named(n.render.for)})`}`;
      // it can be about more than the video it was said of
      const about =
        n.render && Object.keys(n.render.for).some((k) => n.for[k] !== n.render!.for[k])
          ? `, about every video${named(n.for) && ` with ${named(n.for)}`}`
          : "";
      // a report has slides where a video has moments
      const at = n.render?.file.endsWith(".md")
        ? `on slide ${Math.round(n.shown / RATE) + 1}${of}`
        : `at ${clock(n.shown)}${of ?? ""}${moved}`;
      return [
        `${`${n.id}`.padStart(4)} ${n.who} ${at}${about}: "${n.text}"${n.picture ? `  ${n.picture}` : ""}`,
        ...n.answers.map((e) => `       ${e.id} ${e.did}`),
        ...(n.answers.length ? [] : ["       not answered yet"]),
      ].join("\n");
    })
    .join("\n");

const asked = (a: Answers["stage"]["asks"][number]) =>
  `${`${a.id}`.padStart(4)} asked: "${a.text}"\n       ${a.answer ? `${a.answer.who}: "${a.answer.text}"` : "not answered yet"}`;

const spokenLines = (s: Answers["find"]["sources"][number]) => {
  const many = new Set(s.words.map((w) => w.voice)).size > 1,
    lines: (typeof s.words)[] = [];
  s.words.forEach((w, i) => {
    const before = s.words[i - 1],
      line = lines.at(-1);
    if (
      !line ||
      w.from - before.to > RATE * 0.6 ||
      line.length >= 12 ||
      /[.?!]$/.test(before.text) ||
      w.voice !== line[0].voice
    )
      lines.push([w]);
    else line.push(w);
  });
  return [
    `s${s.id} ${s.name}, ${(s.length / RATE).toFixed(1)} s${s.words.length ? "" : ", no words"}`,
    ...lines.map(
      (l) =>
        `  ${`${l[0].id}-${l.at(-1)!.id}`.padEnd(11)} ${(l[0].from / RATE).toFixed(2).padStart(7)}  ${many ? `${l[0].voice ?? "?"}: ` : ""}${l
          .map((w) => (w.used ? w.text : `(${w.text})`))
          .join(" ")
          .replaceAll(") (", " ")}`,
    ),
  ];
};

const STANDS = {
  unmade: "not made yet",
  review: "to be looked at",
  changes: "sent back",
  changing: "being changed",
  approved: "approved",
};

export const SAY: { [K in keyof Answers]: (d: Answers[K]) => string } = {
  add: (all) =>
    all
      .map((r) => {
        const guessed = [...new Set(r.fixed)],
          words = r.transcribed
            ? `${r.words} words${r.voices > 1 ? ` by ${r.voices} people` : ""}${guessed.length ? ` (these had times that can't be right, so where they are is a guess: ${guessed.slice(0, 6).join(", ")}${r.fixed.length > 6 ? ` and ${r.fixed.length - 6} more` : ""})` : ""}`
            : r.hears
              ? `no words (${r.deaf}): raea add it again, or put a transcript at ${r.file.replace(/\.[^.]+$/, ".words.json")}`
              : "no sound";
        return `s${r.id}  ${r.file} ${r.how}: ${r.seconds.toFixed(2)} s, ${words}${r.shots ? `, already cut in ${r.shots} places` : ""}${r.blind ? `, but not looked at, so it isn't framed on anyone: ${r.blind}. raea add it again` : r.people ? "" : ", no one seen"}`;
      })
      .join("\n"),
  find: (d) =>
    d.sources.length
      ? `${d.sources.flatMap(spokenLines).join("\n")}\n(words in brackets aren't in the cut)`
      : [
          ...d.words.map((w) => `${`${w.id}`.padStart(5)}  ${stretch(w)}  ${w.text}`),
          ...d.said.map(
            (r) =>
              `${r.first === r.last ? r.first : `${r.first}-${r.last}`}`.padEnd(11) +
              `${stretch(r)}  said`,
          ),
          ...d.seen.map((r) =>
            "not" in r
              ? r.not
              : `s${r.source}:${(r.from / RATE).toFixed(1)}-${(r.to / RATE).toFixed(1)}`.padEnd(
                  15,
                ) + r.what,
          ),
        ].join("\n") || d.none,
  fix: done,
  keep: done,
  remove: done,
  restore: done,
  move: done,
  split: done,
  replace: done,
  picture: done,
  use: done,
  undo: done,
  cut: ({ videos, picks, uses, length }) => {
    const many = videos.length > 1;
    return [
      ...(many ? [...videos.map((v) => `${clock(v.length)}  ${named(v.factors)}`), ""] : []),
      ...picks.map(
        (k) =>
          `p${k.id}`.padEnd(6) +
          (k.parts
            ? `${many ? (named(k.for) || "every one").padEnd(18) : clock(k.start!)}  ${seconds(k.length).padStart(6)} s  s${k.source}${k.over ? ", its picture only" : k.parts > 1 ? ` in ${k.parts} parts` : ""}  ${k.words ? `${k.words[0]}-${k.words[1]} ` : ""}${clip(k.text)}`
            : "nothing of it is left"),
      ),
      `${many ? `${videos.length} videos` : `${clock(length)} in all`}${uses.length ? `, with ${uses.map((u) => u.who).join(", ")}` : ""}`,
    ].join("\n");
  },
  videos: (all) =>
    all
      .map((v) => {
        const last = v.versions.at(-1);
        return `${STANDS[v.standing].padEnd(16)} ${v.id || "the video"}${last ? `  r${last.id} ${last.file}, ${clock(last.length)}` : ""}`;
      })
      .join("\n"),
  why: (w) => {
    const is = (h: typeof w.sound) =>
      `s${h.source} (${h.name}) at ${seconds(h.at)} s, in p${h.pick}`;
    return [
      `${clock(w.at)} is ${is(w.sound)}${w.word ? `, on "${w.word.text}" (${w.word.id})` : ", between words"}`,
      ...(w.picture ? [`     and the picture is ${is(w.picture)}`] : []),
      ...w.edits.map((e) => `  ${`${e.id}`.padStart(4)} ${written(e)}`),
    ].join("\n");
  },
  log: (all) =>
    all.map((e) => `${`${e.id}`.padStart(4)} ${e.stands ? " " : "x"} ${written(e)}`).join("\n") ||
    "no edits yet",
  back: (d) =>
    `${done(d)}${d.files.length ? `\n    ${d.files.join(", ")} as it was` : ""}${d.skipped.length ? `\n    skipped unsafe paths: ${d.skipped.join(", ")}` : ""}\n    raea back ${d.edits[0].id} returns to how it was before this`,
  note: (d) =>
    "notes" in d
      ? notes(d.notes) || "no notes"
      : `${d.id}  noted${d.on ? ` on r${d.on}` : " on the cut as it is"}${d.kept ? `, as it looked: notes/${d.id}-before.jpg` : ""}`,
  answer: first,
  approve: first,
  share: ({ link }) => link ?? "there's no link any more",
  made: (a) => `r${a.id} ${a.file}`,
  step: first,
  ask: (d) => `${first(d)}\n    the work waits for the answer: end here`,
  read: () => "read",
  stage: (s) =>
    [
      s.product
        ? `${s.product}: ${s.path.map((n) => (n === s.at ? `[${n}]` : n)).join(" > ")}${s.at ? "" : " > done"}`
        : "it isn't one of the workspace's products",
      ...s.asks.map(asked),
    ].join("\n"),
  trial: ({ test: t }) =>
    t
      ? [
          `${t.by}, by how they did as ${t.on}: ${t.won ? `${t.sides[0].value} won` : "too early to say"}, ${Math.floor(t.sure * 100)} in 100 sure`,
          ...t.sides.map((s) => `  ${s.value}: ${s.says}, from ${s.n}`),
        ].join("\n")
      : "nothing to compare yet: it takes results of two videos here that differ in something",
  learn: (d) =>
    [
      `the goal: ${d.goal ?? "none yet: write it in space.md, as goal: cost per purchase 28"}`,
      `${d.research.length} posts and ads of others, ${d.results.length} results of its own`,
      ...(d.proposed.research.length
        ? [`${d.proposed.research.length} more were found, and wait for a person to add them`]
        : []),
      ...d.liked.map(
        (x) =>
          `${x.who.length} starred the ${x.kind} ${x.kind === "reference" ? x.of[0] : x.project && `“${x.title}”`}${named(x.factors) && ` (${named(x.factors)})`}${x.text && `: ${x.text}`}`,
      ),
      ...d.passed.map(
        (x) =>
          `${x.who.length} said the ${x.kind} “${x.kind === "reference" ? x.of[0] : x.title}” isn't for them`,
      ),
      ...(d.ads?.error ? [d.ads.error] : []),
      ...(d.ads?.others.length
        ? [`${d.ads.others.length} ads aren't known to be any video here`]
        : []),
      ...d.known,
    ].join("\n"),
  alike: ({ posts }) => posts.join("\n") || "nothing here looks like that",
  ads: (d) =>
    d.choices.map((a) => `${a.id}  ${a.name}, in ${a.currency}`).join("\n") || "done: raea learn",
  brief: (d) => {
    const part = (name: string, s: string) => (s ? [`## ${name}\n${s}`] : []),
      lists = Object.entries(d.lists).map(([k, l]) => `${k}: ${l.join(" or ")}`);
    return (
      [
        ...part("The space", d.about),
        ...part("The job", [named(d.factors), ...lists, d.brief].filter(Boolean).join("\n")),
        ...part("What it is", d.way.about),
        ...(d.way.now
          ? part(
              `Your part of it now: ${d.way.now.title}`,
              [
                d.way.now.text,
                ...(d.way.now.why
                  ? [`It was sent here from "${d.way.now.from}": ${d.way.now.why}`]
                  : []),
                `After this: ${d.way.next}.`,
                ...(d.way.now.ways.length
                  ? [
                      `But not always. Go another way, and end there, when:\n${d.way.now.ways.map((w) => `- ${w.when}: raea step ${w.to || "done"} "why"`).join("\n")}`,
                    ]
                  : []),
              ].join("\n\n"),
            )
          : []),
        ...part("What you asked", d.way.asks.map(asked).join("\n")),
        ...d.skills.flatMap((s) => part(s.title, s.text)),
        ...part("What works here, by its results", d.known.join("\n")),
        ...part("Notes to answer", notes(d.notes)),
        ...part(
          "What people said before",
          d.examples
            .slice(0, 5)
            .map(
              (e) =>
                `"${e.text}" (${[`${e.who}, note ${e.id} in ${e.project}`, named(e.for), e.times > 1 && `said ${e.times} times`, e.approved && "then approved"].filter(Boolean).join("; ")})\n  ${e.did.join("; ")}${e.pictures.length ? `\n  ${e.pictures.join("  ")}` : ""}`,
            )
            .join("\n"),
        ),
      ].join("\n\n") ||
      "write what this job is in brief.md, and who it's for in the space's space.md"
    );
  },
  check: (found: Finding[]) =>
    [
      ...found.map(
        (f) => `${f.level.padEnd(7)} ${f.at === undefined ? "" : `${clock(f.at)} `}${f.what}`,
      ),
      `${found.filter((f) => f.level === "broken").length} broken, ${found.filter((f) => f.level === "look").length} to look at`,
    ].join("\n"),
};
