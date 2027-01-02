// A space's memory, raea.db: its library, what was read from it, its projects, and a log of every edit, which is only ever
// added to. SQLite keeps it whole through crashes and several agents at once. A cut is never stored: cut.ts works it out.
import {
  COUNTS,
  type Heard,
  type Learned,
  type Liked,
  type Meaning,
  type Research,
  sorted,
} from "./learned.ts";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  basename,
  dirname,
  projectFile,
  real,
  join as path,
  relative,
  resolve as full,
} from "../path.ts";
import { DatabaseSync } from "node:sqlite";
import {
  around,
  type Cut,
  type Edit,
  end,
  type Factors,
  type Files,
  type Lists,
  type Op,
  RATE,
  resolve,
  type Source,
  sourceAt,
  spans,
  spoken,
  standing,
  named,
  playing,
  plays,
  those,
  usedAs,
  videos,
  type Who,
  without,
} from "./cut.ts";
export { named };
import { type Ran, runAutomation, type View } from "./automate.ts";
import type { Seen } from "./look.ts";
import { hashOf, quiet, readFile, Refused } from "./read.ts";
import { pieces, report } from "./report.ts";
import { seconds } from "./say.ts";

const VERSION = 4,
  ID = 0x72616561;
const SCHEMA = `
CREATE TABLE source (id INTEGER PRIMARY KEY, path TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, changed REAL NOT NULL, length INTEGER NOT NULL CHECK (length > 0), fps REAL NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, transcribed INTEGER NOT NULL, level BLOB NOT NULL, blind TEXT, deaf TEXT, reads INTEGER NOT NULL DEFAULT 1) STRICT;
CREATE TABLE fact (id INTEGER PRIMARY KEY, source INTEGER NOT NULL REFERENCES source, kind TEXT NOT NULL CHECK (kind IN ('word', 'shot', 'person', 'thing', 'writing', 'place', 'voice', 'sound')), "from" INTEGER NOT NULL CHECK ("from" >= 0), "to" INTEGER NOT NULL, text TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)), old INTEGER NOT NULL DEFAULT 0, CHECK ("to" > "from" OR kind IN ('shot', 'person'))) STRICT;
CREATE INDEX fact_in ON fact (source, kind, "from");
CREATE TABLE project (id INTEGER PRIMARY KEY, folder TEXT NOT NULL UNIQUE, mark TEXT NOT NULL) STRICT;
CREATE TABLE log (id INTEGER PRIMARY KEY, project INTEGER REFERENCES project, "when" TEXT NOT NULL, "by" TEXT NOT NULL CHECK ("by" IN ('person', 'agent', 'automation')), who TEXT NOT NULL, why TEXT, note INTEGER REFERENCES log, op TEXT NOT NULL CHECK (json_valid(op))) STRICT;
CREATE TRIGGER log_kept BEFORE UPDATE ON log BEGIN SELECT RAISE(ABORT, 'the log is only added to: use raea undo'); END;
CREATE TRIGGER log_whole BEFORE DELETE ON log BEGIN SELECT RAISE(ABORT, 'the log is only added to: use raea undo'); END;
CREATE TABLE run (project INTEGER NOT NULL REFERENCES project, name TEXT NOT NULL, code TEXT NOT NULL, head INTEGER NOT NULL, error TEXT, PRIMARY KEY (project, name)) STRICT;`;
/** What each kind of fact is called in what was seen and heard. */
const KINDS = {
  person: "people",
  thing: "things",
  writing: "writing",
  place: "places",
  voice: "voices",
  sound: "sounds",
} as const;

/** What says something and leaves the cut as it is, and what an undo with no number passes over. */
const PASSED = ["undo", "note", "answer", "render", "approve", "step", "ask", "share"],
  QUIET = [...PASSED.slice(1), "say", "use"];

export type By = { by: Who; who: string; why?: string; note?: number };
export type Row = {
  id: number;
  path: string;
  hash: string;
  size: number;
  changed: number;
  length: number;
  fps: number;
  width: number;
  height: number;
  transcribed: number;
  name: string;
};
/** Broken: the video would be wrong, so it isn't rendered. Look: it renders, and someone should judge it. What raea itself
 *  must always get right is neither: that's for its tests. */
export type Finding = { level: "broken" | "look"; at?: number; what: string };
export { Refused };
/** Reads, or says the file is damaged: never part of an answer. */
const sound = <T>(read: () => T): T => {
  try {
    return read();
  } catch (e: any) {
    return no(`raea.db is damaged and can't be read (${e.message}): put back a copy`);
  }
};
const no = (m: string): never => {
  throw new Refused(m);
};

const up = (from: string, has: string) => {
  for (let d = full(from); ; d = dirname(d)) {
    if (existsSync(path(d, has))) return d;
    if (d === dirname(d)) return;
  }
};
/** The space a folder is in: the nearest raea.db above it. */
export const find = (from: string) => {
  const d = up(from, "raea.db");
  return d && path(d, "raea.db");
};
/** Where a new space goes: beside the nearest space.md, or here. */
export const start = (from: string) => path(up(from, "space.md") ?? full(from), "raea.db");
/** The project a folder is in: the nearest folder with a brief.md, or else the space's own. */
const within = (space: string, from: string) => {
  const d = up(from, "brief.md");
  return d && !relative(space, d).startsWith("..") ? d : space;
};

export function open(file: string, from = dirname(file)) {
  const space = dirname(full(file)),
    dir = within(space, from),
    db = new DatabaseSync(file, { timeout: 10000, enableForeignKeyConstraints: true });
  try {
    db.exec("PRAGMA synchronous = FULL; BEGIN IMMEDIATE");
    const { application_id: app } = db.prepare("PRAGMA application_id").get() as any,
      { user_version: v } = db.prepare("PRAGMA user_version").get() as any;
    if (!app && !v && !(db.prepare("SELECT count(*) n FROM sqlite_schema").get() as any).n)
      db.exec(`${SCHEMA} PRAGMA application_id = ${ID}; PRAGMA user_version = ${VERSION};`);
    else if (app !== ID) no(`${file} isn't raea's`);
    else if (v < VERSION)
      no(`${file} was made by an older raea: move it away and raea add the clips again`);
    else if (v > VERSION) no(`${file} was made by a newer raea: update raea to open it`);
    const id = projectAt(db, space, dir);
    // turns aren't taken in order, so of many writers one may wait long, and who ended has let go. A damaged file can look as
    // if somebody had it, so it's not for opening one
    db.exec("COMMIT; PRAGMA busy_timeout = 60000");
    return new Project(db, space, dir, id);
  } catch (e: any) {
    db.close();
    throw e instanceof Refused
      ? e
      : new Refused(
          /not a database|malformed/.test(e.message)
            ? `${file} is damaged and can't be read (${e.message}): put back a copy`
            : `${file}: ${e.message}`,
        );
  }
}
/** A project's number. A folder that was renamed is still the project it was: the disk knows it for the same one. */
function projectAt(db: DatabaseSync, space: string, dir: string): number {
  const folder = relative(space, dir) || ".",
    { ino, birthtimeMs } = statSync(dir),
    mark = `${ino} ${birthtimeMs}`,
    all = db.prepare("SELECT id, folder, mark FROM project").all() as any[],
    known =
      all.find((p) => p.folder === folder) ??
      all.find((p) => p.mark === mark && !existsSync(path(space, p.folder)));
  if (!known)
    return Number(
      db.prepare("INSERT INTO project (folder, mark) VALUES (?, ?)").run(folder, mark)
        .lastInsertRowid,
    );
  if (known.folder !== folder || known.mark !== mark)
    db.prepare("UPDATE project SET folder = ?, mark = ? WHERE id = ?").run(folder, mark, known.id);
  return known.id;
}

/** A text file that may begin with names and values between two lines of ---: `type: interview`, `opening: [price, vet]`.
 *  `name` is what it's called, where a folder's name won't do, `due` is a date, `by` is who asked for it, and
 *  `archived: yes` puts it away. */
