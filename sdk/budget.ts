// What agents use, at their makers' own prices, and where that ends: `agents: 200` a month in workspace.md, and `budget: 20`
// for each project, in its product or its own brief. It's counted as it's used, in the workspace's agents.csv, so work is
// stopped in the middle rather than found out about at the end.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "./path.ts";
import { type Edit, those } from "./edit/cut.ts";
import { job, page, type Project } from "./edit/project.ts";
import { flow, stage } from "./edit/steps.ts";

const BOOK = "agents.csv";
/** The workspace a folder is in. */
const rootOf = (dir: string): string | undefined =>
  existsSync(join(dir, "workspace.md"))
    ? dir
    : dirname(dir) === dir
      ? undefined
      : rootOf(dirname(dir));

/** All that was ever written in a book of what was used: when, whose it was, what it was where that's said, and dollars. */
export const book = (file: string) =>
  (existsSync(file) ? readFileSync(file, "utf8").split("\n") : []).flatMap((line) => {
    const [when, whose, ...rest] = line.split(","),
      usd = rest.at(-1);
    return usd ? { when, whose, what: rest[0], usd: +usd } : [];
  });
export const thisMonth = ({ when }: { when: string }) =>
  when.startsWith(new Date().toISOString().slice(0, 7));
/** What's been used this month, in all, and by each project since it began. */
export function used(root: string) {
  const by: Record<string, number> = {};
  let month = 0;
  for (const l of book(join(root, BOOK))) {
    by[l.whose] = (by[l.whose] ?? 0) + l.usd;
    if (thisMonth(l)) month += l.usd;
  }
  return { month, by };
}
/** The most agents may use in a month. */
export const monthly = (root: string) =>
  +page(join(root, "workspace.md")).factors.agents || Number.POSITIVE_INFINITY;

/** How often somebody has answered that it may go on, having asked in these words. */
const letOn = (log: Edit[], asks: RegExp) =>
  those(log, "ask").filter(
    (e) => asks.test(e.text) && log.some((a) => a.op === "answer" && a.note === e.id),
  ).length;
/** The same for what's generated, which is money and not tokens. */
export const letMake = (p: Project) => letOn(p.log(), /^It has generated \$/);
/** What a project may use before raea asks whether to go on. Every answer to that is as much again. */
export function budget(p: Project): number | undefined {
  const log = p.log(),
    own = job(p).factors.budget,
    { product } = stage(p, log),
    each = +(own ?? flow(dirname(p.space)).products.find((x) => x.name === product)?.budget ?? 0),
    more = letOn(log, /^It has used the \$/);
  return each > 0 ? each * (1 + more) : undefined;
}
/** Work that was stopped for having used what there was. */
export class Spent extends Error {
  /** a person can say to go on */
  readonly ask: boolean;
  constructor(message: string, ask = false) {
    super(message);
    this.ask = ask;
    this.name = "Spent";
  }
}
const dollars = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
/** Counts what an agent uses in a folder. It throws once that's all there is. */
export function meter(dir: string, most?: number) {
  const root = rootOf(dir),
    whose = root ? relative(root, dir).replaceAll(",", " ") : "";
  let held = 0;
  const put = () => {
    if (root && held)
      appendFileSync(join(root, BOOK), `${new Date().toISOString()},${whose},${held.toFixed(6)}\n`);
    held = 0;
  };
  const had: ReturnType<typeof used> = root ? used(root) : { month: 0, by: {} },
    whole = root ? monthly(root) : Number.POSITIVE_INFINITY;
  let month = had.month,
    here = had.by[whose] ?? 0;
  const check = () => {
    if (most !== undefined && here >= most)
      throw new Spent(
        `It has used the ${dollars(most)} it may, at the price of its tokens. Answer to let it go on with more, and say if it should do less.`,
        true,
      );
    if (month >= whole)
      throw new Spent(
        `agents have used this month's ${dollars(whole)}: raise it in Settings, or wait for the next month`,
      );
  };
  return {
    check,
    add(usd: number) {
      held += usd;
      month += usd;
      here += usd;
      // a line for every call would be a long file for nothing
      if (held >= 0.1) put();
      check();
    },
    end: put,
  };
}
