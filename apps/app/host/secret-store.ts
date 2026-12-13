// Secrets kept on this computer under one service: raea's sign-in ("raea", auth.ts), AI keys ("raea-ai-keys", keys.ts)
// and plugins' keys ("raea-plugin-keys", plugins.ts).
//
// - A Mac: the login Keychain, through `security`. A value is written through `security -i`'s stdin, so it never
//   appears in a process list.
// - Windows: one file per secret under %LOCALAPPDATA%\raea\secrets\<service>, sealed to the Windows account by DPAPI
//   (PowerShell's ConvertFrom-SecureString, which ships with every Windows 10 and 11). The value reaches PowerShell on
//   its stdin and the file's path in an environment variable, never on a command line. Before this, Windows ran
//   /usr/bin/security, which isn't there, so every sign-in failed and was told as "this Mac's keychain wouldn't keep it".
// - Linux: the desktop's keyring (GNOME Keyring, KWallet's Secret Service) through libsecret's `secret-tool`, the value
//   on its stdin. Where there is no keyring to ask (no secret-tool, no session bus, a server), one file per secret
//   under $XDG_DATA_HOME/raea/secrets/<service> (~/.local/share), readable by this user alone. Before this, Linux ran
//   /usr/bin/security too and sign-in failed with "spawn /usr/bin/security ENOENT" (raea #216, #222).
//
// Values are checked by each caller before they get here (tokens and keys: letters, digits and a little punctuation).

import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"

export interface Store {
  get(name: string): Promise<string | null>
  set(name: string, value: string): Promise<void>
  delete(name: string): Promise<void>
}

const WINDOWS = () => process.platform === "win32"
const LINUX = () => process.platform === "linux"

/** The store for `service` on this computer. */
export function store(service: string): Store {
  return WINDOWS() ? sealed(service) : LINUX() ? keyring(service) : keychain(service)
}

/** A shell command that prints the secret, for a Git credential helper (Git runs helpers through its own sh). */
export function printCommand(service: string, name: string): string {
  if (LINUX()) return `secret-tool lookup service ${service} account ${name} 2>/dev/null || cat '${keptFile(service, name).replaceAll("'", `'\\''`)}'`
  if (!WINDOWS()) return `/usr/bin/security find-generic-password -s ${service} -a ${name} -w`
  const file = sealedFile(service, name).replaceAll("\\", "/").replaceAll("'", `'\\''`)
  return `RAEA_SECRET_FILE='${file}' powershell.exe -NoProfile -NonInteractive -Command '${READ}'`
}

function security(args: string[], stdin?: string): Promise<string> {
  return new Promise((ok, fail) => {
    const p = execFile("/usr/bin/security", args, (e, out) => (e ? fail(e) : ok(out)))
    if (stdin !== undefined) p.stdin?.end(stdin)
  })
}

function keychain(service: string): Store {
  return {
    // "not there" (security's exit 44) is the only null on the first try: anything else (the keychain busy or locked
    // a moment, a `security` that didn't start) is asked again before this Mac reads as signed out
    async get(name) {
      for (let wait = 200; ; wait *= 3) {
        const got = await security(["find-generic-password", "-s", service, "-a", name, "-w"]).then((s) => s.trim() || null, (e: { code?: unknown }) => (e.code === 44 ? null : e))
        if (typeof got === "string" || got === null) return got
        if (wait > 1800) return null
        await new Promise((ok) => setTimeout(ok, wait))
      }
    },
    set: (name, value) => security(["-i"], `add-generic-password -U -s ${service} -a ${name} -w ${value}\n`).then(() => undefined),
    delete: (name) => security(["delete-generic-password", "-s", service, "-a", name]).then(() => undefined, () => undefined),
  }
}

// Linux: the keyring first, the file where it has none
export const keptFile = (service: string, name: string) => {
  if (!NAME.test(service) || !NAME.test(name)) throw new Error(`not a secret's name: ${service}/${name}`)
  return path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "raea", "secrets", service, name)
}

