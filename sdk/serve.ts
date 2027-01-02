// raea serve: a workspace over HTTP, the same in the cloud and on a computer of your own. A workspace is a folder of
// spaces, and what's asked of a space is a raea command, so there's nothing here that the command line doesn't have. A
// folder of workspaces has a door (door.ts), which says who's asking.
import { programmed } from "./api.ts";
import { KEYS, kept, type Program } from "./keys.ts";
import { makers } from "./makers.ts";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  watch,
} from "node:fs";
import { basename, dirname, join, real, relative, resolve, sep } from "./path.ts";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { COMMANDS, command } from "./edit/commands.ts";
import { agents, FETCHED, fetched } from "./agent.ts";
import { door, json, listen, strange } from "./door.ts";
import {
  identities,
  whose,
  open,
  page as told,
  pages,
  type Project,
  projectsIn,
  Refused,
  spacesIn,
  start,
} from "./edit/project.ts";
import { PAGE, page } from "../ui/page.ts";
import { ffmpeg } from "./ffmpeg.ts";
import { flow, left, now, stage } from "./edit/steps.ts";
import { monthly, used } from "./budget.ts";
import { ideate, voice } from "./ideate.ts";
import { lives } from "./live.ts";
import { engineFor, served } from "./player/build.ts";
import type { Site } from "./player/player.ts";
import { begin, gather, spent, tidy, watching } from "./identity.ts";
import * as ways from "./starts.ts";
import type { Filled } from "./edit/form.ts";
import { due, postings, read as readAds } from "./ads.ts";
import type { Learned } from "./edit/learned.ts";
import { drawn } from "./edit/report.ts";
import { workspacesIn } from "./keep.ts";
import { choose, own } from "./own.ts";
import { phone } from "./phone.ts";
import { again, folders, isLink, look as follow, placed } from "./apps.ts";
import type { App } from "./market.ts";
import { CLIENT, shared, theirs } from "./edit/review.ts";
import { app, has } from "./outside.ts";
import { news, tell as write } from "./send.ts";
import { signedIn, signIn, signInCode, signOut, stopSignIns } from "./signin.ts";
import { atOnce } from "./turns.ts";

/** What takes long enough to wait for: it's a job, done by a raea of its own, one after another. */
const HEAVY = ["add", "render"];
/** An agent doing a project's work is a job too. It mostly thinks, so several fit, but only one to a project. */
const WORK = "work",
  /** Finding out who an identity is, which is mostly waiting and an agent's thinking as well. */
  IDENTITY = "identity",
  /** Looking at what others run, for a whole space. */
  RESEARCH = "research",
  /** Changing the workspace's workflow by saying what should be different. */
  WORKFLOW = "workflow",
  /** Doing a step that only sends something. */
  SEND = "send",
  /** days a test may go on before what's known of it is said */
  TESTED = 14,
  AGENTS = 4,
  /** What an agent does, or what goes out: none of it needs much of this computer. */
  LIGHT = [WORK, IDENTITY, RESEARCH, WORKFLOW, SEND];
/** Pictures of videos, kept while there's room: a page of projects asks for the same ones over and over. */
const stills = new Map<string, Promise<Buffer>>();
let drawing = Promise.resolve<unknown>(0);
export function still(file: string, at: number) {
  const key = `${file} ${at} ${statSync(file).mtimeMs}`,
    had = stills.get(key);
  if (had) return had;
  const shot = (at: number) =>
      ffmpeg(["-ss", `${at}`, "-i", file, ..."-frames:v 1 -vf scale=480:-2 -f mjpeg -".split(" ")]),
    // one at a time, so a full page of them doesn't take the whole computer; past the end, the first will do
    made = drawing.then(async () => {
      const got = await shot(Math.max(0, at || 0));
      return got.length ? got : shot(0);
    });
  drawing = made.catch(() => {});
  made.catch(() => stills.delete(key));
  stills.set(key, made);
  if (stills.size > 2000) stills.delete(stills.keys().next().value!);
  return made;
}
/** Somebody outside, by the name they gave. */
const guestOf = (name: string) =>
  `${CLIENT}${name
    .replace(/[^\p{L}\p{N} .'-]/gu, "")
    .trim()
    .slice(0, 40)}`;
/** What a program said, without what the graphics driver has to say each time. */
const plain = (said: string) => said.replace(/^Warning: maxDynamic.*\n?/gm, "").trim();
const nothing = (what = "there's nothing here") => json({ error: what }, 404);
/** What somebody outside sends, which is never much: no link lets anybody fill this computer's memory. */
async function little(req: Request, most: number): Promise<any> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const p of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    if ((size += p.length) > most) throw new Refused("that's too long");
    parts.push(p);
  }
  return JSON.parse(`${Buffer.concat(parts)}`);
}
const CLI = fileURLToPath(new URL("./cli.mjs", import.meta.url));
export type Job = {
  id: number;
  space: string;
  project: string;
  who: string;
  args: string[];
  state: "waiting" | "running" | "done" | "failed" | "stopped";
  said: string;
};

