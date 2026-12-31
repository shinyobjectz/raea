// The agent that does a project's work: raea work. Any agent that speaks ACP (agentclientprotocol.com) will do, on the
// sign-in it already has here. It asks before it runs or changes anything, and it's answered the same whichever it is:
// raea, and the project's own files. That keeps an honest agent in its place; what holds one that isn't is the container
// it's in, since a scene is code.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, delimiter, dirname, found, home, join, real, resolve, sep } from "./path.ts";
import { fileURLToPath } from "node:url";
import { muddled } from "./edit/learned.ts";
import { learned, missed, Refused, start } from "./edit/project.ts";
import { SECRET } from "./outside.ts";
import { cost } from "../zoo/prices.ts";
import { meter } from "./budget.ts";
import { own } from "./own.ts";
import { type May, OWN, relay } from "./relay.ts";
import { sandboxed, walls } from "./wall.ts";

type Agent = {
  /** what it runs as here, if it's installed */
  program: string;
  /** what speaks ACP for it, which raea fetches the first time, or how it does so itself */
  bridge: string | string[];
  /** the way of working in which it asks first, for one that isn't told to by `env` */
  asks?: string;
  /** the same where no sandbox can hold it, for one that would else rely on its own */
  unheld?: string;
  /** its sandbox holds whatever it runs, where there's one, and it only asks to be let out for raea render and check */
  held?: boolean;
  /** what tells the bridge where the program is */
  env?: (program: string) => Record<string, string>;
  /** what its session is given: none of the settings of whoever's computer it is, and where it may read and write */
  meta?: (space: string) => object;
};
const HOME = home(),
  SECRETS = ["~/.ssh", "~/.aws", "~/.claude", "~/.codex", "~/.config"];
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url)),
  read = (name: string) => readFileSync(here(`../skills/raea/${name}`), "utf8");
