// What an agent's socket runs with (WS /v1/acp, main.ts): its own sign-in when its headers carry one (x-raea-agent-env,
// x-raea-agent-home), in a home of its own under ~/.agent-homes so one client's sign-in never runs another's work, and
// raea cloud's settings for a run, started in the session's own folder when its caller names it (x-raea-agent-cwd).
import { existsSync, mkdirSync, symlinkSync } from "node:fs"
import path from "node:path"
import { AGY_ENV } from "./antigravity.ts"
import { codexHome, unpackCredential as unpackCodex } from "./codex-token.ts"
import { unpackCredential } from "./google-token.ts"
import { resolve, WORK } from "./workspace.ts"

/** the folder a socket's agent starts in: its session's own (x-raea-agent-cwd, a path in the workspace, made when it
 *  isn't there), else the work folder. Every agent started in the work folder, every project's folder one `ls` away
 *  (B068); Outside when the header names a path out of the workspace */
export function socketDir(headers: Record<string, string | string[] | undefined>, root = WORK): string {
  const named = headers["x-raea-agent-cwd"]
  if (typeof named !== "string" || !named) return root
  const dir = resolve(named, root)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** the model keys a caller may hand one agent process, and the config folder each agent keeps its state in */
const AGENT_KEYS = ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "GEMINI_API_KEY"] as const
const AGENT_HOMES: Record<string, string> = { CLAUDE_CONFIG_DIR: "claude", CODEX_HOME: "codex", GEMINI_CLI_HOME: "gemini", GEMINI_HOME: "gemini/.gemini" }
/** a Google sign-in's token file (google-token.ts), written into the socket's GEMINI_HOME rather than handed on */
const GOOGLE_CREDENTIAL = "RAEA_GOOGLE_CREDENTIAL"
/** a ChatGPT sign-in's auth.json (codex-token.ts), written into the socket's CODEX_HOME rather than handed on */
const CODEX_CREDENTIAL = "RAEA_CODEX_CREDENTIAL"

/** raea's skills, installed once in the agent VM's own home (setup.sh), linked into a socket's own config folders: each
 *  client's agent gets its own home (AGENT_HOMES), which had left them without raea's skills (11-25) */
const SKILL_DIRS: Record<string, string> = { CLAUDE_CONFIG_DIR: ".claude/skills", CODEX_HOME: ".codex/skills", GEMINI_HOME: ".gemini/skills" }
function linkSkills(env: Record<string, string>, home: string) {
  for (const [k, rel] of Object.entries(SKILL_DIRS)) {
    const from = path.join(home, rel)
    const to = path.join(env[k], "skills")
    try {
      if (existsSync(from) && !existsSync(to)) symlinkSync(from, to)
    } catch {
      // a folder of its own already there: left alone
    }
  }
}

/** what a socket's x-raea-agent-env names, or null when it names nothing */
function givenOf(headers: Record<string, string | string[] | undefined>): Record<string, unknown> | null {
  const raw = headers["x-raea-agent-env"]
  if (typeof raw !== "string" || !raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error("x-raea-agent-env isn't JSON")
  }
}

/** the ChatGPT sign-in a socket was given (codex-token.ts), or "": what its renewals are measured against */
export function codexGiven(headers: Record<string, string | string[] | undefined>): string {
  const v = givenOf(headers)?.[CODEX_CREDENTIAL]
  return typeof v === "string" ? v : ""
}

/** a socket's own sign-in (its headers), or null to run on the container's environment */
export function socketEnv(headers: Record<string, string | string[] | undefined>, home = process.env.HOME ?? "/root"): Record<string, string> | null {
  const given = givenOf(headers)
  if (!given) return null
  const env: Record<string, string> = {}
  for (const k of AGENT_KEYS) {
    const v = given[k]
    if (typeof v === "string" && v) env[k] = v
  }
  // the workflow step its run is in (raea cloud's harness names it), kept on each record entry it writes (record.rs step)
  if (typeof given.RAEA_STEP === "string" && /^[a-z][a-z -]{0,59}$/.test(given.RAEA_STEP)) env.RAEA_STEP = given.RAEA_STEP
  const google = typeof given[GOOGLE_CREDENTIAL] === "string" ? (given[GOOGLE_CREDENTIAL] as string) : ""
  const codex = typeof given[CODEX_CREDENTIAL] === "string" ? (given[CODEX_CREDENTIAL] as string) : ""
  if (!Object.keys(env).some((k) => k !== "RAEA_STEP") && !google && !codex) throw new Error(`x-raea-agent-env names none of ${[...AGENT_KEYS, GOOGLE_CREDENTIAL, CODEX_CREDENTIAL].join(", ")}`)
  const name = String(headers["x-raea-agent-home"] ?? "")
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(name)) throw new Error("x-raea-agent-home must be a short lowercase name")
  for (const [k, dir] of Object.entries(AGENT_HOMES)) {
    env[k] = path.join(home, ".agent-homes", name, dir)
    mkdirSync(env[k], { recursive: true, mode: 0o700 })
  }
  linkSkills(env, home)
  // Codex keeps what it signs in with (a ChatGPT sign-in, or the API key it's given) in its own folder's auth.json
  codexHome(env.CODEX_HOME)
  if (codex) unpackCodex(codex, env.CODEX_HOME)
  if (google) {
    unpackCredential(google, env.GEMINI_HOME)
    Object.assign(env, AGY_ENV)
  }
  return env
}

/** what a socket signed in as one of raea cloud's clients runs with: its agent works one turn at a time for a caller
 *  that ends the run when the turn ends, so Claude Code mustn't background a command and end its turn to wait for it
 *  (11-21: a render backgrounded, the turn ended, the project stopped with nothing to show), and a render through
 *  raea's MCP tools or in the shell gets half an hour. Every MCP tool's schema is in the prompt from the start
 *  (ENABLE_TOOL_SEARCH=false): deferred, they cost a ToolSearch step each, and a call made before it guessed its input
 *  (12-07, round 43's playable: generate without its model, "This tool's input schema was not in your prompt"), and a silent MCP call isn't cut at
 *  300 s (CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT; 12-07, round 43's renders aborted at 300-329 s while the farm drew) */
export const RUN_DEFAULTS: Record<string, string> = { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", BASH_DEFAULT_TIMEOUT_MS: "1800000", BASH_MAX_TIMEOUT_MS: "3600000", MCP_TOOL_TIMEOUT: "1800000", ENABLE_TOOL_SEARCH: "false", CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "1800000" }

/** the container's environment less every model key: a socket with its own sign-in never falls back to the agent VM's */
export const withoutKeys = (env: NodeJS.ProcessEnv) => {
  const out = { ...env }
  for (const k of [...AGENT_KEYS, "GOOGLE_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) delete out[k]
  return out
}
