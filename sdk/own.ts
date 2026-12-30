// What a workspace has of its own: pages in Settings and tools for agents that nobody else has. They're in a part made for it
// (clouds/), which is a component in raea's Convex database. The door asks it, since the key is there.
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import type { Ask, By, Going, Had, Its, Page, Tool } from "../clouds/part/rows.ts";
import { open, page, type Project, Refused, start } from "./edit/project.ts";
import { videosOf } from "./edit/review.ts";
import { has, outside } from "./outside.ts";
import { basename, join } from "./path.ts";

export type Own = { settings: Page[]; tools: Tool[] };
/** What an agent may ask of it: settings are for people. */
const AGENTS = ["read", "use"],
  WRITES = ["set", "use"],
  DOES = ["read", "before", ...WRITES];

/** Where a part may have raea ask. What makes things costs money, and what connects and posts is for people and steps. */
const MAY = /^(apps\/(accounts|tools|run\/[A-Z0-9_]+)|monid\/[\w/-]+|mail\/emails)$/,
  /** as often as a tool may go on asking, before it's going round in circles */
  ROUNDS = 5,
  /** asked in a day for one workspace's part. More than that has something wrong with it */
  DAY = 1000;
type Gate = (req: Request) => Promise<Response>;

/** The door's side: asks the part of one workspace. The key it's given is made from ours and the name, so it opens no other. */
export function part(of: string, at: string, gate: Gate) {
  let day = "",
    asked = 0;
  const key = createHmac("sha256", process.env.RAEA_DATA_KEY!).update(of).digest("hex");
  const convex = async (what: string, body: object) => {
    const r = await fetch(`${at}/api/${WRITES.includes(what) ? "mutation" : "query"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: `part:${what}`, args: { ...body, of, key }, format: "json" }),
        signal: AbortSignal.timeout(10e3),
      }),
      is = (await r.json()) as any;
    if (is.status === "success") return is.value;
    // what a part says no with is for people to read, and anything else is ours to find out about
    if (typeof is.errorData === "string") throw new Refused(is.errorData);
    throw new Error(is.errorMessage ?? `${r.status}`);
  };
  const elsewhere = async ({ to, with: given }: Ask): Promise<Had> => {
    if (!MAY.test(to)) return { error: `a part can't ask ${to}` };
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) [day, asked] = [today, 0];
    if (++asked > DAY) return { error: `more than ${DAY} asked in a day: no more until tomorrow` };
    const r = await gate(
        new Request(`http://door/${to}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          // it adds and changes, as an agent may, and takes nothing away
          body: JSON.stringify({ ...given, ...(to.startsWith("apps/run/") && { may: "change" }) }),
        }),
      ),
      text = await r.text();
    let is: any = text;
    try {
      is = JSON.parse(text);
    } catch {}
    return r.ok
      ? { is }
      : { error: `${is?.error?.message ?? is?.error ?? is?.message ?? r.status}` };
  };
  return async (what: string, body: any, agent: boolean): Promise<Response> => {
    if (!DOES.includes(what) || (agent && !AGENTS.includes(what)))
      return Response.json({ error: "there's nothing like that" }, { status: 404 });
    try {
      if (what !== "use") return Response.json({ is: await convex(what, body) });
      const had: Had[] = [];
      for (let i = 0; ; i++) {
        const more: Ask[] = JSON.parse(await convex("asks", { ...body, had: JSON.stringify(had) }));
        if (!more.length) break;
        if (i === ROUNDS) throw new Refused(`${body.name} goes on asking: its asks has to end`);
        had.push(...(await Promise.all(more.map(elsewhere))));
      }
      return Response.json({ is: await convex("use", { ...body, had: JSON.stringify(had) }) });
    } catch (e: any) {
      if (e instanceof Refused) return Response.json({ error: e.message }, { status: 400 });
      console.error(`${of}'s own part, ${what}: ${e.message}`);
      return Response.json({ error: "that went wrong: raea's own log says how" }, { status: 502 });
    }
  };
}

async function ask<T>(what: string, body: object = {}, agent = false): Promise<T> {
  const r = await outside(`own/${what}`, {
      method: "POST",
      headers: agent ? { "x-raea-agent": "yes" } : {},
      body: JSON.stringify(body),
    }),
    is = (await r.json()) as any;
  if (!r.ok) throw new Refused(is.error);
  return is.is;
}
export const own = async (agent = false): Promise<Own> =>
  has("own") ? ask("read", {}, agent) : { settings: [], tools: [] };
export const choose = (who: string, at: string, name: string, value: unknown) =>
  ask("set", { at, name, value, who });

/** A project, as a part is told of it. */
export const about = (p: Project, videos = videosOf(p)): Its => ({
  space: basename(p.space),
  project: basename(p.dir),
  title: page(join(p.dir, "brief.md")).title,
  videos: videos.flatMap((v) => {
    const last = v.versions.at(-1);
    return last?.there
      ? [{ file: last.file, version: last.id, factors: v.factors, approved: !!v.yes }]
      : [];
  }),
});

/** Why something can't go out yet, if this workspace has a rule that says so. If it can't be asked, that's a no too. */
export async function before(going: Going) {
  const why = has("own") && (await ask<string | null>("before", { going: JSON.stringify(going) }));
  if (why) throw new Refused(why);
}

/** raea own: what there is, or one of them done with what it takes. */
export async function fromAgent([name, ...given]: string[], who: string, dir = ".") {
  if (!name)
    return (await own(true)).tools
      .map((t) =>
        [
          `raea own ${[t.name, ...Object.keys(t.takes).map((k) => (k.endsWith("?") ? `[${k.slice(0, -1)}=…]` : `${k}=…`))].join(" ")}`,
          `  ${t.says}`,
          ...Object.entries(t.takes).map(([k, says]) => `  ${k.replace(/\?$/, "")}: ${says}`),
        ].join("\n"),
      )
      .join("\n");
  const odd = given.find((x) => !x.includes("="));
  if (odd) throw new Refused(`${odd}: what a tool takes is given by its name, as app=com.example`);
  const by: By = { who };
  if (existsSync(join(dir, "brief.md"))) {
    const p = open(start(dir), dir);
    try {
      by.its = about(p);
    } finally {
      p.close();
    }
  }
  const its = Object.fromEntries(given.map((x) => x.split(/=(.*)/s)));
  return ask("use", { name, by: JSON.stringify(by), given: its }, true);
}