export function page(file: string) {
  const text = existsSync(file) ? readFileSync(file, "utf8").replaceAll("\r\n", "\n").trim() : "",
    head = text.match(/^---\n(?:([\s\S]*?)\n)??---\n?/),
    factors: Factors = {},
    lists: Lists = {};
  for (const l of (head?.[1] ?? "").split("\n")) {
    const m = l.match(/^\s*([\w -]+?)\s*:\s*(.+?)\s*$/),
      list = m?.[2].match(/^\[(.*)\]$/);
    if (list) lists[m![1]] = list[1].split(",").flatMap((v) => v.trim() || []);
    else if (m) factors[m[1]] = m[2];
  }
  const { name: title = basename(dirname(file)), archived, due, by, ...others } = factors;
  return {
    title,
    archived: archived === "yes",
    due,
    by,
    text: text.slice(head?.[0].length ?? 0).trim(),
    factors: others,
    lists,
  };
}
/** The links in what somebody wrote, with or without what they start with. */
export const links = (text: string) =>
  text
    .split(/[\s,]+/)
    .filter((s) => /^[^\s[\]]+\.[^\s[\]]+$/.test(s))
    .map((s) => (/^https?:/.test(s) ? s : `https://${s}`));
/** Has a space watch whoever these links are to, beside those it does already. */
export function follow(space: string, whom: string[]) {
  if (!whom.length) return;
  const at = path(space, "space.md"),
    was = existsSync(at) ? readFileSync(at, "utf8") : "---\n---\n",
    all = [...new Set([...(page(at).lists.watch ?? []), ...whom])];
  writeFileSync(
    at,
    was.replace(/^---\n([^]*?)---\n/, (_, head) => {
      const rest = head.replace(/^watch:.*\n/m, "");
      return `---\n${rest}watch: [${all.join(", ")}]\n---\n`;
    }),
  );
}
/** What a factor's values bring with them: factors/offer.csv, whose first column is the values of `offer` and the others
 *  what each of them has. A space's are there for its projects, and a project's own go over them. */
export type Given = Record<string, Record<string, Record<string, string>>>;
function given(dir: string): Given {
  const at = path(dir, "factors"),
    cell = (v = "") => (v && existsSync(path(at, v)) ? path(at, v) : v);
  return Object.fromEntries(
    filesIn(at, ".csv").map((f) => {
      const [[, ...names] = [], ...rows] = cells(readFileSync(path(at, f), "utf8")),
        row = (has: string[]) => Object.fromEntries(names.map((n, i) => [n, cell(has[i])]));
      return [
        basename(f, ".csv"),
        Object.fromEntries(rows.map(([value, ...has]) => [value, row(has)])),
      ];
    }),
  );
}
/** What a file of JSON holds, or nothing if there isn't one. */
export const json = <T>(file: string): T | undefined =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
/** The files in a folder that end like this, by name. None, if there's no such folder. */
export const filesIn = (dir: string, like = "") =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(like))
        .sort()
    : [];
/** A table as spreadsheets write it: a cell with a comma, a quote or a new line in it is in quotes. */
function cells(text: string) {
  const rows: string[][] = [[]];
  for (const [, quoted, plain, end] of `${text.trim()}\n`.matchAll(
    /(?:"((?:[^"]|"")*)"|([^,\r\n]*))(,|\r?\n)/g,
  )) {
    rows.at(-1)!.push((quoted?.replaceAll('""', '"') ?? plain).trim());
    if (end !== ",") rows.push([]);
  }
  return rows.filter((r) => r.some(Boolean));
}
/** What a job is: brief.md, whose first lines may name its factors or list them, the values it has a table of, and the
 *  space.md of the space it's in. */
export function job({ dir, space }: { dir: string; space: string }) {
  const { title, text: brief, factors, lists } = page(path(dir, "brief.md"));
  const own = given(dir),
    shared = dir === space ? {} : given(space),
    of = page(path(space, "space.md"));
  for (const [k, values] of Object.entries(own)) lists[k] ??= Object.keys(values);
  return {
    title,
    brief,
    about: of.text,
    /** the identity it's for: its own, or the space's */
    who: factors.identity ?? whose(of),
    factors,
    lists,
    given: Object.fromEntries(
      Object.keys({ ...shared, ...own }).map((k): [string, Given[string]] => [
        k,
        { ...shared[k], ...own[k] },
      ]),
    ),
  };
}

/** A table by its first line's names, or nothing if there isn't one. */
const table = (file: string) => {
  const [names, ...rows] = existsSync(file) ? cells(readFileSync(file, "utf8")) : [[]];
  return rows.map((r) => Object.fromEntries(names.map((n, i) => [n.trim(), r[i] ?? ""])));
};
/** The folders of what was found: its own identity's, and those of everyone it watches. */
export function finds(space: string): string[] {
  const { factors, lists } = page(path(space, "space.md")),
    mine = whose({ factors, lists }),
    from = path(space, "research");
  return [
    ...(mine ? [path(space, "..", "identities", mine)] : []),
    ...folders(from).map((d) => path(from, d)),
  ].filter((d) => existsSync(path(d, "found.json")));
}
/** What's written for a value that can't be known, so it's told from one that was missed. */
const UNKNOWN = "?";
/** The posts whose sorting left something out without saying it can't be known, to whoever sorted them. */
export function missed(space: string): string[] {
  const rows = table(path(space, "research.csv"));
  return Object.keys(rows[0] ?? {}).flatMap((k) => {
    const none = rows.filter((r) => k !== "id" && !r[k]).map((r) => r.id);
    return none.length
      ? `${k} is empty for ${none.join(", ")}: look at each again, and write ${UNKNOWN} where it can't be known`
      : [];
  });
}
/** What a space has learned from: research.csv is what others ran and what it is, results.csv how its own did, and
 *  own.csv what the videos made here are beyond what their briefs say, and factors/NAME.csv what each value means. */
export function learned(space: string): Learned {
  const { factors, lists } = page(path(space, "space.md")),
    posts = new Map<string, Omit<Research, "factors">>(),
    heard: Heard[] = [],
    /** an ad's copies, by the one that stands for them */
    first = new Map<string, string>(),
    as = (id: string) => first.get(id) ?? id;
  for (const dir of finds(space)) {
    const file = path(dir, "found.json");
    const who = page(path(dir, "identity.md")).title,
      kept = new Set(filesIn(path(dir, "posts")));
    const { posts: all, comments = [] } = JSON.parse(readFileSync(file, "utf8"));
    heard.push(...comments);
    for (const { on: _, cover: __, kept: ___, sources: ____, files, ...post } of all)
      if (post.same) first.set(post.id, post.same);
      else
        posts.set(post.id, {
          ...post,
          who,
          from: relative(path(space, ".."), dir),
          files: files?.filter((f: string) => kept.has(basename(f))),
        });
    for (const { id, url, same } of all) {
      const of = same && posts.get(same);
      if (of) (of.copies ??= []).push({ id, url });
    }
  }
  const has = (row: Record<string, string>, not: readonly string[]) =>
      Object.fromEntries(
        Object.entries(row).filter(([k, v]) => k && v && v !== UNKNOWN && !not.includes(k)),
      ),
    known: Record<string, Meaning> = {};
  for (const [k, values] of Object.entries(given(space)))
    known[k] = Object.fromEntries(
      Object.entries(values).map(([v, { means, also }]) => [
        v,
        { means: means || undefined, also: also || undefined },
      ]),
    );
  const rows = table(path(space, "research.csv")).flatMap((r) => {
    // one of an ad's copies being sorted is all of them
    const post = posts.get(as(r.id));
    if (!post?.from.includes("/research/")) return [];
    posts.delete(post.id);
    return { post, as: has(r, ["id"]) };
  });
  const { research, proposed, left, meanings } = sorted(
    rows,
    known,
    new Map(table(path(space, "picks.csv")).map((r) => [as(r.what), r.is])),
  );
  const starred = new Map<string, Liked & { not: string[] }>();
  for (const r of table(path(space, "stars.csv"))) {
    const key = `${r.kind}/${r.project}/${r.title}`,
      { who = [], not = [] } = starred.get(key) ?? {},
      others = (l: string[], is: string) => [
        ...l.filter((w) => w !== r.who),
        ...(r.is === is ? [r.who] : []),
      ];
    starred.set(key, {
      kind: r.kind as Liked["kind"],
      project: r.project,
      title: r.title,
      text: r.text,
      factors: JSON.parse(r.factors),
      of: r.of.split(" ").filter(Boolean),
      who: others(who, "yes"),
      not: others(not, "never"),
    });
  }
  const chosen = (by: "who" | "not") =>
    [...starred.values()]
      .filter((x) => x[by].length)
      .map(({ not, ...x }) => ({ ...x, who: by === "who" ? x.who : not }))
      .sort((a, b) => b.who.length - a.who.length);
  return {
    goal: factors.goal,
    watch: lists.watch ?? [],
    meanings,
    research,
    proposed,
    left,
    liked: chosen("who"),
    passed: chosen("not"),
    heard: heard.sort((a, b) => b.likes - a.likes),
    loose: [...posts.values()].map((p) => ({ ...p, factors: {} })),
    own: Object.fromEntries(table(path(space, "own.csv")).map((r) => [r.video, has(r, ["video"])])),
    results: table(path(space, "results.csv")).map((r) => ({
      name: r.name || r.video,
      video: r.video || undefined,
      ...Object.fromEntries(COUNTS.flatMap((c) => (r[c] ? [[c, +r[c].replace(/[$,]/g, "")]] : []))),
      factors: has(r, ["name", "video", ...COUNTS]),
    })),
  };
}

