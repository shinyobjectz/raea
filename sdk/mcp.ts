// raea for the agents outside it (Claude Code, Codex, Cursor): raea mcp. The same commands as anywhere else, a look at a
// frame, and raea's window opened on something. Only on this computer, and only in one workspace; what a person decides
// isn't offered. What they're told of it is skills/raea/mcp.md.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { COMMANDS } from "./edit/commands.ts";
import { projectsIn, Refused, spacesIn } from "./edit/project.ts";
import { dirname, home, join, real, resolve, sep } from "./path.ts";

const OPEN = join(home(), "open.json"),
  CLI = fileURLToPath(new URL("cli.mjs", import.meta.url)),
  SKILL = fileURLToPath(new URL("../skills/raea/", import.meta.url)),
  /** What a person says, and what goes out of here. */
  THEIRS = ["approve", "read", "share"],
  MORE = ["render", "help", "audio", "cues", "sample", "foley"];
/** Where raea is open: its page, and the workspace. */
type Open = { url: string; root: string };

/** Has a raea that's open on this computer be found by those outside it. */
export function opened(is: Open) {
  mkdirSync(dirname(OPEN), { recursive: true });
  writeFileSync(OPEN, JSON.stringify(is));
}
const open = (): Open | undefined =>
  existsSync(OPEN) ? JSON.parse(readFileSync(OPEN, "utf8")) : undefined;

/** Puts how raea is used where agents on this computer look for it, or in a folder's own. */
export function skill(folder = homedir()): string[] {
  const put: string[] = [];
  for (const of of [".claude", ".agents", ".codex"]) {
    const at = join(folder, of, "skills", "raea"),
      mark = join(at, ".raea");
    if (existsSync(at) && !existsSync(mark)) {
      // one from before 0.3 would have an agent write for that, so it's put by, whole
      const was = join(at, "SKILL.md");
      if (!existsSync(was) || !/Render Anything Engine/.test(readFileSync(was, "utf8")))
        // and one that came from somewhere else is somebody's
        throw new Refused(`there's a skill called raea in ${at} already: move it away first`);
      const by = join(folder, ".raea", "skills-before-0.3", of);
      mkdirSync(dirname(by), { recursive: true });
      renameSync(at, existsSync(by) ? `${by}-${Date.now()}` : by);
    }
    rmSync(at, { recursive: true, force: true });
    mkdirSync(at, { recursive: true });
    for (const page of ["SKILL.md", "audio.md"]) cpSync(join(SKILL, page), join(at, page));
    writeFileSync(mark, "raea skill put this here, and replaces it\n");
    put.push(at);
  }
  return put;
}

