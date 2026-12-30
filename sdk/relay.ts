// How an agent uses a connected app, or one of raea's own: generating, and the phone. It has no way out, so it leaves what
// it wants in a folder beside its work, and raea, which started it, does it and leaves the answer there: only for the
// apps its step names, and never anything that takes something away.
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "./path.ts";
import { Refused } from "./edit/project.ts";
import { generate, own } from "./generate.ts";
import { app } from "./outside.ts";
import { fromAgent } from "./phone.ts";

/** What an agent may do in them. */
export type May = "read" | "change";
const EVERY = 100,
  /** longer than anything it could be waiting for */
  LONGEST = 16 * 60e3,
  /** the most an answer says: a whole table read into an agent is money spent on nothing */
  MOST = 24000,
  put = (file: string, is: object) => {
    // a new file, and never one an agent has put a link in the place of
    writeFileSync(`${file}.part`, JSON.stringify(is), { flag: "wx" });
    renameSync(`${file}.part`, file);
  };

/** Does one of an app's things, or says what it can do that's like some words. */
async function does([id, what, args]: string[], may?: May) {
  if (!what) throw new Refused('what should it do? raea app notion "find a page"');
  if (!/^[A-Z0-9]+(_[A-Z0-9]+)+$/.test(what)) return app("tools", { app: id, like: what });
  let given: object;
  try {
    given = JSON.parse(args || "{}");
  } catch {
    throw new Refused(`what it's given is JSON: raea app ${id} ${what} '{"name": "May"}'`);
  }
  return app(`run/${what}`, { app: id, args: given, ...(may && { may }) });
}
/** What raea has of its own for a step to use, and each has a page that says how. `made` is how often somebody has let it
 *  go on generating. */
export const OWN: Record<string, (dir: string, args: string[], made?: number) => Promise<unknown>> =
  {
    generate: (dir, [w], made) => generate(dir, JSON.parse(w), made),
    phone: (dir, [what, ...args]) => fromAgent(what, args, (f) => own(dir, f)),
    own: async (dir, args) => (await import("./own.ts")).fromAgent(args, "raea", dir),
  };
const ALIKE = "~alike";
/** The same as `raea alike`, asked by an agent of the raea that started it. */
export const likened = (args: string[], on?: string) => asks([ALIKE, on ?? "", ...args]);
/** Answers an agent that works in a folder, until it's told to stop. */
export function relay(
  dir: string,
  apps: string[],
  may: May,
  /** what one of raea's own does for it */
  mine: (id: string, args: string[]) => Promise<unknown> = (id, args) => OWN[id](dir, args),
) {
  const box = join(dir, ".apps"),
    seen = new Set<string>();
  rmSync(box, { recursive: true, force: true });
  mkdirSync(box, { recursive: true });
  const one = async (f: string) => {
    const args: string[] = JSON.parse(readFileSync(join(box, f), "utf8"));
    if (!args[0]) return { apps };
    // finding what's like some words needs a way out too, and every step may
    if (args[0] === ALIKE) {
      const { command } = await import("./edit/commands.ts");
      return await command("alike", args.slice(2), { on: args[1] || undefined, asked: true }, dir);
    }
    if (!apps.includes(args[0]))
      throw new Refused(`${args[0]} isn't one of this step's apps: ${apps.join(", ")}`);
    return await (Object.hasOwn(OWN, args[0]) ? mine(args[0], args.slice(1)) : does(args, may));
  };
  const timer = setInterval(() => {
    if (!existsSync(box)) return;
    for (const f of readdirSync(box)) {
      if (!f.endsWith(".ask") || seen.has(f)) continue;
      seen.add(f);
      void one(f)
        .then(
          (is) => ({ is }),
          (e) => ({ error: `${e.message}` }),
        )
        .then((r) => existsSync(box) && put(join(box, f.replace(/ask$/, "said")), r))
        .catch((e) => console.error(`an agent couldn't be answered: ${e.message}`));
    }
  }, EVERY);
  return {
    box,
    end() {
      clearInterval(timer);
      rmSync(box, { recursive: true, force: true });
    },
  };
}
/** Asks by a file, and has what's in the one that answers it. */
async function asks(args: string[]) {
  const box = process.env.RAEA_APPS;
  if (!box || !existsSync(box)) throw new Refused("there are no apps to use here");
  const file = join(box, randomUUID());
  put(`${file}.ask`, args);
  for (const since = Date.now(); !existsSync(`${file}.said`); await Bun.sleep(EVERY))
    if (Date.now() - since > LONGEST) throw new Refused("nothing came back");
  const said = JSON.parse(readFileSync(`${file}.said`, "utf8"));
  if (said.error) throw new Refused(said.error);
  return said.is;
}
/** raea app, wherever it's run: by an agent, or by somebody on a computer of their own. */
export async function use(args: string[], dir = process.cwd()): Promise<string> {
  let is: unknown;
  if (process.env.RAEA_APPS) is = await asks(args);
  else if (Object.hasOwn(OWN, args[0] ?? "")) is = await OWN[args[0]](dir, args.slice(1));
  else
    is = args[0]
      ? await does(args)
      : { apps: (await app<{ app: string }[]>("accounts")).map((a) => a.app) };
  const text = JSON.stringify(is, null, 1);
  return text.length > MOST
    ? `${text.slice(0, MOST)}\n… and ${text.length - MOST} characters more: ask for less at once`
    : text;
}