export const AGENTS: Record<string, Agent> = {
  claude: {
    program: "claude",
    bridge: "@agentclientprotocol/claude-agent-acp@0.120.1",
    asks: "default",
    held: true,
    env: (p) => ({ CLAUDE_CODE_EXECUTABLE: p }),
    meta: (space) => ({
      claudeCode: {
        options: {
          settingSources: [],
          strictMcpConfig: true,
          tools: ["Bash", "PowerShell", "Read", "Edit", "Write"],
          // its shell is held by the system itself, all but raea render and check, since a sandbox has no graphics chip.
          // where there's no such thing it asks before each, and may run raea only
          sandbox: sandboxed() && {
            enabled: true,
            failIfUnavailable: true,
            autoAllowBashIfSandboxed: true,
            allowUnsandboxedCommands: false,
            excludedCommands: ["raea render *", "raea check *"],
            network: { allowMachLookup: ["*"] },
            filesystem: {
              allowWrite: [space, HOME],
              denyRead: ["~", ...SECRETS],
              allowRead: [
                space,
                ...["identities", "skills", "workflow", "workspace.md"].map((d) =>
                  join(dirname(space), d),
                ),
                HOME,
                here(".."),
                dirname(process.execPath),
              ],
            },
          },
        },
      },
    }),
  },
  codex: {
    program: "codex",
    bridge: "@agentclientprotocol/codex-acp@2.18.0",
    asks: "workspace-write",
    unheld: "external-sandbox",
    env: (p) => ({ CODEX_PATH: p, CODEX_ACP_EXTERNAL_SANDBOX: "true" }),
  },
  // works with no account too, on models that are free
  opencode: {
    program: "opencode",
    bridge: ["acp"],
    env: () => ({
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        permission: { "*": "ask" },
        share: "disabled",
        autoupdate: false,
      }),
    }),
  },
  // Google's, on a Gemini plan
  gemini: {
    program: "agy",
    bridge: ["acp"],
    asks: "default",
  },
  kimi: { program: "kimi", bridge: ["acp"], asks: "default" },
  // on a key of its own, which its program is given
  qwen: { program: "qwen", bridge: ["--acp"], asks: "default" },
};
/** What raea can fetch for somebody who has none of them, from whoever makes it. */
export const FETCHED: Record<string, string> = {
  claude: "@anthropic-ai/claude-code",
  codex: "@openai/codex",
  opencode: "opencode-ai",
};
const kept = (name: string) => join(HOME, "agents", `${name}-here`);
/** The agents there are here: one that was fetched is found like any other. */
export function agents() {
  const at = process.env.PATH!.split(delimiter);
  for (const name of Object.keys(FETCHED)) {
    const file = join(kept(name), "at");
    if (!existsSync(file)) continue;
    const dir = readFileSync(file, "utf8");
    if (!at.includes(dir)) at.push(dir);
  }
  process.env.PATH = at.join(delimiter);
  return Object.keys(AGENTS).filter((a) => found(AGENTS[a].program));
}
/** Adds a package in a folder of its own, and gives what was said if it couldn't be. */
async function add(at: string, ...how: string[]): Promise<string | undefined> {
  await Bun.write(join(at, "package.json"), "{}");
  const p = Bun.spawn([process.execPath, "add", "--exact", ...how], {
      cwd: at,
      stdout: "ignore",
      stderr: "pipe",
      timeout: 15 * 60e3,
    }),
    said = await new Response(p.stderr).text();
  return (await p.exited) ? said.trim() : undefined;
}
/** Fetches one. None of what comes with it is run: its program is there as it is. */
export async function fetched(name: string) {
  if (!Object.hasOwn(FETCHED, name)) throw new Refused(`raea can't fetch ${name}`);
  const dir = kept(name),
    half = `${dir}.${process.pid}`,
    program = `${name}${process.platform === "win32" ? ".exe" : ""}`,
    wrong = await add(half, "--ignore-scripts", FETCHED[name]),
    at =
      wrong === undefined &&
      // the plainest of what's there for this kind of computer
      readdirSync(join(half, "node_modules"), { recursive: true })
        .map((f) => `${f}`.replaceAll("\\", "/"))
        .filter(
          (f) => basename(f) === program && Bun.file(join(half, "node_modules", f)).size > 1e7,
        )
        .sort((a, b) => a.length - b.length)[0];
  if (!at) {
    rmSync(half, { recursive: true, force: true });
    throw new Refused(
      `${name} couldn't be fetched: ${wrong?.split("\n").at(-1) ?? "there's none for this computer"}`,
    );
  }
  await Bun.write(join(half, "at"), dirname(join(dir, "node_modules", at)));
  rmSync(dir, { recursive: true, force: true });
  renameSync(half, dir);
}

/** The line that has an agent speak ACP. */
async function bridge(name: string, program: string): Promise<string[]> {
  const { bridge } = AGENTS[name];
  if (typeof bridge !== "string") return [program, ...bridge];
  const dir = join(HOME, "agents", bridge.replace(/\W+/g, "-")),
    [, short] = /\/([^@]+)@/.exec(bridge)!;
  if (!existsSync(dir)) {
    const half = `${dir}.${process.pid}`,
      wrong = await add(half, "--omit", "optional", bridge);
    if (wrong !== undefined) throw new Refused(`${name} couldn't be made ready: ${wrong}`);
    if (existsSync(dir)) rmSync(half, { recursive: true });
    else renameSync(half, dir);
  }
  return [process.execPath, join(dir, "node_modules/@agentclientprotocol", short, "dist/index.js")];
}

/** The line in `/bin/zsh -lc 'raea check'`, when it's exactly that: a shell, one line for it in quotes, and nothing more.
 *  PowerShell's is `"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'raea check'`. */
function inShell(line: string): string {
  const [, one, two] =
    /^(?:(?:\/usr)?\/bin\/(?:ba|z)?sh -l?c|"C:\\\\(?:Program Files\\\\PowerShell\\\\7\\\\pwsh|[Ww]indows\\\\[Ss]ystem32\\\\WindowsPowerShell\\\\v1\.0\\\\powershell)\.exe" (?:-NoProfile )?-Command) (?:'([^']*)'|"((?:[^"$`\\]|\\["$`\\])*)")$/.exec(
      line,
    ) ?? [];
  return one ?? two?.replace(/\\(.)/g, "$1") ?? line;
}
/** Whether a command only looks at files in `space`: the plainest ones, with nothing in them a shell would make more of.
 *  PowerShell has some by other names, and reads more than files by a word with a colon. */
