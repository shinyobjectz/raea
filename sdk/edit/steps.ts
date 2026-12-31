// How work goes through a workspace: its workflow/. products/NAME.md is something that can be asked for, with its form; steps/NAME.md is
// something that's done to it, by raea, a person or whoever it's for. A product lists the steps it goes through, so two that
// name the same step share it, and nobody draws the whole. A step says itself when it goes another way than on (ways.ts).
// Where a project is follows from its log.
import { existsSync } from "node:fs";
import { dirname, join } from "../path.ts";
import type { Posting } from "../ads.ts";
import { type Edit, type Entry, standing, those } from "./cut.ts";
import type { Question } from "./form.ts";
import { answers, job, type Project, Refused, written } from "./project.ts";
import { videosOf } from "./review.ts";
import { aim, type Way, waysIn, without } from "./ways.ts";

export type Product = {
  name: string;
  title: string;
  /** what every agent that makes one is told */
  text: string;
  group: string;
  makes: string;
  color?: string;
  picture?: string;
  path: string[];
  form: Question[];
  /** what its videos may differ in, if one project can be several */
  differs: string[];
  /** what agents may use on each, in dollars, before raea asks */
  budget?: number;
  /** what each new space is offered of it every week: the brief it starts from */
  weekly?: string;
  /** whether its comments are out of the way until somebody wants them */
  hushed?: boolean;
  /** it isn't offered any more */
  archived?: boolean;
};
export type Step = {
  name: string;
  title: string;
  /** what it's for, and what has to be so before it's done */
  text: string;
  /** raea, a person by name, `client` for whoever it's made for, or `send` for something that's sent */
  by: string;
  /** how a project stands while it's here */
  says: string;
  picture?: string;
  /** skills that only this step is told of */
  skills: string[];
  /** what's made ready before raea starts */
  ready: string[];
  /** the connected apps raea may use for it */
  apps: string[];
  /** where it's sent, or how the person is told */
  to: string[];
  /** when it goes somewhere else than on */
  ways: Way[];
};
export type Flow = { products: Product[]; steps: Step[] };

const FORM = /^## Form\n([^]*?)(?=^## |$(?![^]))/m;
/** "- Footage (files, needed): what it is". One of a few is "(9:16 | 1:1, usually 9:16)". */
const question = (line: string): Question[] => {
  const m = line.match(/^- (.+?)(?: \(([^()]*)\))?(?:: (.+))?$/);
  if (!m) return [];
  const about = (m[2] ?? "").split(",").map((s) => s.trim()),
    of = about.find((s) => s.includes("|"))?.split("|") ?? [],
    kind = about.find((s) => ["short", "files", "briefs", "date", "accounts"].includes(s));
  return [
    {
      name: m[1],
      kind: of.length ? "one" : ((kind as Question["kind"]) ?? "long"),
      of: of.map((s) => s.trim()),
      needed: about.includes("needed"),
      usual: about.find((s) => s.startsWith("usually "))?.slice(8),
      says: m[3],
    },
  ];
};
export function flow(root: string): Flow {
  return {
    products: written(join(root, "workflow"), "products").map(
      ({ name, title, text, factors, lists, archived }) => ({
        name,
        title,
        archived,
        text: text.replace(FORM, "").trim(),
        group: factors.group ?? "",
        makes: factors.makes ?? "",
        color: factors.color,
        picture: factors.picture,
        path: lists.path ?? [],
        form: (text.match(FORM)?.[1] ?? "").split("\n").flatMap(question),
        differs: lists.differs ?? [],
        budget: +factors.budget || undefined,
        weekly: factors.weekly,
        hushed: factors.comments === "hidden",
      }),
    ),
    steps: written(join(root, "workflow"), "steps").map(
      ({ name, title, text, factors, lists, by = "raea" }) => ({
        name,
        title,
        text: without(text),
        by,
        says: factors.says ?? title,
        picture: factors.picture,
        skills: lists.skills ?? [],
        ready: lists.ready ?? [],
        apps: lists.apps ?? [],
        to: lists.to ?? [],
        ways: waysIn(text),
      }),
    ),
  };
}

/** What in a workflow points at nothing. */
export function faults(root: string): string[] {
  const { products, steps } = flow(root),
    people = written(root, "people").map((p) => p.name),
    skills = written(root, "skills").map((s) => s.name);
  return [
    ...products.flatMap((p) => [
      ...p.path
        .filter((n) => !steps.some((s) => s.name === n))
        .map((n) => `products/${p.name}.md goes through ${n}, and there's no steps/${n}.md`),
      ...(p.path.length
        ? []
        : [`products/${p.name}.md goes through no steps: path: [make-it, check-it]`]),
    ]),
    ...steps.flatMap((s) => [
      ...(["raea", "client", "send", ...people].includes(s.by)
        ? []
        : [`steps/${s.name}.md is by ${s.by}, who isn't one of ${people.join(", ")}`]),
      ...s.skills
        .filter((n) => !skills.includes(n))
        .map((n) => `steps/${s.name}.md names a skill there isn't: ${n}`),
      ...s.ways
        .filter(({ to }) => !["back", "skip", ...steps.map((x) => x.name)].includes(to))
        .map(({ to }) => `steps/${s.name}.md goes to ${to}, and there's no steps/${to}.md`),
      ...(s.by === "send" && s.ways.length
        ? [`steps/${s.name}.md is only sent, so nobody's there to say it goes another way`]
        : []),
    ]),
  ];
}

