// A form's answers, as the brief they make. The page that shows a form, a day that comes round and another app's task all
// end up here, so a project is the same however it was asked for.
export type Question = {
  name: string;
  /** some words, a line, one of a few, files, briefs there are already, a day, or accounts for the space to watch */
  kind: "long" | "short" | "one" | "files" | "briefs" | "date" | "accounts";
  of: string[];
  needed: boolean;
  /** what it is when nobody says */
  usual?: string;
  says?: string;
};
/** What's asked where a workspace hasn't said what it makes. */
export const ANYTHING: Question[] = [
  {
    name: "What should raea make?",
    kind: "long",
    of: [],
    needed: true,
    says: "Who it’s for, what it should say, and how it should feel",
  },
  { name: "Footage", kind: "files", of: [], needed: false },
  { name: "Size", kind: "one", of: ["9:16", "4:5", "1:1", "16:9"], needed: false },
  { name: "Due", kind: "date", of: [], needed: false },
];
/** A shape, as the size it's made in. */
export const SIZES: Record<string, string> = {
  "9:16": "1080x1920",
  "4:5": "1080x1350",
  "1:1": "1080x1080",
  "16:9": "1920x1080",
};
export type Filled = {
  product?: string;
  name?: string;
  /** each question's answer, by its name */
  said: Record<string, string>;
  /** what its videos differ in, and each value of it */
  differs?: Record<string, string[]>;
  identity?: string;
  /** files that are in the space, or soon will be, and links to more */
  files?: string[];
  links?: string[];
  /** projects whose briefs it's to go by */
  briefs?: string[];
};
/** One line, that can't be taken for more than one or for a list. */
const line = (s: string) =>
    s
      .replace(/[\s[\]]+/g, " ")
      .trim()
      .slice(0, 500),
  /** what a question's answer is called on the matrix, where it can be one */
  factor = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^\p{L}\p{N} -]/gu, "")
      .trim();

/** The first question that has to be answered, and isn't. */
export const lacks = (form: Question[], f: Filled) =>
  form.find(
    (q) =>
      q.needed &&
      (q.kind === "files"
        ? !f.files?.length && !f.links?.length
        : q.kind === "briefs"
          ? !f.briefs?.length
          : !f.said[q.name]?.trim()),
  );
export function brief(form: Question[], f: Filled, more: Record<string, string | undefined> = {}) {
  const [main, ...rest] = form,
    text = (f.said[main.name] ?? "").trim(),
    title =
      line(f.name ?? "") ||
      line(text)
        .split(" ")
        .slice(0, 4)
        .join(" ")
        .replace(/[.,:]+$/, "") ||
      "New project",
    head: Record<string, string | undefined> = {
      name: title,
      product: f.product,
      identity: f.identity && line(f.identity),
    },
    body = [text];
  for (const q of rest) {
    const a = (f.said[q.name] ?? q.usual ?? "").trim();
    if (!a || q.kind === "files" || q.kind === "briefs") continue;
    if (q.kind === "date" && /^due/i.test(q.name)) head.due = line(a);
    else if (q.kind === "one" && q.of.includes(a)) {
      if (SIZES[a]) head.size = SIZES[a];
      else head[factor(q.name)] = line(a);
    } else body.push(`${q.name.replace(/[?:]$/, "")}: ${a}`);
  }
  for (const [name, values] of Object.entries(f.differs ?? {})) {
    const l = values.map((v) => line(v.replaceAll(",", " "))).filter(Boolean);
    if (factor(name) && l.length) head[factor(name)] = l.length > 1 ? `[${l.join(", ")}]` : l[0];
  }
  if (f.briefs?.length)
    body.push(
      `Go by these briefs too: ${f.briefs.map((b) => `../${line(b)}/brief.md`).join(", ")}.`,
    );
  if (f.files?.length) body.push(`Use this: ${f.files.join(", ")}.`);
  const lines = Object.entries({ ...head, ...more }).flatMap(([k, v]) => (v ? [`${k}: ${v}`] : []));
  return {
    title,
    text: `---\n${lines.join("\n")}\n---\n${body.filter(Boolean).join("\n\n")}\n`,
  };
}
/** A brief as it's shown: what's asked for, which is its first sentence, what to do about it, and the rest. */
export function asked(text: string) {
  const [first = "", ...after] = text.trim().split(/\n\s*\n/),
    plain = first.replace(/^#+ .*\n?/, "").trim(),
    [, head = plain, more = ""] = /^([^]{12,150}?[.?!])(?:\s+([^]*))?$/.exec(plain) ?? [];
  // one that doesn't say it in a sentence is only read whole
  if (head.length > 150) return { head: "", more: "", rest: text.trim() };
  const long = more.length > 200;
  return {
    head,
    more: long ? "" : more,
    rest: [long ? more : "", ...after].filter(Boolean).join("\n\n"),
  };
}
/** Something that's in a space already, for a project to use. */
export type Picked = {
  name: string;
  /** the folder it's shown in */
  folder: string;
  /** what a brief calls it: where it is from a project, or a clip's own name */
  use: string;
  /** the project whose brief it is */
  brief?: string;
};
export const chosen = (l: Picked[]) => ({
  files: l.flatMap((c) => (c.brief ? [] : c.use)),
  briefs: l.flatMap((c) => c.brief ?? []),
});
/** A brief that's still being talked through: its parts, what it'll be, and what the form of that asks. */
export type Draft = {
  title: string;
  parts: { name: string; text: string }[];
  product?: string;
  identity?: string;
  said: Record<string, string>;
  files: Picked[];
  /** folders and files in an app, by what they're called there, and how much is in them */
  links: { name: string; link: string; says?: string }[];
};
export const wordsOf = (d: Pick<Draft, "parts">) =>
  d.parts
    .flatMap(({ name, text }) =>
      text.trim() ? [`${name.trim() && `## ${name.trim()}\n`}${text.trim()}`] : [],
    )
    .join("\n\n");
/** It with some of its parts written again, in their places. One with nothing in it is taken out. */
export function rewritten<T extends Draft>(d: T, to: Partial<Pick<Draft, "title" | "parts">>): T {
  const same = (a: { name: string }) => (b: { name: string }) =>
      a.name.trim().toLowerCase() === b.name.trim().toLowerCase(),
    news = to.parts ?? [];
  return {
    ...d,
    title: to.title || d.title,
    parts: [
      ...d.parts.map((x) => news.find(same(x)) ?? x),
      ...news.filter((x) => !d.parts.some(same(x))),
    ].filter((x) => x.text.trim()),
  };
}
/** The same as a form that's been filled in: the brief is the answer to its first question. */
export const filled = (form: Question[], d: Draft): Filled => ({
  product: d.product,
  identity: d.identity,
  name: d.title,
  said: {
    ...Object.fromEntries(form.flatMap((q) => (q.usual ? [[q.name, q.usual]] : []))),
    ...d.said,
    [form[0].name]: wordsOf(d),
  },
  ...chosen(d.files),
  links: d.links.map((l) => l.link),
});
/** A folder's name for what someone called it. */
export const folder = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
