// A ChatGPT subscription (Plus, Pro, Business) for the agent VM's OpenAI agent, Codex (the ACP registry's codex-acp, whose
// npm package carries the Codex CLI it drives). Codex's own headless sign-in is a device code: `codex login
// --device-auth` prints auth.openai.com's link and a one-time code, the person opens the link in their own browser,
// signs in to ChatGPT and types the code, and Codex writes its sign-in to auth.json in its folder (CODEX_HOME). The
// person needs device-code sign-in turned on for Codex in their ChatGPT security settings.
//
// That file goes back to the caller once, as one string (cdx1:BASE64 of auth.json), and is never kept here: each
// sign-in runs in a folder of its own that's removed when it ends, and one left waiting is stopped after 15 minutes
// (the code's own life). An agent socket that's given the string (x-raea-agent-env RAEA_CODEX_CREDENTIAL, main.ts) has
// it written into its own CODEX_HOME before Codex starts. Codex renews that sign-in about every 8 days, and each renewal
// retires the one before, so the socket hands a renewed one back (_raea/codex_credential, renewals below, main.ts) and
// raea cloud keeps it in place of the one it gave; otherwise the next run handed the old one fails with "refresh token
// already used". An OpenAI API key needs none of this: it goes to the socket
// as OPENAI_API_KEY, and codex-acp signs in with it when it's asked to (ACP authenticate, method api-key).
//   POST /v1/codex-token                     {id, url, code}: a sign-in started, the link to open and the code to type
//   POST /v1/codex-token/ID                  {credential, email?} once the person has signed in; {pending: true} while
//                                            they haven't (after waiting up to 25 s); or {error}
//   POST /v1/codex-token/check {credential}  {ok, said}: one short Codex turn on a sign-in or an OpenAI API key (sk-…)
import { type ChildProcess, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { say } from "./prompts.gen.ts"
import { installed } from "./agents.ts"

const PREFIX = "cdx1:"
/** an OpenAI API key (project, service account or user); never an Anthropic one */
export const OPENAI_KEY = /^sk-(?!ant-)[A-Za-z0-9_-]{20,}$/
/** the registry id raea cloud's OpenAI sign-ins run */
export const CODEX_AGENT = "codex-acp"
/** what never reaches Codex from the container: its own keys and folder */
const OPENAI_ENV = ["OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_HOME", "OPENAI_BASE_URL"]
/** Codex keeps its sign-in in auth.json, never the system's keyring (an agent VM has none) */
const CONFIG = 'cli_auth_credentials_store = "file"\n'

/** the Codex CLI codex-acp installed beside itself (its package depends on @openai/codex at the version it pins) */
export function codexBin(): string {
  const a = installed().find((s) => s.id === CODEX_AGENT)
  const bin = a && path.join(path.dirname(a.command), "codex")
  if (!bin || !existsSync(bin)) throw new Error("Codex isn't installed here (its image's AGENTS has no codex-acp)")
  return bin
}

/** a Codex folder made ready: Codex's file store named, so a sign-in lands in auth.json */
export function codexHome(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!existsSync(path.join(dir, "config.toml"))) writeFileSync(path.join(dir, "config.toml"), CONFIG, { mode: 0o600 })
}

/** the environment Codex runs with: the container's, less every OpenAI key, on a folder of its own */
function codexEnv(env: NodeJS.ProcessEnv, home: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...env, CODEX_HOME: home, NO_COLOR: "1", NO_BROWSER: "1", BROWSER: "true", ...extra }
  for (const k of OPENAI_ENV) if (!(k in extra) && k !== "CODEX_HOME") delete clean[k]
  return clean
}

/** a terminal's escapes gone */
const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
/** the link and the one-time code `codex login --device-auth` printed */
export function deviceIn(out: string): { url: string; code: string } | undefined {
  const t = plain(out)
  const url = /https:\/\/auth\.openai\.com\/\S*device\S*/.exec(t)?.[0]
  const code = /one-time code[\s\S]*?\b([A-Z0-9]{4}-[A-Z0-9]{4,8})\b/.exec(t)?.[1]
  return url && code ? { url, code } : undefined
}