type Asked = {
  id: number;
  text: string;
  who: string;
  /** what's behind it */
  why?: string;
  picks?: string[];
  accounts?: boolean;
  answer?: { who: string; text: string };
};
/** Where a project is. No step once it's been through them all. */
export type Stage = {
  /** none, for one that was only described */
  product?: string;
  path: string[];
  at?: string;
  /** what raea needs to know, and what it was told */
  asks: Asked[];
  /** the link whoever it's for has, when it was last sent, and whether something newer has been made */
  shared?: { link: string; when?: string; newer: boolean };
  /** what its step would post, once a person says so: where, which files, and what's written under them */
  posting?: { places: Posting[]; files: string[]; text: string };
  /** who has read which version of its report */
  read?: { on: number; who: string }[];
  /** when the film it's made from was last changed, if there is one */
  film?: number;
};
export function stage(p: Project, log: Edit[] = p.log()): Stage & { steps: Step[] } {
  const { products, steps } = flow(dirname(p.space)),
    product = products.find((x) => x.name === job(p).factors.product),
    path = product?.path.filter((n) => steps.some((s) => s.name === n)) ?? [];
  const on = standing(log),
    to = those(log, "step", on).at(-1)?.to ?? path[0];
  return {
    product: product?.name,
    path,
    // a step that has been taken out since sends it back to the start
    at: to === "" ? undefined : path.includes(to) ? to : path[0],
    asks: those(log, "ask", on).map(({ id, text, who, why, picks, accounts }) => {
      // said once, it stays said, whatever is put back
      const a = log.findLast((x): x is Entry<"answer"> => x.op === "answer" && x.note === id),
        is = { id, text, who, why, picks, accounts };
      return a ? { ...is, answer: { who: a.who, text: a.text } } : is;
    }),
    steps: path.map((n) => steps.find((s) => s.name === n)!),
  };
}
/** The step a project is at, if it's one of a workflow's. */
export const now = (s: Stage & { steps: Step[] }) => s.steps.find((x) => x.name === s.at);
/** What there still is to do before it can go on. */
export function left(p: Project, log = p.log()): string | undefined {
  const on = standing(log),
    all = videosOf(p),
    n = those(log, "note", on).filter((e) => !answers(log, e.id, on).length).length,
    not = all.some((v) => v.versions.length) ? all.filter((v) => !v.versions.length) : [];
  if (stage(p, log).asks.some((a) => !a.answer)) return "a question isn't answered";
  if (n) return `${n} ${n === 1 ? "note isn't" : "notes aren't"} answered`;
  if (not.length) return `${not.map((v) => v.id).join("; ")} isn't made`;
}
/** What raea's work leaves undone if it ends now, unless it asked somebody, or sent it another way than it stood at `from`. */
export function undone(p: Project, from: number): string | undefined {
  const report = join(p.dir, "report.md"),
    shown = videosOf(p).some((v) => v.versions.some((x) => x.file === "report.md" && x.there));
  if (moved(p) !== from || stage(p).asks.some((a) => !a.answer)) return;
  return (
    left(p) ??
    (existsSync(report) && !shown
      ? "report.md isn't handed in as it is now: raea made report.md"
      : undefined)
  );
}
/** The other ways a project can go from where it is, and the step each is to. */
export const others = (s: ReturnType<typeof stage>) => {
  const at = now(s);
  return (at?.ways ?? []).flatMap(({ when, to: said }) => {
    const to = aim(s.steps, s.path, at!, said);
    return to === undefined ? [] : [{ when, to }];
  });
};
/** How often raea may send something back by itself before a person has looked at it. */
const ROUNDS = 2;
/** Where a project goes next: the step after this one, or the one that's named. "" is the end. */
export function onward(p: Project, by: "person" | "agent", who: string, name?: string): string {
  const s = stage(p),
    at = now(s);
  if (!s.path.length)
    throw new Refused(
      "it isn't one of the workspace's products: brief.md says which, product: ugc",
    );
  if (by === "agent") {
    const way = at?.by === "raea" && others(s).find((w) => (w.to || "done") === name);
    if (!way) throw new Refused("it goes on by itself once your work is done");
    const log = p.log(),
      since = log.slice(log.findLastIndex((e) => e.by === "person") + 1);
    if (
      s.path.indexOf(way.to) >= 0 &&
      s.path.indexOf(way.to) < s.path.indexOf(at!.name) &&
      since.filter((e) => e.op === "step" && e.to === way.to && e.why).length >= ROUNDS
    )
      throw new Refused(
        `it has been back to ${way.to} ${ROUNDS} times and nobody has looked at it: raea ask what to do`,
      );
    return way.to;
  }
  if (name !== undefined) {
    if (!s.path.includes(name)) throw new Refused(`there's no step ${name}: ${s.path.join(", ")}`);
    return name;
  }
  if (!at) throw new Refused("it's been through every step");
  if (!["raea", "client", "send", who].includes(at.by))
    throw new Refused(`it's waiting for ${at.by}`);
  const why = left(p);
  if (why) throw new Refused(`it can't go on yet: ${why}`);
  return s.path[s.path.indexOf(at.name) + 1] ?? "";
}
/** The last time a project went anywhere. */
export const moved = (p: Project) => p.log().findLast((e) => e.op === "step")?.id ?? 0;
/** Moves a project on after raea's work, if all of it is done. True when the next step is raea's as well. If it has
 *  moved since `from`, raea's work sent it another way, and there it stays. */
export async function carry(p: Project, from = moved(p)): Promise<boolean> {
  const s = stage(p),
    at = now(s);
  if (moved(p) !== from) return at?.by === "raea" && !s.asks.some((a) => !a.answer);
  if (at?.by !== "raea" || left(p)) return false;
  const to = s.path[s.path.indexOf(at.name) + 1] ?? "";
  await p.edit({ by: "agent", who: process.env.RAEA_AGENT ?? "agent" }, () => [{ op: "step", to }]);
  return now(stage(p))?.by === "raea";
}