/** Adds a line to one of a space's own tables, which starts with the names in it. */
function write(file: string, names: string, rows: string[][]) {
  if (!existsSync(file)) writeFileSync(file, `${names}\n`);
  const quoted = (s: string) => `"${s.replaceAll('"', '""')}"`;
  appendFileSync(file, rows.map((r) => `${r.map(quoted).join(",")}\n`).join(""));
}
/** Who has read which version of a project's report, kept in the space's read.csv. It isn't in the project's own log: it's
 *  nothing that was done to it, and no agent has to know. */
export const readers = (space: string, project: string) =>
  table(path(space, "read.csv"))
    .filter((r) => r.project === project)
    .map((r) => ({ on: +r.on, who: r.who }));
export function readBy(space: string, project: string, on: number, who: string) {
  if (!readers(space, project).some((r) => r.on === on && r.who === who))
    write(path(space, "read.csv"), "project,on,who", [[project, `${on}`, who]]);
}
/** Puts what research found on the matrix, leaves it out, or puts back what was left out: posts by their ids, values as
 *  opening=price, a whole factor by its name to leave out or put back, or `all` that's still waiting. A post brings the values it's sorted by, unless somebody left those out.
 *  It's kept in picks.csv, a line for each, and the last one counts. */
export function decide(space: string, does: "add" | "leave" | "back", what: string[], who: string) {
  const { proposed, research, meanings, left } = learned(space),
    values = (l: Learned["meanings"]) =>
      Object.entries(l).flatMap(([k, vs]) => Object.keys(vs).map((v) => `${k}=${v}`)),
    waits = [...values(proposed.meanings), ...proposed.research.map((r) => r.id)],
    may = {
      add: waits,
      leave: [
        ...[...waits, ...values(meanings), ...research.map((r) => r.id)],
        ...Object.keys({ ...meanings, ...proposed.meanings }),
      ],
      back: [...values(left.meanings), ...left.research.map((r) => r.id), ...left.factors],
    }[does],
    unknown = what.find((w) => w !== "all" && !may.includes(w));
  if (unknown) throw new Refused(`${unknown} isn't waiting for an answer`);
  const said = new Set(what.includes("all") ? (does === "back" ? may : waits) : what);
  if (does === "add")
    for (const r of proposed.research)
      if (said.has(r.id))
        for (const [k, v] of Object.entries(r.factors))
          if (waits.includes(`${k}=${v}`)) said.add(`${k}=${v}`);
  // what was on it once goes back on it, and what never was waits again
  const file = path(space, "picks.csv"),
    was = new Set(table(file).flatMap((r) => (r.is === "yes" ? r.what : []))),
    is = (w: string) => (does === "add" || (does === "back" && was.has(w)) ? "yes" : "");
  if (said.size)
    write(
      file,
      "what,is,who",
      [...said].map((w) => [w, does === "leave" ? "no" : is(w), who]),
    );
}
/** Stars something, says it isn't for them, or takes either back: `idea PROJECT TITLE` or `pattern PROJECT TITLE` from a report, or `reference ID...`
 *  for posts. A pattern somebody put together is in no project, and its title is its factors: `opening=price; face=dog`. It's kept as it was, since a report is written over. */
export function star(
  space: string,
  [kind, ...what]: string[],
  is: "like" | "unlike" | "pass",
  who: string,
) {
  const { liked, passed, research, proposed, left, loose } = learned(space),
    posts = [...research, ...proposed.research, ...left.research, ...loose],
    asReference = (id: string) => {
      const r = posts.find((x) => x.id === id);
      return r && { title: id, text: r.text, factors: r.factors, of: [r.url] };
    },
    inReport = (project: string, title: string) => {
      if (!project && kind === "pattern") {
        const each = title.split("; ").map((x) => /^([^=]+)=(.+)$/.exec(x)?.slice(1) ?? []);
        if (each.some((x) => !x.length)) return;
        return { title, text: "", factors: Object.fromEntries(each), of: [] };
      }
      const file = path(space, basename(project), "report.md");
      for (const b of existsSync(file) ? pieces(report(readFileSync(file, "utf8"))) : [])
        if ((b.is === "idea" || b.is === "pattern") && b.is === kind && b.title === title)
          return { title, text: b.is === "idea" ? b.text : "", factors: b.where, of: b.of };
    },
    each = kind === "reference" ? what.map((id) => ["", id]) : [[what[0] ?? "", what[1] ?? ""]];
  const rows = each.map(([project, title]) => {
    const it =
      (kind === "reference" ? asReference(title) : inReport(project, title)) ??
      [...liked, ...passed].find(
        (x) => x.kind === kind && x.project === project && x.title === title,
      );
    if (!it) throw new Refused(`there's no ${kind} “${title}” to star`);
    const { text, factors, of } = it;
    return [
      ...[kind, project, title, text, JSON.stringify(factors), of.join(" "), who],
      { like: "yes", unlike: "no", pass: "never" }[is],
    ];
  });
  write(path(space, "stars.csv"), "kind,project,title,text,factors,of,who,is", rows);
}

// A workspace is a folder: each space is a folder in it with a space.md, and identities/ has one for each identity.
const folders = (d: string) =>
  existsSync(d)
    ? readdirSync(d, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
        .map((e) => e.name)
        .sort()
    : [];
export const spacesIn = (root: string) =>
  folders(root).filter(
    (d) => existsSync(path(root, d, "space.md")) || existsSync(path(root, d, "raea.db")),
  );
export const projectsIn = (space: string) => ({
  name: basename(space),
  ...page(path(space, "space.md")),
  projects: folders(space).flatMap((name) =>
    existsSync(path(space, name, "brief.md"))
      ? [{ name, ...page(path(space, name, "brief.md")) }]
      : [],
  ),
});
/** Each project of a space, open for as long as it's looked at. */
export function* opened(space: string): Generator<[name: string, Project]> {
  for (const { name } of projectsIn(space).projects) {
    const p = open(path(space, "raea.db"), path(space, name));
    try {
      yield [name, p];
    } finally {
      p.close();
    }
  }
}
/** What an identity can be: who work is for, or who and what is in it. */
export const KIND = ["brand", "person", "product", "place"] as const;
export type Identity = { name: string; title: string; about: string } & Record<
  string,
  string | string[]
>;
export const kindOf = (i: Identity): (typeof KIND)[number] =>
  KIND.find((k) => k === i.kind) ?? "brand";
/** Who or what something is for or goes by: a brand, a person, a product, a place. It has whatever its identity.md gives
 *  it, and a file beside that is given by its whole path. It's put on work as a factor, `identity=acme`, in any space, and
 *  it learns nothing. */
export function identity(root: string, name: string): Identity | undefined {
  const dir = path(root, "identities", name),
    file = (v: string) => (existsSync(path(dir, v)) ? path(dir, v) : v);
  if (basename(dir) !== name || !existsSync(path(dir, "identity.md"))) return;
  const { title, text, factors, lists, archived } = page(path(dir, "identity.md"));
  return {
    ...Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, file(v)])),
    ...Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.map(file)])),
    ...(archived && { archived: "yes" }),
    name,
    title,
    about: text,
  };
}
/** What raea identity found about it, as its agent wrote it down. */
export const found = (root: string, name: string) =>
  page(path(root, "identities", name, "found.md")).text;
