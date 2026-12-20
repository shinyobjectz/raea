// An agent's own login when it logs in only from a terminal (an ACP authMethod of type "terminal", like Kimi's device
// code): the host runs that command itself, reads the link and code it prints, and the page shows them. On a raea cloud
// node, or a Mac reached from the web, there's no terminal the person can see. The login is the
// agent's own: it writes its credentials where it always does (Kimi: ~/.kimi-code), and the feed never reads them.
// Logins are kept by the AI they sign in (its registry id: Your AI, Plugins and every chat on it share one), so a
// second chat waiting on Kimi shows the same code rather than starting a second login.
import { execFile, type ChildProcess } from "node:child_process"
import { launch, start, stop } from "./command.ts"
import { statSync } from "node:fs"
import { kimiHome, kimiRegion, type KimiRegion } from "./kimi.ts"

export type { KimiRegion } from "./kimi.ts"

export interface Command {
  command: string
  args: string[]
  env: Record<string, string>
}
export interface Login {
  state: "waiting" | "done" | "failed"
  url?: string
  code?: string
  /** ms since the epoch */
  expires?: number
  /** the login opened its own page in the browser (Claude's "Opening browser to sign in…"): the page doesn't open another */
  opened?: boolean
  /** the login asks for a code pasted back from its page (Claude's "Paste code here"): ai-code sends it (loginInput) */
  paste?: boolean
  /** Kimi's: the account system it signs in at, when raea named one */
  region?: KimiRegion
  error?: string
}

type Method = { id: string; type?: string; args?: string[]; env?: Record<string, string>; _meta?: Record<string, unknown> | null }

/** The command a terminal login runs: the method's own (_meta "terminal-auth"), else the agent's with the method's args. */
export function terminalCommand(m: Method, agent: { command: string; args: string[]; env?: Record<string, string> }): Command | undefined {
  const t = m._meta?.["terminal-auth"] as { command?: string; args?: string[]; env?: Record<string, string> } | undefined
  // the agent's own env too: Claude's adapter finds the installed claude by CLAUDE_CODE_EXECUTABLE (registry.ts)
  if (t?.command) return { command: t.command, args: t.args ?? [], env: { ...agent.env, ...t.env } }
  if (m.type === "terminal") return { command: agent.command, args: [...agent.args, ...(m.args ?? [])], env: { ...agent.env, ...m.env } }
}

const isKimiLogin = (c: Command) => /(^|[\\/])kimi(\.exe)?$/i.test(c.command) && c.args.includes("login") && !c.args.includes("--region")

/** whether each Kimi binary's login takes --region, by its path and when it last changed (Kimi updates itself) */
const takes = new Map<string, Promise<boolean>>()

/** Whether this Kimi's login has --region: Kimi Code 2.x does; the ACP registry's Kimi CLI 1.52.0 refuses the option
 *  ("No such option: --region") and signs in at kimi.com. Asked once per binary, off the host's thread: its `login
 *  --help` takes a second (five with the old CLI), and a page opening a chat again every few seconds while a login
 *  waits used to stall the host each time. */
export function takesRegion(c: Command): Promise<boolean> {
  let at = ""
  try {
    at = `${c.command}@${statSync(c.command).mtimeMs}`
  } catch {
    at = c.command
  }
  let p = takes.get(at)
  if (!p) {
    const env = { ...process.env, ...c.env }
    const l = launch(c.command, ["login", "--help"], { env })
    p = new Promise<boolean>((ok) =>
      execFile(l.command, l.args, { encoding: "utf8", env, timeout: 15_000, windowsHide: true, windowsVerbatimArguments: !!l.verbatim }, (err, out) => {
        // one that couldn't answer is asked again next time
        if (err) takes.delete(at)
        ok(!err && out.includes("--region"))
      }),
    )
    takes.set(at, p)
  }
  return p
}

/** The login as it runs. Kimi's gets --region for where the person's account is (kimi.ts kimiRegion): `asked` when they
 *  picked one, else the system Kimi is pinned to, their earlier pick, Kimi's marker, the device's guess. */