// ---- the credential: auth.json as one string ----
type Auth = { auth_mode?: string; last_refresh?: string; tokens?: { account_id?: string; id_token?: unknown } }
const readAuth = (text: string): Auth | undefined => {
  try {
    return JSON.parse(text) as Auth
  } catch {
    return undefined
  }
}

/** a folder's sign-in as the string a caller keeps, or undefined when it holds none */
export function packCredential(home: string): string | undefined {
  const f = path.join(home, "auth.json")
  if (!existsSync(f)) return undefined
  const text = readFileSync(f, "utf8")
  const a = readAuth(text)
  if (!a?.tokens) return undefined
  return PREFIX + Buffer.from(text).toString("base64")
}

/** writes a sign-in into a socket's own Codex folder. Codex renews a ChatGPT sign-in as it runs and each renewal
 *  retires the one before, so a folder that already holds this account renewed later than the string keeps its own */
export function unpackCredential(credential: string, home: string): void {
  if (!credential.startsWith(PREFIX)) throw new Error("that isn't a ChatGPT sign-in from raea cloud")
  const text = Buffer.from(credential.slice(PREFIX.length), "base64").toString("utf8")
  const given = readAuth(text)
  if (!given?.tokens) throw new Error("that ChatGPT sign-in can't be read")
  codexHome(home)
  const f = path.join(home, "auth.json")
  const have = existsSync(f) ? readAuth(readFileSync(f, "utf8")) : undefined
  const same = have?.tokens?.account_id && have.tokens.account_id === given.tokens.account_id
  if (same && Date.parse(have.last_refresh ?? "") > Date.parse(given.last_refresh ?? "")) return
  writeFileSync(f, text, { mode: 0o600 })
}

/** a socket's Codex folder watched for a renewed sign-in: each call (as often as you like: auth.json is read only when
 *  it changed) answers the folder's sign-in once when it isn't the one the socket was given or last handed back. The
 *  first call answers at once when the folder kept a later renewal of its own (unpackCredential): a socket that closed
 *  before its renewal went back hands it back on the next socket with this folder */
export function renewals(home: string, given: string): () => string | undefined {
  const f = path.join(home, "auth.json")
  let last = given
  let seen = ""
  return () => {
    let m: string
    try {
      const st = statSync(f)
      m = `${st.mtimeMs}:${st.size}:${st.ino}`
    } catch {
      return undefined
    }
    if (m === seen) return undefined
    seen = m
    const now = packCredential(home)
    if (!now || now === last) return undefined
    last = now
    return now
  }
}

/** the email a sign-in's id_token names, for the dashboard's hint */
export function emailIn(credential: string): string | undefined {
  const a = readAuth(Buffer.from(credential.slice(PREFIX.length), "base64").toString("utf8"))
  const id = a?.tokens?.id_token
  const jwt = typeof id === "string" ? id : typeof id === "object" && id && "raw_jwt" in id ? String((id as { raw_jwt: unknown }).raw_jwt) : ""
  try {
    const claims = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8")) as { email?: string }
    return typeof claims.email === "string" ? claims.email : undefined
  } catch {
    return undefined
  }
}

// ---- the sign-in ----
interface SignIn {
  child: ChildProcess
  dir: string
  out: string
  ended: boolean
  code: number | null
  timer: NodeJS.Timeout
}
const waiting = new Map<string, SignIn>()
/** a person is part way through a sign-in here: its process is this VM's, so the VM stays */
export const codexSigningIn = () => waiting.size > 0

function end(id: string) {
  const s = waiting.get(id)
  if (!s) return
  waiting.delete(id)
  clearTimeout(s.timer)
  if (s.child.exitCode === null) s.child.kill("SIGTERM")
  rmSync(s.dir, { recursive: true, force: true })
}