/** Whoever is asking, and whether they run the workspace. */
type Who = { person: string; admin: boolean; email?: string };
const runs = (who: Who, does: string) => {
  if (!who.admin) throw new Refused(`ask somebody who runs the workspace to ${does}`);
};
function workspace(root: string, socket = false) {
  const db = new DatabaseSync(join(root, "jobs.db"), { timeout: 10000 });
  db.exec(
    `CREATE TABLE IF NOT EXISTS job (id INTEGER PRIMARY KEY, space TEXT NOT NULL, project TEXT NOT NULL, who TEXT NOT NULL, args TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'waiting', said TEXT NOT NULL DEFAULT '', tries INTEGER NOT NULL DEFAULT 0) STRICT;
     CREATE TABLE IF NOT EXISTS told (key TEXT PRIMARY KEY) STRICT;
     UPDATE job SET state = 'failed', said = 'raea stopped twice while it was doing this' WHERE state = 'running' AND tries > 1;
     UPDATE job SET state = 'waiting' WHERE state = 'running';`,
  );
  const running = new Map<number, ChildProcess>(),
    listeners = new Set<(what: object) => void>(),
    tell = (what: object) => {
      for (const l of listeners) l(what);
    };
  const jobs = (space?: string): Job[] =>
    (
      db
        .prepare("SELECT * FROM job WHERE ? IS NULL OR space = ? ORDER BY id DESC LIMIT 200")
        .all(space ?? null, space ?? null) as any[]
    ).map(({ tries, args, ...j }) => ({ ...j, args: JSON.parse(args) }));
  const job = (id: number) => jobs().find((j) => j.id === id),
    ahead = (j?: Job) => !!j && ["waiting", "running"].includes(j.state);
  const mark = (id: number, state: Job["state"], said: string) => {
    db.prepare("UPDATE job SET state = ?, said = ? WHERE id = ?").run(state, said, id);
    tell({ job: job(id) });
  };

  /** A path in the workspace, and never out of it, by a link either. */
  const inside = (...parts: string[]) => {
    const at = resolve(root, ...parts);
    if (![at, real(at)].every((p) => p === root || p.startsWith(root + sep)))
      throw new Refused("that's outside the workspace");
    return at;
  };
  /** What's asked for by a command, or by nobody, by its place in the workspace. */
  const hidden = (at: string) =>
    /^(raea|jobs)\.db/i.test(basename(at)) || at.split(sep).some((f) => f.startsWith("."));
  const spaceAt = (name: string) => {
    if (!spacesIn(root).includes(name)) throw new Refused(`there's no space ${name}`);
    return inside(name);
  };
  const projectAt = (space: string, project: string) =>
    open(join(root, space, "raea.db"), inside(space, project));
  /** What's read of a project, which isn't left open whatever comes of it. */
  function read<T>(space: string, project: string, reads: (p: Project) => T): T {
    const p = projectAt(space, project);
    try {
      return reads(p);
    } finally {
      p.close();
    }
  }

  function next() {
    const { paused, limit = Number.POSITIVE_INFINITY } = settings();
    if (paused || Object.values(spent(root)).reduce((a, b) => a + b, 0) >= limit) return;
    const tired = used(root).month >= monthly(root);
    for (;;) {
      const all = jobs(),
        on = all.filter((j) => j.state === "running"),
        works = (j: Job) => LIGHT.includes(j.args[0]),
        j = all.findLast(
          (j) =>
            j.state === "waiting" &&
            !(tired && works(j) && j.args[0] !== SEND) &&
            on.filter((o) => works(o) === works(j)).length < (works(j) ? AGENTS : atOnce()) &&
            !(
              works(j) &&
              (on.some((o) => works(o) && o.space === j.space && o.project === j.project) ||
                // nothing's made of footage that isn't all here yet
                (j.args[0] === WORK &&
                  all.some(
                    (o) => o.args[0] === "add" && o.space === j.space && o.id < j.id && ahead(o),
                  )))
            ),
        );
      if (!j) return;
      db.prepare("UPDATE job SET tries = tries + 1 WHERE id = ?").run(j.id);
      const missed = (why: string) => {
        mark(j.id, "failed", why);
        const says = why.split("\n").filter(Boolean).at(-1) ?? "";
        failed.push({ ...j, when: new Date().toISOString(), says });
      };
      // it may have waited long, and its folder is somebody's to move or to change for a link
      let cwd: string;
      try {
        cwd = inside(j.space, j.project);
        if (!existsSync(cwd)) throw new Refused("its folder isn’t there any more");
      } catch (e: any) {
        missed(e.message);
        continue;
      }
      const child = spawn(process.execPath, [CLI, ...j.args], {
        cwd,
        env: { ...process.env, RAEA_AGENT: j.who, RAEA_PERSON: undefined },
        stdio: ["ignore", "pipe", "pipe"],
        // with whatever it starts, so all of it can be stopped; on Windows that would open a window
        detached: process.platform !== "win32",
      });
      running.set(j.id, child);
      mark(j.id, "running", "");
      let said = "";
      const hear = (d: Buffer) => {
        if (!running.has(j.id)) return; // the server itself is stopping
        said = `${said}${d}`.slice(-4000);
        mark(j.id, "running", plain(said));
      };
      child.stdout!.on("data", hear);
      child.stderr!.on("data", hear);
      const ended = (code: number | null) => {
        if (!running.delete(j.id)) return; // the server itself is stopping, or this was said already
        if (job(j.id)?.state === "running") {
          if (code) missed(plain(said));
          else {
            mark(j.id, "done", plain(said));
            if ([WORK, SEND].includes(j.args[0])) settle(j.space, j.project);
            if ([WORK, ...HEAVY].includes(j.args[0])) gathers(j.space);
          }
        }
        next();
      };
      child.on("close", ended);
      child.on("error", (e) => {
        said = e.message;
        ended(1);
      });
    }
  }
  /** Has what's new of a space found by what's meant, once however much came at a time. */
  const gathering = new Map<string, boolean>();
  async function gathers(space: string) {
    if (gathering.has(space)) return void gathering.set(space, true);
    do {
      gathering.set(space, false);
      // it's only for finding things: what couldn't be looked at is looked at next time
      await gather(join(root, space)).catch(() => {});
    } while (gathering.get(space));
    gathering.delete(space);
  }
  const halt = (child: ChildProcess) => {
    if (process.platform === "win32")
      return void spawnSync("taskkill", ["/pid", `${child.pid}`, "/t", "/f"], { stdio: "ignore" });
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {} // it had just ended
  };
  function stop(id: number) {
    const child = running.get(id);
    if (!child && job(id)?.state !== "waiting")
      throw new Refused(`job ${id} isn't waiting or running`);
    mark(id, "stopped", "");
    if (child) halt(child);
  }

  const failed: { space: string; project: string; id: number; when: string; says: string }[] = [];
  /** What happens by itself where a project has got to: something's sent, or whoever it's for can see it. */
  function settle(space: string, project: string) {
    const [at, is] = read(space, project, (p) => [now(stage(p)), shared(p.log())]);
    // what anyone could see is posted once a person says so, and never by itself
    if (postings(join(root, space), at).length) return;
    if (at?.by === "send") return void begins(space, project, SEND, [SEND]);
    if (at?.by === "client" && !is)
      return void command("share", [], { person: "raea" }, inside(space, project));
  }
  function begins(space: string, project: string, who: string, line: string[]) {
    // a new space has no log until it's opened, and what's made with none is never heard of again
    if (project) read(space, project, () => {});
    const { lastInsertRowid } = db
      .prepare("INSERT INTO job (space, project, who, args) VALUES (?, ?, ?, ?)")
      .run(space, project, who, JSON.stringify(line));
    next();
    return job(Number(lastInsertRowid))!;
  }
  /** A command on a space, as it's typed: { project: "may", args: ["212-240"], in: "opening=price" }. */
  async function ask(space: string, name: string, body: any, person: string): Promise<any> {
    // the two folders of a workspace that aren't spaces, and what's asked of each
    const about = { identities: IDENTITY, workflow: WORKFLOW }[space],
      agent = about ?? (name === RESEARCH ? RESEARCH : WORK),
      job = name === agent || (HEAVY.includes(name) && !about);
    if ((about || !Object.hasOwn(COMMANDS, name)) && !job)
      throw new Refused(`there's no command ${name}`);
    // a link is who somebody is before there's a folder for them
    if (about === WORKFLOW) mkdirSync(join(root, WORKFLOW), { recursive: true });
    if (about && name === agent && body.link) body = { project: begin(root, body.link) };
    const { project = "", args = [], ...options } = body,
      from = inside(about ? space : spaceAt(space), project);
    if (!existsSync(about === IDENTITY ? join(from, "identity.md") : from))
      throw new Refused(`there's no project ${project} in ${space}`);
    const files = HEAVY.includes(name) || ["check", "made"].includes(name) ? args : [],
      named = ["set", "words", "input", "prints", "out", "record"];
    for (const f of [...files, ...named.flatMap((k) => options[k] ?? [])])
      if (!(name === "add" && isLink(`${f}`))) inside(from, `${f}`.replace(/^\w+=/, ""));
    const typed = Object.entries(options).flatMap(([k, v]) =>
        v === true ? [`--${k}`] : [v].flat().flatMap((x) => [`--${k}=${x}`]),
      ),
      line =
        name === agent
          ? [
              agent,
              ...(about === WORKFLOW ? [`${args[0]}\n\nAsked by people/${person}.md.`] : []),
              settings().agent,
            ]
          : [name, ...typed, "--", ...args];
    if (job) {
      const same =
        name === agent &&
        agent !== WORKFLOW &&
        jobs(space).find(
          (j) => j.args[0] === agent && j.project === project && j.state === "waiting",
        );
      if (same) return same;
      // what's to be done where it is may only be to send it
      const sends =
        name === WORK &&
        existsSync(join(root, space, "raea.db")) &&
        read(space, project, (p) => now(stage(p))?.by === "send");
      return begins(space, project, person, sends ? [SEND] : line);
    }
    // a scene is code, which runs in a raea of its own
    if (name === "check" && args.length) {
      const child = Bun.spawn([process.execPath, CLI, "--json", ...line], {
          cwd: from,
          stderr: "pipe",
          timeout: 60e3,
        }),
        [found, wrong] = await Promise.all([
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
        ]);
      return found ? JSON.parse(found) : [{ level: "broken", what: plain(wrong) }];
    }
    if (!existsSync(join(root, space, "raea.db"))) open(start(from), from).close();
    const done = await command(name as any, args, { ...options, person }, from);
    // what raea was waiting for, or was handed: it goes on with it
    if (["step", "answer"].includes(name)) {
      const at = read(space, project, stage),
        mine =
          name === "step"
            ? now(at)?.by === "raea"
            : at.asks.some((a) => `${a.id}` === `${args[0]}`) && at.asks.every((a) => a.answer);
      if (mine) await ask(space, WORK, { project }, person);
      else if (name === "step") settle(space, project);
    }
    return done;
  }
  /** A project of what somebody asked for, or something that starts one: what it needs is brought, and work begins. */
  async function starting(
    space: string,
    f: Filled,
    by: string,
    more: Record<string, string | undefined> = {},
    strict = true,
  ) {
    spaceAt(space);
    const names: string[] = [],
      links: string[] = [],
      not: string[] = [];
    for (const link of f.links ?? [])
      try {
        const got = placed((await follow(link)).files).map((n) => n.replace(/^\w+\//, ""));
        if (!got.length) throw new Error("there's no footage or pictures in it");
        names.push(...got);
        links.push(link);
      } catch (e: any) {
        // raea reads this, and asks for it if it's needed
        not.push(`${link} couldn't be had: ${e.message}`);
      }
    if (strict && not.length) throw new Refused(not[0]);
    const [main] = Object.keys(f.said),
      project = ways.begin(
        root,
        space,
        {
          ...f,
          files: [...(f.files ?? []), ...names],
          ...(not.length && {
            said: { ...f.said, [main]: [f.said[main], ...not].join("\n\n") },
          }),
        },
        { ...more, by },
        strict,
      );
    if (links.length) await ask(space, "add", { args: links }, by);
    if (settings().agent) await ask(space, WORK, { project }, by);
    tell({ changed: space });
    return { project };
  }
  /** What's wrong with a way in, as it was last tried. */
  const wrong = new Map<string, string>(),
    seen = db.prepare("SELECT 1 FROM told WHERE key = ?"),
    saw = db.prepare("INSERT OR IGNORE INTO told VALUES (?)");
  /** Starts what a day or another app says it's time for. What was there before a way in was made isn't started. */
  async function starts(apps: boolean) {
    for (const s of ways.starts(root)) {
      if (s.archived || ways.wrong(root, s) || (!s.every && !(s.from && apps))) continue;
      const how = `start ${s.name} ${s.every ? `${s.every} ${s.zone}` : s.from!.join(" ")}`,
        was = !!seen.get(how);
      try {
        const now = s.every
          ? [{ key: ways.last(s.every, s.zone), name: "", text: "" }]
          : await ways.found(root, s);
        for (const f of now) {
          const key = `${how} ${f.key}`;
          if (seen.get(key)) continue;
          // said before it's done: better one that's missed than one that's started over and over
          saw.run(key);
          if (was)
            await starting(
              s.space,
              ways.filled(root, s, { ...f, name: f.name || (s.every ? s.title : "") }),
              s.by ?? "",
              { task: "task" in f ? (f.task as string) : undefined, start: s.name },
              false,
            );
        }
        saw.run(how);
        if (wrong.delete(s.name)) tell({ changed: WORKFLOW });
      } catch (e: any) {
        if (wrong.get(s.name) !== e.message) {
          wrong.set(s.name, e.message);
          tell({ changed: WORKFLOW });
        }
      }
    }
  }
  /** The agents signed in here, and as whom. */
  const accounts = new Map<string, string>(),
    look = async (agent: string) => {
      const who = await signedIn(agent);
      who === undefined ? accounts.delete(agent) : accounts.set(agent, who);
      tell({ changed: "workspace.md" });
    };
  for (const a of agents()) void look(a);
  async function signing(
    agent: string,
    { code, out, fetch }: { code?: string; out?: boolean; fetch?: boolean },
  ) {
    if (code) return signInCode(agent, code.trim());
    if (!fetch && !out)
      return signIn(agent, (wrong) => {
        if (wrong) tell({ signin: agent, wrong });
        void look(agent);
      });
    await (fetch ? fetched : signOut)(agent);
    return look(agent);
  }
  /** What the workspace is called, and which agent works in it: workspace.md. */
  const settings = () => {
    const { title, factors } = told(join(root, "workspace.md")),
      all = agents();
    return {
      name: title,
      logo: factors.logo,
      agent: factors.agent ?? all.find((a) => accounts.has(a)) ?? all[0] ?? "",
      agents: all,
      // on somebody's own computer, what they could have
      fetched: !socket ? Object.keys(FETCHED).filter((a) => !all.includes(a)) : [],
      paused: factors.paused === "yes",
      limit: +factors.limit || undefined,
    };
  };
  /** A file by where it is in the workspace, for the page to ask for. */
  const at = (f?: string | string[]) =>
    typeof f === "string" && f.startsWith(root + sep) ? relative(root, f) : undefined;
  const everything = async (who: Who) => ({
    ...settings(),
    ...who,
    spaces: spacesIn(root).map((name) => ({
      ...projectsIn(join(root, name)),
      watching: watching(join(root, name)),
    })),
    identities: identities(root).map((i) => ({
      ...i,
      logo: at(i.logo),
      pictures: [i.pictures ?? []].flat().flatMap((f) => at(f) ?? []),
      voice: at(i.voice),
    })),
    people: pages(root, "people").map((p) => ({ ...p, photo: p.photo && `people/${p.photo}` })),
    skills: pages(root, "skills"),
    ...flow(root),
    accounts: Object.fromEntries(accounts),
    spent: spent(root),
    /** what agents have used this month and on each project, and where a month's ends */
    used: { ...used(root), most: +told(join(root, "workspace.md")).factors.agents || undefined },
    starts: ways
      .starts(root)
      .map((s) => ({ ...s, wrong: ways.wrong(root, s) ?? wrong.get(s.name) })),
    /** whether brands, posts and ads can be looked up */
    lookups: has("monid"),
    /** whether an idea can be talked through here, and out loud */
    ideates: has("brain"),
    speaks: has("voice"),
    /** whether other apps can be connected, and which are */
    apps: has("apps") ? connected : undefined,
    /** what raea has of its own for a step to use, with nothing to connect */
    own: [
      ...((await makers()).length ? [{ id: "generate", name: "Generation" }] : []),
      ...(has("phone") ? [{ id: "phone", name: "Phone" }] : []),
    ],
    generated: spent(root, "what").generate ?? 0,
    /** the same, on accounts of the workspace's own */
    yours: spent(root, "what").yours ?? 0,
    /** whether raea can write to somebody by itself */
    mails: has("mail"),
    jobs: jobs(),
  });

  const live = lives(halt, async (film, files) => {
    const { names, at } = await engineFor(film.flat),
      its: Site["files"] = {};
    for (const [id, path] of files) {
      const own = relative(root, inside(relative(root, path)));
      if (hidden(own)) return;
      const [changed] = id.split("/");
      its[id] = {
        at: `files/${own.split(sep).map(encodeURIComponent).join("/")}?v=${changed}`,
        size: statSync(path).size,
      };
    }
    return { engine: `/${at}`, names, strange: true, film, files: its };
  });
  // whatever changes a space, here or on the command line, says so to every page that's open
  const later = new Map<string, ReturnType<typeof setTimeout>>(),
    watcher = watch(root, { recursive: true }, (_, file) => {
      const [space] = `${file ?? ""}`.split(/[\\/]/); // Windows says it its own way
      if (!space || /^jobs\.db|(^|[\\/])\.|-(journal|wal|shm)$/.test(`${file}`)) return;
      if (space === "workspace.md") next(); // it may not be paused any more
      clearTimeout(later.get(space));
      later.set(
        space,
        setTimeout(() => {
          tell({ changed: space });
          live.changed(space);
        }, 100),
      );
    });

  // the apps this workspace is connected to, asked for again whenever somebody comes back from connecting one
  let connected: (Pick<App, "id" | "name" | "logo"> & { who?: string })[] = [];
  const findApps = async () => {
    const was = JSON.stringify(connected);
    if (has("apps"))
      try {
        const [all, on] = await Promise.all([
          app<App[]>("catalogue"),
          app<{ app: string; who?: string }[]>("accounts"),
        ]);
        connected = [...new Map(on.map((a) => [a.app, a])).values()].map(({ app: id, who }) => {
          const { name, logo } = all.find((a) => a.id === id) ?? { name: id, logo: id };
          return { id, name, logo, who };
        });
      } catch (e: any) {
        console.error(`the apps couldn't be asked for: ${e.message}`);
      }
    if (JSON.stringify(connected) !== was) tell({ changed: "workspace.md" });
  };
  /** Brings what's new in a folder a space keeps up with. What couldn't be read isn't tried again until something changes. */
  async function sync(space: string, link: string) {
    const dir = spaceAt(space),
      was = JSON.stringify(folders(dir)[link]?.files),
      fresh = await again(dir, link),
      last = jobs(space).find((j) => j.args[0] === "add" && j.args.includes(link));
    if (
      fresh &&
      !ahead(last) &&
      (last?.state !== "failed" || was !== JSON.stringify(folders(dir)[link].files))
    )
      await ask(space, "add", { args: [link] }, "");
  }
  void findApps();
  async function other(what: string, body: any, who: Who, from: string) {
    if (what === "look") {
      const is = await follow(`${body.link}`.trim()),
        names = placed(is.files);
      return {
        name: is.name,
        app: is.app,
        size: is.files.reduce((n, f) => n + f.size, 0),
        files: names.map((n) => n.replace(/^\w+\//, "")),
      };
    }
    if (what === "found") return findApps();
    if (what === "all") return app("catalogue");
    if (what === "sync") return sync(body.space, body.link);
    runs(who, "connect that");
    if (what === "connect") return app("connect", { app: body.app, back: `${from}?connected` });
    if (what === "forget") {
      await app("forget", { app: body.app });
      return findApps();
    }
    throw new Refused(`there's nothing called ${what}`);
  }

  /** An app's own picture, from whoever keeps them. It says when it has none. */
  async function picture(name: string) {
    if (name === "opencode")
      return new Response(Bun.file(new URL("../ui/opencode.svg", import.meta.url)));
    const r = /^\w+$/.test(name)
      ? await fetch(`${process.env.RAEA_LOGOS ?? "https://logos.composio.dev/api"}/${name}`, {
          signal: AbortSignal.timeout(20e3),
        }).catch(() => undefined)
      : undefined;
    if (!r?.ok || r.headers.has("x-logo-fallback"))
      return new Response(null, { status: 404, headers: { "cache-control": "max-age=86400" } });
    return new Response(await r.arrayBuffer(), {
      headers: {
        "content-type": r.headers.get("content-type") ?? "image/svg+xml",
        "cache-control": "max-age=604800",
        "content-security-policy": "sandbox",
      },
    });
  }

  let minutes = 0,
    looking = false;
  const starter = setInterval(
    async () => {
      if (looking || settings().paused) return;
      looking = true;
      try {
        await starts(minutes++ % 5 === 0 && has("apps"));
        if (minutes % 1440 === 1) for (const s of spacesIn(root)) tidy(join(root, s));
        if (has("apps"))
          for (const s of spacesIn(root)) {
            if (due(join(root, s))) {
              await readAds(join(root, s));
              await verdicts(s).catch((e) => console.error(`no verdict: ${e.message}`));
            }
            if (minutes % 15 === 1)
              for (const l of told(join(root, s, "space.md")).lists.folders ?? []) await sync(s, l);
          }
      } catch (e: any) {
        console.error(`nothing could be started: ${e.message}`);
      }
      looking = false;
    },
    +(process.env.RAEA_MINUTE ?? 60e3),
  );
  // whoever something waits for is told, once it has waited a little
  const telling = setInterval(async () => {
    if (!has("mail") && !connected.some((a) => a.id === "slack")) return;
    try {
      for (const key of await write(root, news(root, failed), (k) => !!seen.get(k))) saw.run(key);
    } catch (e: any) {
      console.error(`nobody could be told: ${e.message}`);
    }
  }, 60e3);

  /** What only somebody who runs the workspace may write: who's in it and what it may spend. Their own page is
   *  anyone's, but for what lets them in. */
  const allowed = async (who: Who, at: string, req: Request) => {
    const [folder, name] = relative(root, at).split(sep),
      own = folder === "people" && name?.replace(/\.\w+$/, "") === who.person;
    if (who.admin || (name && folder !== "people")) return req;
    if (own && !/\.md$/i.test(name)) return req;
    const text = await req.text(),
      // written any way that's read as one of them
      lets = (t: string) => t.match(/^\s*(email|role|spaces|archived)\s*:.*$/gm)?.join() ?? "";
    if (!own || lets(text) !== lets(existsSync(at) ? readFileSync(at, "utf8") : ""))
      runs(who, "change that");
    return text;
  };
  /** Where a link to one project leads, if it's one that still works. */
  const links = new Map<string, [space: string, project: string]>();
  function linked(token?: string) {
    // one that was never shared has no link either, and that isn't a match
    if (!token) return;
    const had = links.get(token),
      all = had
        ? [had]
        : spacesIn(root)
            .filter((space) => existsSync(join(root, space, "raea.db")))
            .flatMap((space) =>
              projectsIn(join(root, space)).projects.map((x): [string, string] => [space, x.name]),
            ),
      is = all.find(
        ([space, project]) =>
          existsSync(join(root, space, project)) &&
          !told(join(root, space, project, "brief.md")).archived &&
          read(space, project, (p) => shared(p.log())?.token === token),
      );
    if (is) links.set(token, is);
    return is;
  }
  /** Says what came of each test, once it's sure, or when it's been two weeks and it isn't. */
  async function verdicts(space: string) {
    for (const { name } of projectsIn(join(root, space)).projects) {
      const { test, report } = await command("trial", [], {}, join(root, space, name));
      if (!test || !report || (!test.won && test.days < TESTED)) continue;
      const key = `trial ${space}/${name} ${test.won ? test.sides[0].value : "early"}`,
        to = join(root, space, `${name}-result`);
      if (seen.get(key)) continue;
      mkdirSync(to, { recursive: true });
      if (!existsSync(join(to, "brief.md")))
        await Bun.write(
          join(to, "brief.md"),
          `---\nname: Which ${test.by} is better\n---\nWhat came of testing it in ${told(join(root, space, name, "brief.md")).title}.\n`,
        );
      await Bun.write(join(to, "report.md"), report);
      const { id } = await command("made", ["report.md"], {}, to),
        p = projectAt(space, basename(to));
      // it's to be read, and there's nothing in it for anybody to approve
      await p.edit({ by: "agent", who: "raea" }, () => [{ op: "approve", on: id }]);
      p.close();
      saw.run(key);
      tell({ changed: space });
    }
  }
  /** What a space says of itself, and who it's for. */
  const behind = (space: string) => {
    const its = told(join(root, space, "space.md"));
    return { its, brand: identities(root).find((i) => i.name === whose(its)) };
  };
  /** What a page is told that's only for somebody with a link: whose it is, and none of what's in it. */
  const outer = (space: string, person: string, projects: object[], more: object = {}) => {
    const { its, brand } = behind(space);
    return {
      guest: true,
      name: settings().name,
      logo: settings().logo,
      person,
      admin: false,
      agent: "",
      paused: false,
      spent: {},
      used: { month: 0, by: {} },
      accounts: {},
      identities: brand ? [{ name: brand.name, title: brand.title, logo: at(brand.logo) }] : [],
      ...Object.fromEntries(
        ["agents", "people", "skills", "products", "steps", "starts", "jobs"].map((k) => [k, []]),
      ),
      spaces: [
        {
          ...its,
          name: space,
          text: "",
          lists: {},
          factors: {
            ...(its.factors.logo && { logo: its.factors.logo }),
            ...(brand && { identity: brand.name }),
          },
          projects,
        },
      ],
      ...more,
    };
  };
  /** The pictures anybody with a link may see: whose it is, and who it's from. */
  const logos = (space: string) => {
    const { its, brand } = behind(space),
      { logo } = its.factors;
    return [settings().logo, logo && `${space}/${logo}`, brand && at(brand.logo)];
  };
  /** A file, or a small still of one, once it's known that whoever asks may see it. */
  async function shown(at: string, url: URL) {
    if (url.searchParams.has("still") && existsSync(at))
      return new Response(new Uint8Array(await still(at, +url.searchParams.get("still")!)), {
        headers: { "content-type": "image/jpeg", "cache-control": "max-age=31536000" },
      });
    if (existsSync(at) && statSync(at).isDirectory())
      return json(readdirSync(at).filter((f) => !f.startsWith(".")));
    const file = Bun.file(at);
    return (await file.exists())
      ? // a page somebody made runs, and can't reach anything here
        new Response(file, { headers: { "content-security-policy": "sandbox allow-scripts" } })
      : nothing("no such file");
  }
  /** The most one address starts in a day. */
  const MOST = 50;
  const asked = new Map<string, number>();
  /** A product's form for somebody outside, or for another app to send to: they see that, and nothing that's here. */
  async function asking(req: Request, way: ways.Start, what: string, rest: string[]) {
    const bad = ways.wrong(root, way);
    if (bad) return nothing("This isn’t open at the moment.");
    if (req.method === "GET") {
      if (PAGE.includes(what)) return page(what);
      const product = flow(root).products.find((x) => x.name === way.product);
      if (what === "files" && logos(way.space).includes(rest.join("/")))
        return new Response(Bun.file(inside(...rest)));
      if (what !== "api") return nothing();
      if (rest[0] === "events") return hearing(() => false);
      if (rest[0]) return json([]);
      return json(
        outer(way.space, CLIENT, [], {
          form: { title: way.title, product: product?.name },
          products: product
            ? [
                {
                  ...product,
                  text: "",
                  path: [],
                  differs: [],
                  picture: undefined,
                  budget: undefined,
                },
              ]
            : [],
        }),
      );
    }
    if (req.method !== "POST" || (what && what !== "api")) return nothing();
    const body = await little(req, 100_000),
      key = `${way.name} ${new Date().toISOString().slice(0, 10)}`,
      n = asked.get(key) ?? 0;
    if (n >= MOST)
      return json({ error: "That’s all it takes in one day. Try again tomorrow." }, 429);
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Refused("send it as { name, text }");
    const f =
        what === "api"
          ? { ...ways.sent(root, way, { ...body.said, name: body.name }) }
          : ways.sent(root, way, body),
      missing = what === "api" && ways.missing(root, f);
    if (missing) throw new Refused(`It needs an answer first: ${missing}`);
    // counted before it's begun, so that many at once are no way round it
    asked.set(key, n + 1);
    const { project } = await starting(way.space, f, way.by ?? "", { start: way.name }, false);
    return json({ project });
  }
  const resting = new Map<
    string,
    { at: number; is: Promise<ReturnType<typeof drawn> | undefined> }
  >();
  /** The research a report rests on: the posts it names, and none of what else the space knows. */
  function rests(space: string, project: string, videos = read(space, project, theirs)) {
    const from = inside(space, project),
      made = videos.flatMap((v) => v.versions.at(-1) ?? []).filter((r) => /\.md$/.test(r.file)),
      key = `${space}/${project} ${made.map((r) => r.id)}`,
      had = resting.get(key);
    // a page of it asks for each picture, and what they rest on takes a while to read
    if (had && had.at > Date.now() - 30e3) return had.is;
    const is = (async () =>
      made.length
        ? drawn(
            made.map((r) => readFileSync(join(from, r.file), "utf8")).join("\n\n"),
            (await command("learn", [], {}, from)) as Learned,
          )
        : undefined)();
    if (resting.size > 50) resting.clear();
    resting.set(key, { at: Date.now(), is });
    return is;
  }
  const watchers = (space: string, named: { from: string }[] = []) =>
    watching(join(root, space))
      .filter((w) => named.some((r) => r.from.endsWith(`/research/${w.name}`)))
      .map((w) => ({ ...w, posts: [] }));
  type To = [space: string, project: string];
  /** What a page is told for somebody who's to see these projects, and nothing else. */
  async function faced(all: To[], person: string, more: object = {}) {
    const each = await Promise.all(
      [...new Set(all.map(([space]) => space))].map(async (space) => {
        const its = all.filter((x) => x[0] === space),
          named = await Promise.all(its.map(async (x) => (await rests(...x))?.named ?? [])),
          is = outer(
            space,
            person,
            its.map(([, project]) => {
              const { title, factors } = told(join(root, space, project, "brief.md"));
              return { name: project, title, archived: false, text: "", factors, lists: {} };
            }),
            more,
          );
        Object.assign(is.spaces[0], { watching: watchers(space, named.flat()) });
        return is;
      }),
    );
    return {
      ...(each[0] ?? { ...outer("", person, [], more), spaces: [] }),
      spaces: each.flatMap((x) => x.spaces),
      identities: [...new Map(each.flatMap((x) => x.identities).map((x) => [x.name, x])).values()],
    };
  }
  /** Somebody at a client, signed in: what a link to each project they were sent would show, in one place. */
  async function client(
    req: Request,
    url: URL,
    [what = "", ...rest]: string[],
    { title, spaces }: { title: string; spaces: string[] },
  ) {
    if (req.method === "GET" && PAGE.includes(what)) return page(what);
    const who = guestOf(title),
      sent = spacesIn(root)
        .filter((space) => spaces.includes(space) && existsSync(join(root, space, "raea.db")))
        .flatMap((space) =>
          projectsIn(join(root, space))
            .projects.filter((x) => !x.archived && read(space, x.name, (p) => shared(p.log())))
            .map((x): To => [space, x.name]),
        );
    if (what === "files") {
      // whose workspace it is, for somebody who hasn't been sent anything yet
      if (req.method === "GET" && rest.length === 1 && rest[0] === settings().logo)
        return shown(join(root, rest[0]), url);
      // a logo or a post a report rests on is there by any project that shows it
      for (const to of sent.filter(
        ([space, project]) =>
          rest[0] !== space || rest[1] === project || rest[1] === "research" || rest.length === 2,
      )) {
        const r = await viewed(req, url, to, who, [what, ...rest]);
        if (r.status !== 404) return r;
      }
      return nothing("no such file");
    }
    if (what !== "api") return nothing();
    if (!rest[0]) return json(await faced(sent, who, { signed: true, name: settings().name }));
    if (rest[0] === "events")
      return hearing((w) => sent.some(([space]) => space === w.changed) && { changed: w.changed });
    if (req.method !== "POST") return nothing();
    const body = await little(req, 5e6),
      to = sent.find(([space, project]) => space === rest[0] && project === body?.project);
    return to ? viewed(req, url, to, who, [what, ...rest], body) : nothing();
  }
  /** Whoever something is made for: they see what they were sent, and say what they think of it. Nothing that's said
   *  among those who made it is ever told them. */
  async function guest(req: Request, url: URL, [token, what = "", ...rest]: string[]) {
    const way = token && ways.starts(root).find((s) => s.link === token && !s.archived);
    if (way) return asking(req, way, what, rest);
    const to = linked(token);
    if (!to) return nothing("This link has ended. Ask whoever sent it for a new one.");
    const who = guestOf(decodeURIComponent(req.headers.get("x-raea-guest") ?? ""));
    return viewed(req, url, to, who, [what, ...rest]);
  }
  /** One project as they see it, whether they came by a link or signed in. */
  async function viewed(
    req: Request,
    url: URL,
    [space, project]: To,
    who: string,
    [what, ...rest]: string[],
    body?: any,
  ): Promise<Response> {
    if (req.method === "GET" && PAGE.includes(what)) return page(what);
    const from = inside(space, project),
      [log, videos] = read(space, project, (p) => [p.log(), theirs(p)]);
    const said = async () => {
      const { notes } = (await command("note", [], {}, from)) as { notes: any[] };
      return notes
        .filter((n) => n.who.startsWith(CLIENT))
        .map((n) => ({
          ...n,
          now: undefined,
          after: undefined,
          answers: n.answers.length ? [{ op: "answer", by: "agent", text: "" }] : [],
        }));
    };
    if (what === "files") {
      const file = rest.slice(2).join("/"),
        whole = rest.join("/"),
        named = rest[1] === "research" ? (await rests(space, project, videos))?.named : undefined,
        logo =
          logos(space).includes(whole) ||
          named?.some((r) =>
            [r.picture, ...(r.files ?? [])].some((f) => f && `${r.from}/${f}` === whole),
          ) ||
          watchers(space, named).some(
            (w) => w.logo && `${space}/research/${w.name}/${w.logo}` === whole,
          );
      if (
        !logo &&
        !(
          rest[0] === space &&
          rest[1] === project &&
          (videos.some((v) => v.versions.some((r) => r.file === file)) ||
            (await said()).some((n) => n.picture === file))
        )
      )
        return nothing("no such file");
      const at = inside(...rest);
      if (req.method !== "GET" || hidden(relative(root, at))) return nothing("no such file");
      return shown(at, url);
    }
    if (what !== "api") return nothing();
    if (rest[0] === "events") return hearing((w) => w.changed === space && { changed: space });
    if (rest[0] === "workspaces") return json([]);
    if (rest[0] === "screens") return json({ of: [] });
    if (!rest[0]) return json(await faced([[space, project]], who));
    const [, name] = rest,
      {
        args = [],
        on,
        ink,
        in: of,
      } = body ?? (req.method === "POST" ? await little(req, 5e6) : {}),
      seen = (r: string) => videos.some((v) => v.versions.some((x) => `r${x.id}` === `${r}`));
    if (rest[0] !== space) return nothing();
    if (name === "videos") return json(videos);
    if (name === "learn") {
      const its = await rests(space, project, videos);
      if (!its) return nothing();
      return json({
        research: [...its.named, ...its.counted],
        heard: its.heard,
        proposed: { research: [], meanings: {} },
        left: { research: [], meanings: {}, factors: [] },
        meanings: {},
        liked: [],
        passed: [],
        loose: [],
      });
    }
    if (name === "log") return json([]);
    if (name === "stage") return json({ path: [], asks: [] });
    if (name === "note" && !args.length) return json({ notes: await said() });
    if (!["note", "undo", "approve"].includes(name)) return nothing();
    if (who === CLIENT) throw new Refused("say who you are first");
    if (name === "note") {
      if (!seen(on)) throw new Refused("that video isn't here any more");
      if (args.join("").length > 5000) throw new Refused("that's too long for one comment");
      return json(await command("note", args, { on, ink, in: of, person: who }, from));
    }
    if (name === "undo") {
      const e = log.find((e) => `${e.id}` === `${args[0]}`);
      if (e?.who !== who || !["note", "approve"].includes(e.op))
        throw new Refused("that isn't yours to take back");
      return json(await command("undo", [args[0]], { person: who }, from));
    }
    if (!args.every(seen)) throw new Refused("that video isn't here any more");
    await approves(space, project, who, args);
    return json({});
  }
  /** Somebody it's for says yes. Once that's to everything it goes on, as the workspace's own steps say. */
  async function approves(space: string, project: string, who: string, videos: string[]) {
    await command("approve", videos, { person: who }, inside(space, project));
    const done = read(
      space,
      project,
      (p) =>
        now(stage(p))?.by === "client" &&
        theirs(p).every((v) => v.standing === "approved") &&
        !left(p),
    );
    if (done) await ask(space, "step", { project }, who);
  }
  /** What a page is told for as long as it's open. `hears` says how to stop. */
  const streaming = (hears: (page: (what: object) => void) => () => void) => {
    let stop: () => void;
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(": here\n\n");
          stop = hears((what) => c.enqueue(`data: ${JSON.stringify(what)}\n\n`));
        },
        cancel: () => stop(),
      }),
      { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } },
    );
  };
  /** What happens here, as it does. */
  const hearing = (of: (what: any) => object | false = (w) => w) =>
    streaming((page) => {
      const mine = (w: object) => {
        const is = of(w);
        if (is) page(is);
      };
      listeners.add(mine);
      return () => listeners.delete(mine);
    });
  const program = programmed(root);
  async function answer(
    req: Request,
    url: URL,
    [what, space, ...rest]: string[],
    who: Who,
  ): Promise<Response> {
    try {
      if (what === "for") return await guest(req, url, [space, ...rest]);
      // a client's own program, which only the door can say it is. On a computer of your own it's raea generate
      if (what === "v1" && socket) {
        const name = req.headers.get("x-raea-program");
        if (!name) return json({ error: "it needs a key" }, 401);
        const most = +(req.headers.get("x-raea-most") ?? 0) || Number.POSITIVE_INFINITY;
        return await program(req, url, [space, ...rest], { name, most } as Program);
      }
      if (socket && !who.person) return json({ error: "sign in first" }, 401);
      const them = pages(root, "people").find((x) => x.name === who.person);
      if (!who.admin && (!them || them.archived)) return json({ error: "sign in first" }, 401);
      if (them && !who.admin && (them.role?.toLowerCase() === "client" || them.spaces.length))
        return await client(
          req,
          url,
          [what, space, ...rest].filter((x) => x !== undefined),
          them,
        );
      if (what === "files") {
        const at = inside(space, ...rest);
        if (/\.db/i.test(basename(at)) && hidden(basename(at)))
          throw new Refused("ask for that by a command");
        if (hidden(relative(root, at))) throw new Refused("that isn't anybody's to see");
        if (req.method === "PUT") {
          const body = await allowed(who, at, req);
          mkdirSync(dirname(at), { recursive: true });
          // a big one comes in parts, one after another, and is what it is when the last is here
          const [from, size] = (req.headers.get("x-raea-part") ?? "").split("/").map(Number),
            part = join(dirname(at), `.${basename(at)}.part`);
          if (!size) await Bun.write(at, body as Request);
          else {
            if (from) {
              if (!existsSync(part) || statSync(part).size !== from)
                throw new Refused("a part of it went missing: send it again");
            } else rmSync(part, { force: true });
            appendFileSync(part, new Uint8Array(await req.arrayBuffer()));
            if (statSync(part).size >= size) renameSync(part, at);
          }
          return json({ file: relative(root, at) });
        }
        return shown(at, url);
      }
      if (req.method === "GET" && PAGE.includes(what)) return page(what);
      if (what !== "api") return nothing();
      if (!space) return json(await everything(who));
      if (space === "workspaces") return json([]);
      if (space === "screens") return json({ of: [] });
      if (space === "events") return hearing();
      if (space === "logos") return picture(`${rest[0]}`);
      // whose models it makes things with. Behind the door, it's the door that has the keys
      if (space === "makers" && !socket)
        return json(await kept("makers", req, { file: KEYS(), of: "", by: who.person, far: true }));
      if (space === "programs" && !socket) return json([]);
      // what only this workspace has, and a change to it
      if (space === "own") {
        runs(who, "do that");
        if (req.method === "GET") return json(await own());
        const { at, name, value } = await req.json();
        await choose(who.person, `${at}`, `${name}`, value);
        return json({});
      }
      // the phone's screen, and what somebody does on it
      if (space === "phone") {
        runs(who, "do that");
        return await phone(rest[0], req.method === "POST" ? await req.json() : undefined);
      }
      // a video as it is now, while somebody watches it
      if (rest[0] === "live") {
        const dir = inside(spaceAt(space), url.searchParams.get("project") ?? "");
        if (dirname(dir) !== inside(space) || !existsSync(join(dir, "brief.md"))) return nothing();
        const of = url.searchParams.get("in") ?? "";
        if (rest[1] !== "film") return streaming((page) => live.watch(dir, of, page));
        const film = live.film(dir, of);
        return film
          ? new Response(film, {
              headers: {
                "content-type": "application/json",
                "content-encoding": "gzip",
                "cache-control": "no-store",
              },
            })
          : nothing();
      }
      if (rest[0] === "pieces" && req.method === "GET") {
        if (!/^[0-9a-f]{32}\.(mp4|m4a)$/.test(rest[1] ?? "")) return nothing();
        const piece = Bun.file(join(spaceAt(space), ".pieces", rest[1]));
        return (await piece.exists())
          ? new Response(piece, {
              headers: { "cache-control": "private, max-age=31536000, immutable" },
            })
          : nothing();
      }
      if (req.method !== "POST") return json({ error: "a command is a POST" }, 405);
      if (space === "stop") return json(stop(+rest[0]));
      // for the agents outside raea, on somebody's own computer
      if (space === "show" && !socket) {
        const { at } = await req.json();
        inside(`${at}`);
        tell({ show: `${at}` });
        return json(null);
      }
      if (space === "apps")
        return json(
          await other(rest[0], await req.json(), who, process.env.RAEA_AT ?? `${url.origin}/`),
        );
      if (space === "signin") {
        runs(who, "sign it in");
        return json(await signing(rest[0], await req.json()));
      }
      if (rest[0] === "ideate") {
        const at = { root, space: basename(spaceAt(space)), who: who.person, connected };
        return rest[1] === "voice"
          ? json(await voice(at, await req.json()))
          : ideate(at, await req.json());
      }
      if (rest[0] === "new") return json(await starting(space, await req.json(), who.person));
      return json(await ask(space, rest[0], await req.json(), who.person));
    } catch (e: any) {
      if (e instanceof Refused || e instanceof SyntaxError || e instanceof URIError)
        return json({ error: e.message }, 400);
      console.error(e);
      return json({ error: "raea went wrong: its own log says how" }, 500);
    }
  }
  next();
  return {
    answer,
    stop() {
      watcher.close();
      clearInterval(telling);
      clearInterval(starter);
      stopSignIns();
      live.stop();
      for (const child of running.values()) halt(child);
      running.clear();
      db.close();
    },
  };
}
export function serve(
  root: string,
  {
    port = 4100,
    person = process.env.USER ?? process.env.USERNAME ?? "you",
    socket,
  }: { port?: number; person?: string; socket?: string } = {},
) {
  root = real(root);
  // the folder is one workspace, unless there are workspaces in it
  if (workspacesIn(root).length || process.env.RAEA_URL)
    return door(root, { port, person, socket });
  const w = workspace(root, !!socket),
    server = listen({ port, socket }, async (req) => {
      const url = new URL(req.url),
        path = url.pathname.split("/").slice(1).map(decodeURIComponent);
      // only the door has the socket, and it says who's there
      if (socket)
        return w.answer(req, url, path, {
          person: decodeURIComponent(req.headers.get("x-raea-person") ?? ""),
          admin: req.headers.get("x-raea-admin") === "yes",
          email: req.headers.get("x-raea-email") ?? undefined,
        });
      return (
        (await served(url.pathname)) ??
        strange(req) ??
        w.answer(req, url, path, { person, admin: true })
      );
    });
  return {
    url: socket ?? `${server.url}`,
    stop() {
      w.stop();
      server.stop(true);
    },
  };
}