export async function withRegion(c: Command, asked?: KimiRegion): Promise<{ cmd: Command; region?: KimiRegion }> {
  if (!isKimiLogin(c) || !(await takesRegion(c))) return { cmd: c }
  const { region } = kimiRegion(asked, kimiHome({ ...process.env, ...c.env }))
  return region ? { cmd: { ...c, args: [...c.args, "--region", region] }, region } : { cmd: c }
}

/** The link, code and expiry in what a device-code login printed so far. */
export function parse(raw: string): Pick<Login, "url" | "code" | "expires" | "opened" | "paste"> {
  // terminal escapes out first: Claude prints its link as an OSC 8 hyperlink, whose ESC and BEL ran into the URL
  const text = raw.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, " ").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
  const url = /https?:\/\/[^\s"'<>\x00-\x1f]+/.exec(text)?.[0]
  // a device code is capitals and digits ("Paste code here" is not one)
  const code = /\b[Cc]ode:?\s+([A-Z0-9]{3,}(?:-[A-Z0-9]{3,})*)\b/.exec(text)?.[1] ?? (url ? new URL(url).searchParams.get("user_code") ?? undefined : undefined)
  const s = /expires in (\d+)\s*s/i.exec(text)?.[1]
  return { url, code, expires: s ? Date.now() + Number(s) * 1000 : undefined, opened: /opening (?:your )?browser/i.test(text) || undefined, paste: /paste\s+(?:the\s+)?(?:authorization\s+)?code\b/i.test(text) || undefined }
}

const running = new Map<string, { login: Login; child: ChildProcess; shown: Promise<Login> }>()

/** Starts `key`'s login (or answers the one waiting): resolves once its link is printed, or it has finished. A login
 *  asked for at another Kimi account system than the one waiting (`region`, the person's pick) stops that one and
 *  starts again, so switching kimi.ai and kimi.com takes at once rather than after the first code runs out. */
export async function login(key: string, cmd: Command, o: { region?: KimiRegion } = {}): Promise<Login> {
  const { cmd: c, region } = await withRegion(cmd, o.region)
  const had = running.get(key)
  if (had?.login.state === "waiting") {
    if (!o.region || had.login.region === region) return had.shown
    stopLogin(key)
  }
  // stdin stays open: Claude's login reads a pasted code from it, and quits at end of input before the browser is done
  const child = start(c.command, c.args, { env: { ...process.env, ...c.env }, stdio: ["pipe", "pipe", "pipe"] })
  const l: Login = { state: "waiting", ...(region ? { region } : {}) }
  let out = ""
  const shown = new Promise<Login>((ok) => {
    const read = (d: Buffer) => {
      out = (out + d).slice(-8000)
      Object.assign(l, Object.fromEntries(Object.entries(parse(out)).filter(([, v]) => v !== undefined)))
      if (l.url) ok(l)
    }
    child.stdout!.on("data", read)
    child.stderr!.on("data", read)
    child.on("error", (e) => (Object.assign(l, { state: "failed", error: e.message }), ok(l)))
    child.on("exit", (code) => {
      if (l.state === "waiting") Object.assign(l, code === 0 ? { state: "done" } : { state: "failed", error: out.trim().split("\n").pop() ?? `exit ${code}` })
      ok(l)
    })
  })
  running.set(key, { login: l, child, shown })
  return shown
}

/** A code pasted back from the login's page, sent to the login waiting for it. */
export function loginInput(key: string, text: string): boolean {
  const r = running.get(key)
  if (r?.login.state !== "waiting" || !r.child.stdin?.writable) return false
  r.child.stdin.write(`${text.trim()}\n`)
  return true
}

/** What `key`'s login is at now, if one ran. */
export const loginState = (key: string): Login | undefined => running.get(key)?.login

/** Stops `key`'s login if it waits, and forgets it either way: the next login() starts a new one. */
export function stopLogin(key: string) {
  const r = running.get(key)
  running.delete(key)
  if (r?.login.state === "waiting") {
    Object.assign(r.login, { state: "failed", error: "stopped" })
    stop(r.child)
  }
}

export function stopLogins() {
  // a Map's keys go on past one deleted along the way
  for (const key of running.keys()) stopLogin(key)
}