/** Who a space is for, when one has to be said: the first of them. */
export const whose = (s: { factors: Factors; lists: Lists }) =>
  s.factors.identity ?? s.lists.identity?.[0];
export const identities = (root: string) =>
  folders(path(root, "identities")).flatMap((name) => identity(root, name) ?? []);
/** What a workspace has written down in a folder of pages: people/sam.md, with a photo beside it, or skills/captions.md,
 *  which every agent that works here is told. */
export const pages = (root: string, folder: "people" | "skills") =>
  written(root, folder).map(({ name, title, text, factors, lists, archived }) => ({
    name,
    title,
    text,
    photo: factors.photo,
    archived,
    /** a person's: what they sign in by, and whether they run the workspace */
    email: factors.email,
    role: factors.role,
    /** whether they make the workspace's own part (clouds/) */
    builds: /^(yes|true)$/i.test(factors.builds ?? ""),
    /** the spaces somebody who's a client here is for: they see what they were sent in those, and nothing else */
    spaces: lists.spaces ?? [],
    /** whether they're written to when something waits for them */
    mail: factors.mail !== "no",
  }));
export const written = (root: string, folder: string) =>
  filesIn(path(root, folder), ".md").map((f) => {
    const is = page(path(root, folder, f)),
      name = basename(f, ".md");
    return { ...is, name, title: is.title === folder ? name : is.title };
  });