const until = async (ok: () => boolean, ms: number) => {
  for (let t = 0; t < ms && !ok(); t += 200) await new Promise((r) => setTimeout(r, 200))
}

export async function startCodexSignIn(env: NodeJS.ProcessEnv): Promise<{ id: string; url: string; code: string }> {
  const bin = codexBin()
  const dir = mkdtempSync(path.join(tmpdir(), "codex-sign-in-"))
  codexHome(dir)
  const id = randomBytes(12).toString("hex")
  const child = spawn(bin, ["login", "--device-auth"], { cwd: dir, env: codexEnv(env, dir), stdio: ["ignore", "pipe", "pipe"] })
  const s: SignIn = { child, dir, out: "", ended: false, code: null, timer: setTimeout(() => end(id), 15 * 60_000) }
  waiting.set(id, s)
  child.stdout!.setEncoding("utf8").on("data", (c: string) => (s.out += c))
  child.stderr!.setEncoding("utf8").on("data", (c: string) => (s.out += c))
  child.on("exit", (code) => ((s.ended = true), (s.code = code)))
  await until(() => !!deviceIn(s.out) || s.ended, 30_000)
  const d = deviceIn(s.out)
  if (!d) {
    const why = plain(s.out).replace(/\s+/g, " ").trim().slice(-300)
    end(id)
    throw new Error(`Codex didn't print a sign-in code${why ? `: ${why}` : ""}`)
  }
  return { id, ...d }
}

export async function finishCodexSignIn(id: string, waitMs = 25_000): Promise<{ credential: string; email?: string } | { pending: true }> {
  const s = waiting.get(id)
  if (!s) throw new Error("that sign-in has ended (they last 15 minutes): start again")
  await until(() => s.ended, waitMs)
  if (!s.ended) return { pending: true }
  const credential = s.code === 0 ? packCredential(s.dir) : undefined
  const said = plain(s.out).replace(/\s+/g, " ").trim()
  console.log(`raea-cloud: codex sign-in ${id.slice(0, 6)} ${credential ? "got a sign-in" : `no sign-in (exit ${s.code})`}`)
  end(id)
  if (!credential) throw new Error(`Codex didn't finish signing in${said ? `: ${said.slice(-300)}` : ""}`)
  return { credential, email: emailIn(credential) }
}

/** whether a sign-in (or an OpenAI API key) gets an answer from Codex: one short turn in a folder of its own that's
 *  removed after. {ok, said} */
export async function checkCodex(env: NodeJS.ProcessEnv, credential: string): Promise<{ ok: boolean; said: string }> {
  const c = credential.trim()
  const key = OPENAI_KEY.test(c)
  if (!key && !c.startsWith(PREFIX)) throw new Error("that isn't a ChatGPT sign-in from raea cloud or an OpenAI API key (sk-…)")
  const bin = codexBin()
  const dir = mkdtempSync(path.join(tmpdir(), "codex-check-"))
  const home = path.join(dir, ".codex")
  codexHome(home)
  if (!key) unpackCredential(c, home)
  try {
    const last = path.join(dir, "answer.txt")
    const args = ["exec", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "-o", last, say("probe.ready")]
    const child = spawn(bin, args, { cwd: dir, env: codexEnv(env, home, key ? { CODEX_API_KEY: c } : {}), stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 })
    let out = ""
    child.stdout!.setEncoding("utf8").on("data", (x: string) => (out += x))
    child.stderr!.setEncoding("utf8").on("data", (x: string) => (out += x))
    const code = await new Promise<number | null>((ok) => child.on("exit", ok))
    // its answer alone (-o), else what it printed (the prompt is in that, so only the answer counts)
    const answer = existsSync(last) ? readFileSync(last, "utf8").trim() : ""
    const said = (answer || plain(out)).replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-…").replace(/\s+/g, " ").trim()
    return { ok: code === 0 && /\bready\b/i.test(answer), said: said.slice(-400) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