function looking(words: string[], bare: string, inside: (f: string) => boolean): boolean {
  const [command, ...args] = words,
    flags = args.filter((a) => a.startsWith("-")),
    rest = args.filter((a) => !a.startsWith("-")),
    of = /^(grep|rg)$/.test(command)
      ? { flags: /^-[nirlEFcwho]+$/, files: rest.slice(1) }
      : command === "sed"
        ? {
            flags: /^-n$/,
            files: /^\d+(,(\d+|\$))?p$/.test(rest[0]) && flags.length ? rest.slice(1) : ["/"],
          }
        : /^(cat|head|tail|ls|wc|pwd|dir|type|Get-Content|Get-ChildItem)$/.test(command)
          ? {
              flags: /^-(\w{1,3}|Path|LiteralPath|Raw|TotalCount|Tail|Recurse|Force)$/,
              files: rest,
            }
          : undefined;
  return (
    !!of &&
    !/[*?[\]{}~=^!#%@]/.test(bare) &&
    flags.every((f) => of.flags.test(f)) &&
    of.files.every((f) => !/^~|[*?[]|(?<!^[A-Za-z]):/.test(f) && inside(f))
  );
}
/** Whether it may do something it asks to. It writes in its own folder, and may look at all there is in `space`. */
export function allowed(call: any, dir: string, held = false, space = dir): boolean {
  const input = call?.rawInput ?? {},
    line = input.command,
    looks =
      call?.kind === "read" &&
      !call.content?.some((c: any) => c.type === "diff") &&
      Object.keys(input).every((k) =>
        ["file_path", "path", "offset", "limit", "pages"].includes(k),
      ),
    within = (of: string) => (f: unknown) =>
      `${real(resolve(dir, `${f}`))}${sep}`.startsWith(real(of) + sep),
    inside = within(looks ? space : dir);
  if (line !== undefined) {
    if (held && !/render|check/.test(`${line}`.replace(/['"\\\s]/g, ""))) return true;
    // Codex hands over the shell it would use, with the line for it
    const said = Array.isArray(line)
        ? /^-(\w*c|Command)$/.test(line.at(-2))
          ? line.at(-1)
          : line.join(" ")
        : inShell(`${line}`),
      // read from the left, so a quote inside another kind of quote hides nothing. PowerShell runs what's in brackets
      plain = /^(?:[^'"<>`$&\\()]|&&|'[^']*'|"[^"$`\\]*")*$/.test(`${said}`.replace(/ 2>&1/g, ""));
    // what's in quotes is set aside while the rest is taken apart
    const kept: string[] = [],
      back = (w: string) => w.replace(/\0(\d+)\0/g, (_, i) => kept[i]);
    return (
      plain &&
      !`${said}`.includes("\0") &&
      // to PowerShell these are quotes like any other
      !(process.platform === "win32" && /[‘’‚‛“”„]/.test(said)) &&
      `${said}`
        .replace(/ 2>&1/g, "")
        .replace(/'[^']*'|"[^"]*"/g, (q) => `\0${kept.push(q.slice(1, -1)) - 1}\0`)
        .split(/&&|\|\||[|;\n\r]/)
        .map((p) => p.trim())
        .filter(Boolean)
        .every((p) => /^raea( |$)/.test(p) || looking(p.split(/\s+/).map(back), p, within(space)))
    );
  }
  const files = [
    ...(call?.locations ?? []).map((l: any) => l.path),
    ...(call?.content ?? []).filter((c: any) => c.type === "diff").map((c: any) => c.path),
    ...[input.file_path, input.path].filter(Boolean),
  ];
  return files.length > 0 && files.every(inside);
}

/** Has an agent write down who an identity is, from what was found. */
export const study = (dir: string, name: string | undefined, tell: (what: string) => void) =>
  work(dir, name, tell, read("identity.md"), dir);

/** Has an agent sort what others run by a space's factors. */
export const sort = (space: string, name: string | undefined, tell: (what: string) => void) =>
  work(space, name, tell, read("research.md"), space, {
    undone: () => {
      const wrong = [...muddled(learned(space)), ...missed(space)];
      return wrong.length ? wrong.join("\n") : undefined;
    },
  });

/** Has an agent change a workspace's workflow as it's told to. */
export const reshape = (
  dir: string,
  wish: string,
  name: string | undefined,
  tell: (what: string) => void,
  apps: string[],
) =>
  work(dir, name, tell, `${read("workflow.md")}\n# What should be different\n${wish}`, dir, {
    apps,
    may: "read",
  });

/** Has an agent do the work there is, telling what it says as it goes. */
export async function work(
  dir: string,
  name: string | undefined,
  tell: (what: string) => void,
  what = `${read("work.md")}\n# raea\n${read("SKILL.md").replace(/^---[^]*?---\n/, "")}`,
  /** all it may write in */
  space = dirname(start(dir)),
  {
    most,
    apps = [],
    may = "change",
    made = 0,
    reports = false,
    undone = () => undefined,
  }: {
    /** what it may use, in dollars, of what the folder's had so far */
    most?: number;
    /** the connected apps it may use, and how */
    apps?: string[];
    may?: May;
    /** how often somebody has let it go on generating */
    made?: number;
    /** what it makes is a report on what others run */
    reports?: boolean;
    /** what isn't done yet, when it says it is */
    undone?: () => string | undefined | Promise<string | undefined>;
  } = {},
) {
  const uses = meter(dir, most);
  uses.check();
  const all = agents();
  name ??= all[0];
  if (!name)
    throw new Refused(`there's no agent here: install ${Object.keys(AGENTS).join(" or ")}`);
  const a = Object.hasOwn(AGENTS, name) && AGENTS[name],
    program = a && found(a.program);
  if (!a || !program) throw new Refused(`there's no ${name} here`);
  if (name === "codex" && process.platform === "linux" && !walls())
    throw new Refused(
      "Codex runs everything in a sandbox, and this Linux doesn't let it make one: Codex's guide to its sandbox says how to allow that. Claude and OpenCode work here as it is",
    );
  // what only this workspace can do is there in every step
  const its = await own(true).catch((e) => {
    console.error(`what's this workspace's own isn't there just now: ${e.message}`);
  });
  if (its?.tools.length) apps = [...new Set([...apps, "own"])];
  if (reports) what += `\n${read("report.md")}`;
  const theirs = apps.filter((x) => !Object.hasOwn(OWN, x));
  for (const x of Object.keys(OWN)) if (apps.includes(x)) what += `\n${read(`${x}.md`)}`;
  if (theirs.length)
    what += `\n${read("apps.md")
      .replace("{apps}", theirs.join(", "))
      .replace(/^(read|change): (.*)\n/gm, (_, how, line) => (how === may ? `${line}\n` : ""))}`;
  const [speaks, ...args] = await bridge(name, program),
    out = relay(dir, apps, may, (id, args) =>
      OWN[id](dir, args, made).catch((e) => {
        // what's been spent is for somebody to say something about, so it's the end of this
        if (e.name === "Spent") {
          over = e;
          setTimeout(() => child.kill(), 500);
        }
        throw e;
      }),
    );
  const child = spawn(speaks, args, {
    cwd: dir,
    env: {
      ...process.env,
      ...a.env?.(program),
      PATH: `${here("bin")}${delimiter}${process.env.PATH}`,
      ZDOTDIR: here("bin"),
      RAEA_AGENT: name,
      RAEA_PERSON: undefined,
      RAEA_APPS: out.box,
      // what it works with is here already: it asks nothing of others, and has nothing to ask with
      ...Object.fromEntries(["RAEA_DOOR", "RAEA_HAS", ...SECRET].map((k) => [k, undefined])),
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  for (const how of ["SIGTERM", "SIGINT"] as const)
    process.once(how, () => {
      child.kill();
      process.exit(1);
    });
  const waiting = new Map<number, { yes: (x: any) => void; no: (e: Error) => void }>(),
    send = (m: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  let n = 0,
    said = "",
    wrong = "",
    refused = "",
    model = "",
    over: unknown;
  const request = (method: string, params: object) => {
    send({ id: ++n, method, params });
    return new Promise<any>((yes, no) => waiting.set(n, { yes, no }));
  };
  // what it says comes in pieces, and is told a paragraph at a time
  const flush = () => {
    if (said.trim()) tell(said.trim());
    said = "";
  };
  const hear = (m: any) => {
    if (m.method === "session/update") {
      const { sessionUpdate: kind, content } = m.params.update;
      if (kind === "agent_message_chunk") said += content.text ?? "";
      else if (kind === "tool_call") flush();
      else if (kind === "token_usage" && !over)
        try {
          uses.add(cost(m.params.update.model ?? model, m.params.update.usage));
        } catch (e) {
          over = e;
          child.kill();
        }
    } else if (m.method === "session/request_permission") {
      const { toolCall } = m.params,
        yes = allowed(toolCall, dir, a.held && sandboxed(), space),
        kind = yes ? "allow_once" : "reject_once",
        option = m.params.options.find((o: any) => o.kind === kind);
      if (!yes) refused = `${toolCall.rawInput?.command ?? toolCall.title}`;
      send({
        id: m.id,
        result: {
          outcome: option
            ? { outcome: "selected", optionId: option.optionId }
            : { outcome: "cancelled" },
        },
      });
    } else if (m.method && m.id !== undefined)
      send({ id: m.id, error: { code: -32601, message: `${m.method} isn't offered here` } });
    else if (waiting.has(m.id)) {
      const { yes, no } = waiting.get(m.id)!;
      waiting.delete(m.id);
      if (!m.error) yes(m.result);
      // the protocol's own number for it
      else if (m.error.code === -32000)
        no(new Refused(`${name} isn't signed in: that's under Settings, AI`));
      else no(new Refused(m.error.data?.message ?? m.error.data?.details ?? m.error.message));
    }
  };
  let line = "";
  child.stdout.setEncoding("utf8").on("data", (d: string) => {
    const lines = (line + d).split("\n");
    line = lines.pop()!;
    for (const l of lines) if (l.startsWith("{")) hear(JSON.parse(l));
  });
  child.stderr.on("data", (d) => (wrong = `${wrong}${d}`.slice(-2000)));
  child.on("close", () => {
    for (const w of waiting.values())
      w.no((over as Error) ?? new Refused(`${name} stopped: ${wrong.trim()}`));
  });
  try {
    await request("initialize", {
      protocolVersion: 1,
      clientCapabilities: { session: { tokenUsage: {} } },
    });
    const { sessionId, modes, models } = await request("session/new", {
      cwd: dir,
      mcpServers: [],
      ...(a.meta && { _meta: a.meta(space) }),
    });
    model = models?.currentModelId?.replace(/\[.*/, "") ?? "";
    // some start out deciding for themselves what they may do, so one that can't be told to ask does nothing here
    const asks = (!sandboxed() && a.unheld) || a.asks;
    if (asks) {
      if (!modes?.availableModes.some((m: any) => m.id === asks))
        throw new Refused(`${name} can't be made to ask before it does something`);
      await request("session/set_mode", { sessionId, modeId: asks });
    }
    let stopReason = "",
      sent = 0;
    for (let next = what, tries = 0; next && tries < 20; tries++) {
      refused = "";
      ({ stopReason } = await request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text: next }],
      }));
      // one that's stopped may still answer, as if somebody had asked it to
      if (over) throw over;
      flush();
      // Codex takes a refusal as an end to everything, so it's told to go on without
      next =
        stopReason === "cancelled" && refused ? read("refused.md").replace("{it}", refused) : "";
      const not = stopReason === "end_turn" && (await undone());
      if (not && sent++ < 2) next = read("undone.md").replace("{it}", not);
      else if (not) tell(`It stopped before this was done: ${not}`);
    }
    if (stopReason !== "end_turn") throw new Refused(`${name} stopped early: ${stopReason}`);
  } finally {
    uses.end();
    child.kill();
    out.end();
    // what it made only to look at
    rmSync(join(dir, ".sheets"), { recursive: true, force: true });
  }
}