function secretTool(args: string[], stdin?: string): Promise<string> {
  return new Promise((ok, fail) => {
    // a keyring that asks to be unlocked and gets no answer mustn't hold the host: 10 s, then the file
    const p = execFile("secret-tool", args, { timeout: 10_000 }, (e, out) => (e ? fail(e) : ok(out)))
    p.on("error", fail)
    if (stdin !== undefined) p.stdin?.end(stdin)
  })
}

function keyring(service: string): Store {
  const at = (name: string) => ["service", service, "account", name]
  return {
    async get(name) {
      const file = keptFile(service, name)
      const held = await secretTool(["lookup", ...at(name)]).then((s) => s.trim() || null, () => null)
      return held ?? (existsSync(file) ? (await readFile(file, "utf8")).trim() || null : null)
    },
    async set(name, value) {
      const file = keptFile(service, name)
      const kept = await secretTool(["store", "--label", `raea ${name}`, ...at(name)], value).then(() => true, () => false)
      if (kept) return rm(file, { force: true })
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
      await writeFile(file, value, { mode: 0o600 })
      await chmod(file, 0o600)
    },
    async delete(name) {
      await secretTool(["clear", ...at(name)]).catch(() => undefined)
      await rm(keptFile(service, name), { force: true })
    },
  }
}

// a name is a file's name on Windows and Linux: letters, digits and - _ . only
const NAME = /^[A-Za-z0-9_.-]{1,80}$/
const READ = "$s = Get-Content -LiteralPath $env:RAEA_SECRET_FILE -Raw | ConvertTo-SecureString; [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))"
const WRITE = "[Console]::In.ReadToEnd().Trim() | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $env:RAEA_SECRET_FILE -NoNewline"

const local = () => process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local")
export const sealedFile = (service: string, name: string) => {
  if (!NAME.test(service) || !NAME.test(name)) throw new Error(`not a secret's name: ${service}/${name}`)
  return path.join(local(), "raea", "secrets", service, `${name}.dpapi`)
}

function powershell(script: string, file: string, stdin?: string): Promise<string> {
  return new Promise((ok, fail) => {
    const p = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { env: { ...process.env, RAEA_SECRET_FILE: file }, windowsHide: true }, (e, out, err) =>
      e ? fail(new Error(`Windows wouldn't keep the secret (DPAPI): ${String(err).trim() || e.message}`)) : ok(out))
    if (stdin !== undefined) p.stdin?.end(stdin)
  })
}

// read once a process: each read is a PowerShell start, and the host asks for the device token on many requests
const seen = new Map<string, string | null>()

function sealed(service: string): Store {
  return {
    async get(name) {
      const file = sealedFile(service, name)
      if (!seen.has(file)) seen.set(file, existsSync(file) ? await powershell(READ, file).then((s) => s.trim() || null, () => null) : null)
      return seen.get(file) ?? null
    },
    async set(name, value) {
      const file = sealedFile(service, name)
      await mkdir(path.dirname(file), { recursive: true })
      await powershell(WRITE, file, value)
      seen.set(file, value.trim())
    },
    async delete(name) {
      const file = sealedFile(service, name)
      await rm(file, { force: true })
      seen.set(file, null)
    },
  }
}

/** The store tried as signing in uses it: a value written, read back, removed and found gone, under a service and a
 *  name of the check's own (never the person's sign-in or keys). Answers {ok, system} or throws with the step that failed. */
export async function secretCheck(): Promise<{ ok: true; system: string }> {
  const s = store("raea-check")
  const name = `check-${process.pid}-${Date.now()}`
  const value = `v${Math.random().toString(36).slice(2)}A1_-`
  const step = async <T>(what: string, f: () => Promise<T>) => f().catch((e: Error) => { throw new Error(`the secret store couldn't ${what}: ${e.message}`) })
  await step("keep a value", () => s.set(name, value))
  try {
    const got = await step("read it back", () => s.get(name))
    if (got !== value) throw new Error(`the secret store read back ${got === null ? "nothing" : "another value"}`)
  } finally {
    await step("remove it", () => s.delete(name))
  }
  if ((await step("look again", () => s.get(name))) !== null) throw new Error("the secret store still has a value it removed")
  return { ok: true, system: process.platform }
}