export class Project {
  readonly db: DatabaseSync;
  readonly space: string;
  readonly dir: string;
  readonly id: number;
  private held = new Map<number, Source>();
  private saw = new Map<number, Seen>();
  private stamp = "";
  private logged?: { key: string; is: Edit[] };
  /** For a render: what was read stays as it was, whatever is edited meanwhile. */
  still = false;
  constructor(db: DatabaseSync, space: string, dir: string, id: number) {
    this.db = db;
    this.space = space;
    this.dir = dir;
    this.id = id;
  }
  private all = (sql: string, ...a: any[]) => this.db.prepare(sql).all(...a) as any[];
  private one = (sql: string, ...a: any[]) => this.db.prepare(sql).get(...a) as any;
  /** All of it or none of it. */
  private whole<T>(run: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const r = run();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw /readonly|disk is full|locked|disk I\/O|malformed/.test((e as Error).message)
        ? new Refused(`nothing was written: ${(e as Error).message}`)
        : e;
    }
  }
  close() {
    this.db.close();
  }

  rows = (): Row[] =>
    this.all(
      "SELECT id, path, hash, size, changed, length, fps, width, height, transcribed FROM source ORDER BY id",
    ).map((r) => ({ ...r, name: basename(r.path).replace(/\.[^.]+$/, "") }));
  /** What was done in a project, with what corrected its words, which is so for the whole space. It's only ever added to, so
   *  it's read once for as long as its last entry is the same; not in the middle of a change, which may yet not happen. */
  log = (project = this.id): Edit[] => {
    const key = this.db.isTransaction ? "" : `${project} ${sound(this.head)}`;
    if (!key || this.logged?.key !== key)
      this.logged = {
        key,
        is: sound(() =>
          this.all(
            'SELECT id, "when", "by", who, why, note, op FROM log WHERE project = ? OR project IS NULL ORDER BY id',
            project,
          ),
        ).map(({ op, why, note, ...e }) => ({
          ...e,
          ...(why && { why }),
          ...(note && { note }),
          ...sound(() => JSON.parse(op)),
        })),
      };
    return [...this.logged.is];
  };
  projects = (): { id: number; dir: string; name: string }[] =>
    this.all("SELECT id, folder FROM project ORDER BY id").map(({ id, folder }) => ({
      id,
      dir: full(this.space, folder),
      name: folder === "." ? basename(this.space) : folder,
    }));
  head = (): number => this.one("SELECT coalesce(max(id), 0) n FROM log").n;
  /** The files that have been read, by where they are in the space. */
  files = () => new Set<string>(this.all("SELECT path FROM source").map((s) => s.path));
  sources(): Map<number, Source> {
    if (this.still) return this.held;
    const stamp = JSON.stringify(this.one("SELECT count(*) sources, sum(reads) reads FROM source"));
    if (stamp === this.stamp) return this.held;
    this.held = new Map(
      this.all("SELECT id, length, level FROM source").map((s) => [
        s.id,
        {
          id: s.id,
          length: s.length,
          level: new Int8Array(s.level.buffer, s.level.byteOffset, s.level.length),
          words: [],
        },
      ]),
    );
    for (const w of this.all(
      `SELECT id, source, "from", "to", text FROM fact WHERE kind = 'word' AND NOT old ORDER BY source, "from"`,
    ))
      this.held.get(w.source)!.words.push(w);
    this.stamp = stamp;
    this.saw.clear();
    return this.held;
  }
  /** The cut of one video, or of every pick there is. */
  cut = (factors?: Factors, log = this.log()): Cut => resolve(this.sources(), log, factors);
  /** The videos with these factors. A factor is any name with any value, and there is one as soon as it's used: one the
   *  cut and the brief don't have is for the scene, which may do something with it. */
  videos = (want: Factors = {}, log = this.log()) => {
    const all = videos(log, job(this).lists);
    for (const [k, v] of Object.entries(want))
      if (k in all[0] && k !== "size" && !all.some((f) => f[k] === v))
        no(`there's no ${k}=${v}: there's ${[...new Set(all.map((f) => f[k]))].join(", ")}`);
    const is = all.filter((f) =>
      Object.entries(want).every(([k, v]) => !(k in f) || f[k] === v || k === "size"),
    );
    return [...new Map(is.map((f) => [named({ ...f, ...want }), { ...f, ...want }])).values()];
  };
  /** The sources as corrected. */
  spoken = (log = this.log()) => spoken(this.sources(), log);
  /** What was seen and heard in a source. */
  seen(id: number): Seen {
    this.sources(); // what's kept here goes when a file is read again
    if (this.saw.has(id)) return this.saw.get(id)!;
    const { blind, deaf } = this.one("SELECT blind, deaf FROM source WHERE id = ?", id),
      out: any = Object.fromEntries(Object.values(KINDS).map((k) => [k, []]));
    for (const { kind, from, to, text, data } of this.all(
      `SELECT kind, "from", "to", text, data FROM fact WHERE source = ? AND kind NOT IN ('word', 'shot') ORDER BY id`,
      id,
    )) {
      const more = JSON.parse(data),
        list = out[KINDS[kind as keyof typeof KINDS]];
      if (kind === "person") for (const at of more.path) list.push({ ...at, id: +text });
      else list.push({ from, to, [kind === "voice" ? "who" : "name"]: text, ...more });
    }
    out.people.sort((a: any, b: any) => a.at - b.at);
    this.saw.set(id, { ...out, ...(blind && { blind }), ...(deaf && { deaf }) });
    return this.saw.get(id)!;
  }
  /** Whose voice is on a word, as A or B, where it's known. */
  voice = (id: number) => {
    const { voices } = this.seen(id);
    return (w: { from: number; to: number }) =>
      voices.find((v) => v.to > (w.from + w.to) / 2 && v.from <= (w.from + w.to) / 2)?.who;
  };
  file = (id: number) =>
    full(this.space, this.one("SELECT path FROM source WHERE id = ?", id).path);

  /** Reads a file into the library. The same file moved is the same source; a word read again keeps its number. */
  async add(given: string, options: { words?: string; shots?: boolean } = {}) {
    const at = full(given),
      before = (hash: string) =>
        this.one("SELECT id, transcribed FROM source WHERE hash = ?", hash),
      had = (hash: string) => {
        const s = before(hash);
        return s?.transcribed ? this.sources().get(s.id)!.words : undefined;
      },
      where = relative(this.space, at),
      moved = await this.moved(at, where, options);
    if (moved) return moved;
    const r = await readFile(at, { ...options, had }),
      changed = statSync(at).mtimeMs;
    return this.whole(() => {
      const same = this.one("SELECT id, path FROM source WHERE hash = ?", r.hash),
        here = this.one("SELECT id FROM source WHERE path = ? AND hash <> ?", where, r.hash);
      let id: number = same?.id,
        how = same ? (same.path === where ? "read again" : `moved from ${same.path}`) : "added";
      if (same)
        this.db
          .prepare(
            "UPDATE source SET path = ?, size = ?, changed = ?, transcribed = max(transcribed, ?), reads = reads + 1 WHERE id = ?",
          )
          .run(where, r.size, changed, +r.transcribed, id);
      else
        id = Number(
          this.db
            .prepare(
              "INSERT INTO source (path, hash, size, changed, length, fps, width, height, transcribed, level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .run(
              where,
              r.hash,
              r.size,
              changed,
              r.length,
              r.fps,
              r.width,
              r.height,
              +r.transcribed,
              r.level,
            ).lastInsertRowid,
        );
      if (here)
        how += `; s${here.id} was another file at this path, and what used it still means that one`;
      const put = this.db.prepare(
        'INSERT INTO fact (id, source, kind, "from", "to", text) VALUES (?, ?, ?, ?, ?, ?)',
      );
      let word = this.last("= 'word'");
      if (r.transcribed) {
        const was = this.all(
            `SELECT id, "from", "to", text, old FROM fact WHERE source = ? AND kind = 'word' ORDER BY "from"`,
            id,
          ),
          used = new Set<number>(),
          keep = this.db.prepare(
            'UPDATE fact SET "from" = ?, "to" = ?, text = ?, old = 0 WHERE id = ?',
          );
        this.db.prepare("UPDATE fact SET old = 1 WHERE source = ? AND kind = 'word'").run(id);
        for (const w of r.words) {
          let best: any,
            most = 0;
          for (const o of was) {
            if (used.has(o.id)) continue;
            const over =
              (Math.min(o.to, w.to) - Math.max(o.from, w.from)) /
                Math.max(o.to - o.from, w.to - w.from) +
              (o.text === w.text ? 0.2 : 0);
            if (over > most && over >= 0.5) {
              best = o;
              most = over;
            }
          }
          if (best) {
            used.add(best.id);
            keep.run(w.from, w.to, w.text, best.id);
          } else put.run(++word, id, "word", w.from, w.to, w.text);
        }
      }
      if (r.looked && !(same && r.seen.blind))
        this.told(id, "blind", r.seen.blind, eyes(r.shots, r.seen));
      if (!(same && r.heard.deaf)) this.told(id, "deaf", r.heard.deaf, ears(r.heard));
      return {
        id,
        how,
        words: r.words.length,
        fixed: r.fixed,
        transcribed: r.transcribed,
        shots: r.shots.length,
        people: r.seen.people.length,
        blind: r.seen.blind,
        hears: r.hears,
        deaf: r.heard.deaf,
        voices: new Set(r.heard.voices.map((v) => v.who)).size,
        seconds: r.length / RATE,
      };
    });
  }

  /** A file that's only somewhere else now, and was read well the first time, isn't read again. */
  private async moved(at: string, where: string, options: { words?: string }) {
    if (!existsSync(at) || options.words || existsSync(at.replace(/\.[^.]+$/, ".words.json")))
      return;
    const { size, mtimeMs } = statSync(at),
      like = this.all(
        "SELECT id, path, hash, length FROM source WHERE size = ? AND path <> ? AND transcribed AND blind IS NULL AND deaf IS NULL",
        size,
        where,
      );
    if (!like.length || this.one("SELECT id FROM source WHERE path = ?", where)) return;
    const hash = await hashOf(at),
      same = like.find((s) => s.hash === hash);
    if (!same) return;
    const seen = this.seen(same.id);
    this.db
      .prepare("UPDATE source SET path = ?, changed = ?, reads = reads + 1 WHERE id = ?")
      .run(where, mtimeMs, same.id);
    return {
      id: same.id as number,
      how: `moved from ${same.path}`,
      words: this.sources().get(same.id)!.words.length,
      fixed: [],
      transcribed: true,
      shots: this.one("SELECT count(*) n FROM fact WHERE source = ? AND kind = 'shot'", same.id).n,
      people: seen.people.length,
      blind: undefined,
      hears: true,
      deaf: undefined,
      voices: new Set(seen.voices.map((v) => v.who)).size,
      seconds: same.length / RATE,
    };
  }

  /** Words are numbered 1, 2, 3 through the whole space, as people type them; everything else is far above. */
  private last = (kind: string): number =>
    this.one(`SELECT coalesce(max(id), 0) n FROM fact WHERE kind ${kind}`).n;
  /** Puts what was seen or heard in a source in place of what was there, or why it couldn't be. */
  private told(id: number, not: "blind" | "deaf", why: string | undefined, facts: Fact[]) {
    this.db.prepare(`UPDATE source SET ${not} = ? WHERE id = ?`).run(why ?? null, id);
    for (const kind of not === "blind" ? EYES : EARS)
      this.db.prepare("DELETE FROM fact WHERE source = ? AND kind = ?").run(id, kind);
    const put = this.db.prepare(
      'INSERT INTO fact (id, source, kind, "from", "to", text, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    let n = Math.max(1e9, this.last("<> 'word'"));
    for (const f of facts) put.run(++n, id, f.kind, f.from, f.to, f.text, JSON.stringify(f.data));
  }

  /** Words by number ("212", "212-240", "212,215-217"), or a stretch of a source by its own seconds ("s2:1.5-4"). */
  ranges(ids: string, how: typeof around = around) {
    const sources = this.spoken(),
      out: ({ source: number; from: number; to: number } & { words?: [number, number] })[] = [];
    for (const piece of ids.split(",").map((s) => s.trim())) {
      const picked = piece.match(/^p(\d+)$/),
        span = piece.match(/^s(\d+):(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/),
        run = piece.match(/^(\d+)(?:-(\d+))?$/);
      if (picked) {
        const k =
          this.cut().picks.find((q) => q.id === +picked[1]) ?? no(`there's no pick ${piece}`);
        out.push({ source: k.source, from: k.from, to: k.to });
      } else if (span) {
        const s = sources.get(+span[1]) ?? no(`there's no source s${span[1]}`),
          from = Math.round(+span[2] * RATE),
          to = Math.round(+span[3] * RATE);
        if (to <= from) no(`${piece} ends before it starts`);
        if (to > s.length + RATE / 100)
          no(`${piece} runs past the end of s${s.id}, which is ${seconds(s.length)} s long`);
        out.push({ source: s.id, from, to: Math.min(to, s.length) });
      } else if (run) {
        const [a, b] = [+run[1], +(run[2] ?? run[1])].map((id) => {
          for (const s of sources.values()) {
            const i = s.words.findIndex((w) => w.id === id);
            if (i >= 0) return { s, i };
          }
          const f = this.one("SELECT text, old FROM fact WHERE id = ? AND kind = 'word'", id);
          return no(
            f?.old
              ? `word ${id} ("${f.text}") went when its source was read again: see raea find`
              : `there's no word ${id}: see raea find`,
          );
        });
        if (b.s.id < a.s.id || (a.s === b.s && b.i < a.i)) no(`${piece} is backwards`);
        for (const s of [...sources.values()].filter(
          (s) => s.id >= a.s.id && s.id <= b.s.id && s.words.length,
        )) {
          const i = s === a.s ? a.i : 0,
            j = s === b.s ? b.i : s.words.length - 1;
          out.push({ ...how(s, i, j), words: [i, j] });
        }
      } else out.push(...this.named(piece));
    }
    return out;
  }

  /** Wherever a model found something by this name: "dog", "park". */
  private named(name: string) {
    const all = this.rows().flatMap((r) =>
      Object.values(this.seen(r.id))
        .filter(Array.isArray)
        .flat()
        .filter((t: any) => t.name && t.to)
        .map((t: any) => ({
          source: r.id,
          from: t.from,
          to: t.to,
          name: `${t.name}`.toLowerCase(),
        })),
    );
    const out = all.filter((t) => t.name === name.toLowerCase()).map(({ name: _, ...r }) => r);
    return out.length
      ? out
      : no(
          `"${name}" isn't words like 212-240, a stretch like s2:1.5-4, a pick like p7, or something raea find shows`,
        );
  }

  /** Adds edits, with whatever the automations make of them, all together or not at all. */
  async edit(
    by: By,
    make: (cut: Cut, log: Edit[]) => Op[],
  ): Promise<{ ids: number[]; before: Cut; after: Cut; failed: Ran[] }> {
    for (let tries = 0; ; tries++) {
      const head = this.head(),
        log = this.log(),
        before = this.cut(undefined, log),
        ops = make(before, log),
        back = ops.some((o) => o.op === "back");
      if (!ops.length) no("that changes nothing");
      if (
        by.note !== undefined &&
        ![...those(log, "note"), ...those(log, "ask")].some((e) => e.id === by.note)
      )
        no(`there's no note ${by.note}`);
      const mine: Edit[] = ops.map(
          (op, i) =>
            ({
              ...op,
              ...(ops.length > 1 && { with: head + 1 }),
              id: head + 1 + i,
              by: by.by,
              who: by.who,
              ...(by.why && { why: by.why }),
              ...(by.note && { note: by.note }),
            }) as Edit,
        ),
        quiet = ops.every((o) => QUIET.includes(o.op));
      if (by.by === "agent" && by.note === undefined) this.mind(log, mine);
      const next = [...log, ...mine],
        settled =
          (quiet && !ops.some((o) => ["use", "say"].includes(o.op))) || back
            ? { rows: [], ran: [] }
            : await this.automate(next),
        all = [...next, ...settled.rows];
      for (const o of ops) {
        const r = o.op === "use" && settled.ran.find((x) => x.name === usedAs(o));
        if (r && r.error) no(`${r.name} can't be turned on: ${r.error}`);
      }
      const after = resolve(this.sources(), all);
      const unsaid = ops.every(
        (o) => o.op === "undo" && QUIET.includes(log.find((e) => e.id === o.edit)!.op),
      );
      if (
        !quiet &&
        !unsaid &&
        !back &&
        same(before, after) &&
        same(resolve(this.sources(), next), before) &&
        // it can change some videos and not what they share
        this.videos({}, next)
          .flatMap((f) => [
            f,
            ...ops.flatMap((o) => ("for" in o && o.for ? [{ ...f, ...o.for }] : [])),
          ])
          .every((f) => same(this.cut(f, log), this.cut(f, all)))
      )
        no("that changes nothing: it's how the cut already is");
      const done = this.whole(() => {
        if (this.head() !== head) return false; // someone else's edit came first: make this one again on top of it
        const put = this.db.prepare(
            `INSERT INTO log (id, project, "when", "by", who, why, note, op) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ'), ?, ?, ?, ?, ?)`,
          ),
          // a word put right is right for every project in the space
          everyones = (op: Op) =>
            op.op === "say" ||
            (op.op === "undo" && log.find((e) => e.id === op.edit)?.op === "say");
        for (const { id, by, who, why, note, ...op } of [...mine, ...settled.rows])
          put.run(
            id,
            everyones(op as Op) ? null : this.id,
            by,
            who,
            why ?? null,
            note ?? null,
            JSON.stringify(op),
          );
        const ran = this.db.prepare(
          "INSERT INTO run (project, name, code, head, error) VALUES (?, ?, ?, ?, ?) ON CONFLICT (project, name) DO UPDATE SET code = excluded.code, head = excluded.head, error = excluded.error",
        );
        for (const r of settled.ran) ran.run(this.id, r.name, r.code, head, r.error ?? null);
        return true;
      });
      if (done)
        return {
          ids: mine.map((e) => e.id),
          before,
          after,
          failed: settled.ran.filter((r) => r.error),
        };
      if (tries > 200) throw new Error("other edits keep coming first");
    }
  }
  /** What a person decided stays, unless a person has asked for it to change. */
  private mind(log: Edit[], mine: Edit[]) {
    const on = standing(log),
      theirs = log.filter((p) => p.by === "person" && on.has(p.id));
    for (const e of mine) {
      let against: Edit | undefined;
      if (e.op === "undo") against = theirs.find((p) => p.id === e.edit);
      else if (e.op === "drop") against = theirs.find((p) => p.id === e.pick);
      else if (e.op === "back") against = theirs.find((p) => p.id > e.to && !PASSED.includes(p.op));
      else if (e.op === "remove" || e.op === "restore")
        against = those(theirs, e.op === "remove" ? "restore" : "remove", on).findLast(
          (p) => p.source === e.source && p.from < e.to && p.to > e.from,
        );
      if (against)
        no(
          `${against.who} decided that in edit ${against.id}${against.why ? ` ("${against.why}")` : ""}. Change it only for a note: --note N`,
        );
    }
  }

  /** Runs what's turned on, in order. Each sees the cut as people, agents and the ones before it left it, never its own
   *  last answer, so running it again gives the same. One that fails keeps the answer it had. */
  private async automate(log: Edit[]) {
    const rows: Edit[] = [],
      ran: Ran[] = [],
      uses = resolve(this.sources(), log).uses;
    let id = log.at(-1)!.id;
    for (const [i, use] of uses.entries()) {
      const now = [...log, ...rows],
        cut = resolve(this.sources(), now, use.for, i),
        got = await runAutomation(this.dir, use, this.view(cut)),
        r: Ran = { name: use.who, code: got.code, error: got.error };
      ran.push(r);
      if (got.error) continue;
      let want: (Op & { why?: string })[] = [];
      try {
        want = got.rows.flatMap((row) =>
          this.meant(cut, row).map((o) => ({ ...o, ...(use.for && { for: use.for }) })),
        );
      } catch (e: any) {
        r.error = e.message;
        continue;
      }
      const trial = resolve(
          this.sources(),
          [
            ...now.filter((e) => e.who !== use.who || e.by !== "automation"),
            ...want.map(
              (o, k) => ({ ...o, id: id + 1 + k, by: "automation", who: use.who }) as Edit,
            ),
          ],
          use.for,
          i + 1,
        ),
        emptied = cut.parts.find(
          ({ pick }) =>
            !got.rows.some((r) => r?.shot === pick) && !trial.parts.some((q) => q.pick === pick),
        );
      if (emptied) {
        r.error = `it would leave nothing of pick ${emptied.pick}`;
        continue;
      }
      const on = standing(now),
        key = (o: any) => `${o.op} ${o.source} ${o.from} ${o.to} ${o.pick ?? ""}`,
        had = new Map(
          now
            .filter(
              (e) => e.by === "automation" && e.who === use.who && on.has(e.id) && e.op !== "undo",
            )
            .map((e) => [key(e), e]),
        ),
        wanted = new Map(want.map((o) => [key(o), o]));
      for (const [k, e] of had)
        if (!wanted.has(k))
          rows.push({ id: ++id, by: "automation", who: use.who, op: "undo", edit: e.id });
      for (const [k, o] of wanted)
        if (!had.has(k)) rows.push({ ...o, id: ++id, by: "automation", who: use.who } as Edit);
    }
    // one turned off takes its answers with it
    const on = standing([...log, ...rows]);
    for (const e of log)
      if (
        e.by === "automation" &&
        e.op !== "undo" &&
        on.has(e.id) &&
        !uses.some((u) => u.who === e.who)
      )
        rows.push({ id: ++id, by: "automation", who: e.who, op: "undo", edit: e.id });
    return { rows, ran };
  }
  /** What an automation is shown: the words said, in the order they're said, and the pauses between them. */
  view(cut: Cut): View {
    const words = cut.words.filter(plays),
      gaps: View["gaps"] = [],
      talks = new Set(words.map((w) => w.pick));
    words.forEach((w, i) => {
      const n = words[i + 1];
      if (!n || n.from <= w.to) return;
      const between = cut.parts.filter((p) => p.start < n.from && end(p) > w.to);
      if (between.every((p) => talks.has(p.pick)))
        gaps.push({
          from: w.to / RATE,
          to: n.from / RATE,
          after: w.id,
          before: n.id,
          quiet: between
            .flatMap((p) => {
              const s = this.sources().get(p.source)!,
                a = p.from + Math.max(0, w.to - p.start),
                b = Math.min(p.to, p.from + n.from - p.start);
              return quiet(s.level, a, b).map(([x, y]) => [
                (x - p.from + p.start) / RATE,
                (y - p.from + p.start) / RATE,
              ]);
            })
            // what's quiet on both sides of a cut is one quiet
            .reduce<{ from: number; to: number }[]>((l, [from, to]) => {
              if (l.length && from - l.at(-1)!.to < 0.001) l.at(-1)!.to = to;
              else l.push({ from, to });
              return l;
            }, []),
        });
    });
    const shots = cut.picks.flatMap(({ id: pick, source }) => {
      const parts = cut.parts.filter((p) => p.pick === pick);
      if (!parts.length) return [];
      return { pick, source, from: parts[0].start / RATE, to: end(parts.at(-1)!) / RATE };
    });
    // what was seen and heard in the footage, where the cut shows it
    const spoken = this.spoken(),
      voices = new Map(
        [...new Set(words.map((w) => w.source))].flatMap((s) => {
          const by = this.voice(s);
          return spoken.get(s)!.words.map((w) => [w.id, by(w)] as const);
        }),
      ),
      shown = cut.parts.map((p) => ({
        p,
        seen: this.seen(p.source),
        on: { pick: p.pick, source: p.source },
      })),
      when = (p: (typeof cut.parts)[number], at: number) => (p.start + at - p.from) / RATE;
    const held = <T extends { from: number; to: number }>(kind: (s: Seen) => T[]) =>
      shown.flatMap(({ p, seen, on }) =>
        kind(seen)
          .filter((t) => t.from < p.to && t.to > p.from)
          .map((t) => ({
            ...t,
            ...on,
            from: when(p, Math.max(t.from, p.from)),
            to: when(p, Math.min(t.to, p.to)),
          })),
      );
    const people = shown.flatMap(({ p, seen, on }) =>
      seen.people
        .filter((q) => q.at >= p.from && q.at < p.to)
        .map(({ at, ...q }) => ({ ...q, ...on, from: when(p, at) })),
    );
    return {
      people,
      things: held((s) => s.things),
      writing: held((s) => s.writing),
      places: held((s) => s.places),
      sounds: held((s) => s.sounds),
      words: words.map(({ heard: _, ...w }) => ({
        ...w,
        voice: voices.get(w.id),
        from: w.from / RATE,
        to: w.to / RATE,
      })),
      gaps,
      shots,
    };
  }
  private meant(cut: Cut, row: any): (Op & { why?: string })[] {
    const why = typeof row?.why === "string" ? { why: row.why } : {},
      remove = (source: number, from: number, to: number, pick: number) =>
        ({ op: "remove", source, from, to, pick, ...why }) as const;
    if (Array.isArray(row?.words) && row.words.length)
      return row.words.map((id: any) => {
        const said =
            cut.words.find((w) => w.id === id) ??
            no(`it asked to remove word ${id}, which isn't in the cut`),
          s = this.spoken().get(said.source)!,
          i = s.words.findIndex((w) => w.id === id);
        return { op: "remove", ...without(s, i, i), ...why };
      });
    if (Number.isFinite(row?.remark) && typeof row.what === "string") return [];
    if (Number.isFinite(row?.shot)) {
      const parts = cut.parts.filter((p) => p.pick === row.shot);
      if (!parts.length) no(`it asked to remove shot ${row.shot}, which isn't in the cut`);
      return parts.map((p) => remove(p.source, p.from, p.to, p.pick));
    }
    if (row?.gap && Number.isFinite(row.gap.from) && Number.isFinite(row.gap.to)) {
      const leave = Number.isFinite(row.leave) && row.leave >= 0 ? row.leave : 0,
        a = Math.round((row.gap.from + leave / 2) * RATE),
        b = Math.round((row.gap.to - leave / 2) * RATE);
      if (cut.words.some((w) => plays(w) && w.from < b - 1 && w.to > a + 1))
        no("it asked to remove a pause that has words in it");
      return cut.parts.flatMap((p) => {
        const x = Math.max(a, p.start),
          y = Math.min(b, end(p)),
          at = p.from - p.start;
        return y > x ? remove(p.source, at + x, at + y, p.pick) : [];
      });
    }
    return no(
      `it returned ${JSON.stringify(row)?.slice(0, 80)}, not what remove() or remark() makes`,
    );
  }
  /** An undone automation's edit is what a person or an agent wants back, which it mustn't take out again. */
  undoing(log: Edit[], id?: number | string): Op[] {
    const on = standing(log);
    if (typeof id === "string") {
      const all = those(log, "use", on).filter((x) => [x.name, usedAs(x)].includes(id));
      return all.length ? all.map((x) => ({ op: "undo", edit: x.id })) : no(`${id} isn't on`);
    }
    const e =
      id === undefined
        ? log.findLast((x) => x.by !== "automation" && on.has(x.id) && !PASSED.includes(x.op))
        : log.find((x) => x.id === id);
    if (!e) return no(id === undefined ? "there's nothing to undo" : `there's no edit ${id}`);
    if (!on.has(e.id)) no(`edit ${e.id} is already undone`);
    if (e.by === "automation") {
      if (e.op !== "remove") return no(`edit ${e.id} is ${e.who}'s own`);
      const { source, from, to, pick } = e;
      return [{ op: "restore", source, from, to, pick, for: e.for }];
    }
    // the last is all that one command did
    return (
      id === undefined && e.with ? log.filter((x) => x.with === e.with && on.has(x.id)) : [e]
    ).map((x) => ({ op: "undo", edit: x.id }));
  }

  /** What's wrong with the project as it is, before anything is drawn. */
  async check(want?: Factors): Promise<Finding[]> {
    const out: Finding[] = [],
      say = (level: Finding["level"], what: string, at?: number) => {
        if (!out.some((f) => f.what === what)) out.push({ level, what, at });
      },
      whole = this.one("PRAGMA integrity_check").integrity_check;
    if (whole !== "ok") say("broken", `raea.db is damaged: ${whole}`);
    const log = this.log(),
      on = standing(log),
      all = this.videos(want, log);
    for (const f of all)
      await this.look(this.cut(f, log), (level, what, at) =>
        say(level, all.length > 1 && at !== undefined ? `${what} [${named(f)}]` : what, at),
      );
    for (const name of new Set(all.map((f) => ({ ...job(this).factors, ...f }).identity)))
      if (name && !identity(dirname(this.space), name))
        say(
          "look",
          `there's no identity ${name}: it would be identities/${name}/identity.md, beside the space`,
        );
    for (const n of those(log, "note", on))
      if (!answers(log, n.id, on).length)
        say("look", `note ${n.id} from ${n.who} isn't answered: "${n.text}"`);
    return out;
  }
  private async look(cut: Cut, say: (level: Finding["level"], what: string, at?: number) => void) {
    const rows = new Map(this.rows().map((r) => [r.id, r]));
    for (const id of new Set([...cut.parts, ...cut.pictures].map((p) => p.source))) {
      const r = rows.get(id)!,
        file = this.file(id);
      if (!existsSync(file)) {
        say("broken", `s${id}'s file is gone from ${r.path}: raea add it from where it is now`);
        continue;
      }
      const s = statSync(file);
      if (s.size !== r.size || (s.mtimeMs !== r.changed && (await hashOf(file)) !== r.hash))
        say(
          "broken",
          `${r.path} is another file than the one s${id} was read from: put the old one back, or raea add the new one and keep from it`,
        );
      if (!r.transcribed)
        say("look", `s${id} (${r.name}) has no transcript, so nothing can follow its words`);
    }
    for (const w of cut.words)
      if (w.heard > 0.15 && w.heard < 0.85)
        say(
          "look",
          `"${w.text}" (${w.id}) is cut off: ${Math.round(w.heard * 100)}% of it plays`,
          w.from,
        );
    for (const f of this.all(`SELECT source, "from" at FROM fact WHERE kind = 'shot'`))
      for (const p of cut.parts)
        if (p.source === f.source && f.at > p.from && f.at < p.to) {
          const near = Math.min(f.at - p.from, p.to - f.at);
          if (near < RATE / 5)
            say(
              "look",
              `a flash of another shot: s${p.source} already cuts ${Math.round((near * 1000) / RATE)} ms from this edit`,
              p.start + f.at - p.from,
            );
        }
    // a cut belongs in a pause: one as loud as the talk beside it goes through a word, or through someone else's
    for (const p of cut.parts) {
      const { level, length } = this.sources().get(p.source)!,
        all = level.slice(p.from / 240, p.to / 240).sort(),
        loud = all[Math.floor(all.length * 0.8)],
        near = (at: number) =>
          Math.min(
            ...level.subarray(Math.max(0, Math.round(at / 240) - 2), Math.round(at / 240) + 2),
          );
      // the nearest moment that is quiet, if there's one, and what puts the cut there
      const better = (at: number, what: string) => {
        const i = Math.round(at / 240);
        for (let d = 1; d < 120; d++)
          for (const j of [i - d, i + d])
            if (j > 0 && j < level.length && level[j] < loud - 12) {
              const k = cut.picks.find((q) => q.id === p.pick)!,
                t = seconds;
              return `. The nearest quiet is at ${t(j * 240)}${(what === "starts" ? k.from : k.to) === at ? ` (raea replace p${k.id} s${k.source}:${what === "starts" ? `${t(j * 240)}-${t(k.to)}` : `${t(k.from)}-${t(j * 240)}`})` : ""}`;
            }
        return ", and nowhere near is quiet";
      };
      for (const [at, then, what] of [
        [p.from, p.start, "starts"],
        [p.to, end(p), "ends"],
      ] as const)
        if (
          at > 0 &&
          at < length &&
          loud > -45 &&
          near(at) > loud - 12 &&
          !cut.parts.some(
            (q) => q.source === p.source && (what === "starts" ? q.to : q.from) === at,
          )
        )
          say(
            "look",
            `s${p.source} ${what} in the middle of a sound, at ${seconds(at)}: a word, or someone talking over it, is cut through${better(at, what)}`,
            then,
          );
    }
    for (const p of cut.parts)
      if (p.to - p.from < RATE / 10)
        say(
          "look",
          `only ${Math.round(((p.to - p.from) * 1000) / RATE)} ms of s${p.source} plays here`,
          p.start,
        );
    for (const u of cut.uses) {
      const r = this.one(
          "SELECT code, error FROM run WHERE project = ? AND name = ?",
          this.id,
          u.who,
        ),
        now = await runAutomation(this.dir, u, this.view(cut));
      for (const row of now.rows)
        if (Number.isFinite(row?.remark) && typeof row.what === "string")
          say("look", `${row.what} (${u.name})`, Math.round(row.remark * RATE));
      if (r?.error || now.error)
        say(
          "look",
          `the automation ${u.name} failed and its last answer was kept: ${now.error ?? r.error}`,
        );
      else if (r && now.code !== r.code)
        say(
          "look",
          `the automation ${u.name} has changed since it ran: raea use ${u.name} runs it again`,
        );
    }
    for (const k of cut.picks)
      if (!k.gone && k.over && !spans(cut.parts, k.over).length)
        say("look", `p${k.id} was to be shown over something that isn't in the cut any more`);
  }

  /** How a moment came to be: what's seen and heard, from where, and every edit that shaped it. */
  why(at: number, factors?: Factors) {
    const cut = this.cut(factors),
      log = this.log(),
      on = standing(log),
      here = sourceAt(cut, at);
    if (!here) return undefined;
    const { part } = here,
      near = RATE / 2,
      seen = sourceAt(cut, at, cut.pictures),
      line = new Set(
        [part.pick, seen?.part.pick].flatMap((id) => (id === undefined ? [] : lineage(cut, id))),
      );
    const edits = log.filter(
      (e) =>
        on.has(e.id) &&
        (line.has(e.id) ||
          ("pick" in e && !["remove", "restore", "note"].includes(e.op) && line.has(e.pick!)) ||
          ((e.op === "remove" || e.op === "restore") &&
            e.source === part.source &&
            (Math.abs(e.to - part.from) < near ||
              Math.abs(e.from - part.to) < near ||
              (e.op === "restore" && e.from <= here.at && e.to > here.at)))),
    );
    return { ...here, seen, word: cut.words.find((w) => w.from <= at && w.to > at), edits };
  }
  /** The files a scene is made of, as they are now, and only those in the project. */
  kept = (names: string[]): Files =>
    Object.fromEntries(
      names.flatMap((n) => {
        const at = projectFile(this.dir, n);
        return at ? [[relative(real(this.dir), at), readFileSync(at, "utf8")]] : [];
      }),
    );
}
type Fact = { kind: string; from: number; to: number; text: string; data: object };
const EYES = ["shot", "person", "thing", "writing", "place"],
  EARS = ["voice", "sound"];
const facts = (kind: string, list: any[]): Fact[] =>
  list.map(({ from, to, name, ...data }) => ({ kind, from, to, text: name, data }));
/** What was seen, as facts. A person is one, however long they're followed: where they are is their path. */
export function eyes(shots: number[], seen: Omit<Seen, "voices" | "sounds">): Fact[] {
  const people = new Map<number, any[]>();
  for (const { id, ...at } of seen.people) people.set(id, [...(people.get(id) ?? []), at]);
  return [
    ...shots.map((s) => ({ kind: "shot", from: s, to: s, text: "", data: {} })),
    ...[...people].map(([id, path]) => ({
      kind: "person",
      from: path[0].at,
      to: path.at(-1).at,
      text: `${id}`,
      data: { path },
    })),
    ...facts("thing", seen.things),
    ...facts("writing", seen.writing),
    ...facts("place", seen.places),
  ];
}
const ears = ({ voices, sounds }: Pick<Seen, "voices" | "sounds">): Fact[] => [
  ...facts(
    "voice",
    voices.map(({ who, ...v }) => ({ ...v, name: who })),
  ),
  ...facts("sound", sounds),
];
const same = (a: Cut, b: Cut) =>
  playing(a) === playing(b) &&
  JSON.stringify(a.picks.map((p) => p.for)) === JSON.stringify(b.picks.map((p) => p.for));
/** A pick, and those it was split from. */
export function lineage(cut: Cut, id: number) {
  const out: number[] = [];
  for (let p = cut.picks.find((q) => q.id === id); p; p = cut.picks.find((q) => q.id === p!.parent))
    out.push(p.id);
  return out;
}
/** What was done about a note: edits made for it, or words. */
export const answers = (log: Edit[], note: number, on = standing(log)) =>
  log.filter((e) => e.note === note && on.has(e.id));

/** The film in a project's folder that was changed last, and when that was. */
export const filmIn = (dir: string) =>
  readdirSync(dir)
    .filter(
      (f) => f.endsWith(".tsx") && /export default film\(/.test(readFileSync(path(dir, f), "utf8")),
    )
    .map((file) => ({ file, at: statSync(path(dir, file)).mtimeMs }))
    .sort((a, b) => b.at - a.at)
    .at(0);