/** What an agent's told first, and then of each tool, by its name. */
const words = () => {
  const [intro, ...of] = readFileSync(join(SKILL, "mcp.md"), "utf8").split(/^## /m);
  return {
    intro: intro.trim(),
    of: Object.fromEntries(of.map((p) => p.trim().split(/\n+([^]*)/))),
  };
};
const text = { type: "string" },
  folder = { ...text, description: "Its folder in the workspace: space, or space/project" };
const TOOLS: Record<string, object> = {
  where: {},
  run: { folder, line: { type: "array", items: text } },
  look: {
    folder,
    file: text,
    at: { ...text, description: "The moment, as 0:14.5" },
  },
  show: { folder },
};

/** Answers one agent, over what it wrote to and what it hears. */
export async function mcp(given: string | undefined) {
  const at = given ?? open()?.root;
  if (!at || !existsSync(at))
    throw new Refused("start raea serve first, or say which workspace: raea mcp FOLDER");
  const root = real(resolve(at)),
    { intro, of } = words();
  let who = "agent";
  const said = (text: string) => ({ type: "text", text });
  const inside = (base: string, f = "") => {
    const to = resolve(base, f);
    if (!`${real(to)}${sep}`.startsWith(root + sep))
      throw new Refused(`${f} is outside the workspace, ${root}`);
    return to;
  };
  /** A folder it names, which is a space or a project in one. */
  const place = (f: unknown) => {
    const to = inside(root, `${f ?? ""}`);
    if (to === root || !existsSync(to)) throw new Refused(`there's no ${f} here: where lists them`);
    return to;
  };
  const raea = async (cwd: string, l: string[]) => {
    const p = Bun.spawn([process.execPath, CLI, ...l], {
        cwd,
        env: { ...process.env, RAEA_AGENT: who, RAEA_PERSON: undefined },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      }),
      [says, wrong] = await Promise.all([
        new Response(p.stdout).text(),
        new Response(p.stderr).text(),
      ]);
    if (await p.exited) throw new Refused(`${says}\n${wrong}`.trim());
    return says.trim() || wrong.trim() || "Done.";
  };
  const DOES: Record<string, (a: any) => Promise<object>> = {
    async where() {
      const all = spacesIn(root).flatMap((s) => [
        s,
        ...projectsIn(join(root, s)).projects.map((p) => `${s}/${p.name}`),
      ]);
      return said([`Workspace: ${root}`, ...all].join("\n"));
    },
    async run({ folder, line: l }) {
      const cwd = place(folder);
      if (!Array.isArray(l) || !l.length) throw new Refused("line is a command, as a list");
      const [command, ...args] = l.map(String);
      if (command === "help" && args[0] === "skill")
        return said(readFileSync(join(SKILL, "SKILL.md"), "utf8"));
      if (THEIRS.includes(command) || args.some((a) => /^--person(=|$)/.test(a)))
        throw new Refused(`raea ${command} is for a person: ask them to do it in raea's window`);
      if (!Object.hasOwn(COMMANDS, command) && !MORE.includes(command))
        throw new Refused(`there's no command ${command}: help lists them`);
      // anything it hands over that's a file is one of the workspace's
      for (const a of args.map((a) => a.replace(/^(--)?\w+=|^-\w/, "")))
        if (/^(\/|~|\w:[\\/])|(^|[\\/])\.\.([\\/]|$)/.test(a) || existsSync(resolve(cwd, a)))
          inside(cwd, a);
      return said(await raea(cwd, [command, ...args]));
    },
    async look({ folder, file, at }) {
      const cwd = place(folder),
        from = inside(cwd, `${file ?? "scene.tsx"}`),
        dir = mkdtempSync(join(tmpdir(), "raea-look-")),
        still = join(dir, "a.png"),
        out = join(dir, "a.jpg"),
        // as 0:14.5, or 14.5
        seconds = `${at ?? 0}`.split(":").reduce((n, x) => n * 60 + +x, 0);
      if (!Number.isFinite(seconds)) throw new Refused("at is a moment, as 0:14.5");
      try {
        const scene = /\.tsx$/.test(from);
        if (scene) await raea(cwd, ["render", from, still, "--at", `${at ?? "0:00"}`]);
        const p = Bun.spawnSync([
          ...["ffmpeg", "-v", "error"],
          ...(scene ? ["-i", still] : ["-ss", `${seconds}`, "-i", from]),
          ...["-frames:v", "1", "-vf", "scale=960:960:force_original_aspect_ratio=decrease"],
          ...["-q:v", "4", out],
        ]);
        if (p.exitCode || !existsSync(out))
          throw new Refused(`there's no picture there: ${p.stderr}`.trim());
        return {
          type: "image",
          mimeType: "image/jpeg",
          data: readFileSync(out).toString("base64"),
        };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    async show({ folder }) {
      const to = place(folder).slice(root.length + 1),
        is = open(),
        r =
          is &&
          real(is.root) === root &&
          (await fetch(new URL("api/show", is.url), {
            method: "POST",
            body: JSON.stringify({ at: to }),
            signal: AbortSignal.timeout(5e3),
          }).catch(() => undefined));
      if (!r || !r.ok) throw new Refused("raea isn't open on this workspace: ask them to open it");
      return said(`It's showing ${to}.`);
    },
  };
  const answer = async (m: any): Promise<object | undefined> => {
    if (m.method === "initialize") {
      who = `${m.params?.clientInfo?.name ?? "agent"}`.replace(/[^\w -]/g, "").slice(0, 40);
      return {
        protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "raea", version: "2" },
        instructions: intro,
      };
    }
    if (m.method === "ping") return {};
    if (m.method === "tools/list")
      return {
        tools: Object.entries(TOOLS).map(([name, properties]) => ({
          name,
          description:
            name === "run"
              ? `${of.run}\n\n${Object.values(COMMANDS)
                  .filter((c) => !THEIRS.includes(c.split(" ")[0]))
                  .map((c) => c.replace(/ {2,}/, ": "))
                  .join("\n")}`
              : of[name],
          inputSchema: {
            type: "object",
            properties,
            required: Object.keys(properties).filter((k) => ["folder", "line"].includes(k)),
          },
          annotations: { readOnlyHint: name !== "run", openWorldHint: false },
        })),
      };
    if (m.method === "tools/call") {
      if (!Object.hasOwn(DOES, m.params?.name)) return;
      try {
        return { content: [await DOES[m.params.name](m.params.arguments ?? {})] };
      } catch (e: any) {
        return { isError: true, content: [said(e.message)] };
      }
    }
  };
  const say = (o: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`),
    busy = new Set<Promise<unknown>>();
  for await (const l of createInterface({ input: process.stdin })) {
    if (!l.trim()) continue;
    let m: any;
    try {
      m = JSON.parse(l);
    } catch {
      say({ id: null, error: { code: -32700, message: "that isn't JSON" } });
      continue;
    }
    if (m.id === undefined) continue;
    const does: Promise<unknown> = answer(m)
      .then((result) =>
        say(
          result
            ? { id: m.id, result }
            : { id: m.id, error: { code: -32601, message: `${m.method} isn't offered` } },
        ),
      )
      .finally(() => busy.delete(does));
    busy.add(does);
  }
  await Promise.all(busy);
}
