import { realpathSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type * as acp from "@agentclientprotocol/sdk"
import type { Spawn } from "./registry.ts"

// A starter's first run, fenced by macOS (raea docs/onboarding.feature OB3, OB-8): the AI's process and everything it
// starts run under a sandbox profile that lets it write only in its project's folder, its own state and the system's
// temporary folders, and never read the folders that hold keys. Since the operating system holds that line, what it
// does on the first run goes ahead without asking (the plan: no asks on a first run); only what reaches outward
// (pushing, uploading, logging in elsewhere) still asks. Anything else falls back to asking, as without the fence.

/** Folders under home an AI keeps its own state in: its login, caches, its updater, its package cache. */
const STATE = [".claude", ".codex", ".gemini", ".kimi", ".kimi-code", ".npm", ".cache", ".config", ".local/share", ".local/state", ".raea", "Library/Caches", "Library/Application Support", "Library/Logs"]
/** Files under home an AI rewrites whole (Claude's settings file is saved beside itself, then renamed). */
const STATE_FILES = /^\.claude\.json/
/** Folders that hold keys and logins, never read on a first run. Not ~/Library/Keychains: macOS reads the login
 *  keychain from the program's own process, so the AI's own sign-in lives there (each item guards itself by app). */
const SECRETS = [".ssh", ".aws", ".gnupg", ".netrc", ".config/gh", ".docker", ".kube"]

const real = (p: string) => {
  try {
    return realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}
const q = (p: string) => JSON.stringify(p)

/** The sandbox profile for a first run in folder: writes only in it and the AI's own places, no reading keys. */
export function profile(folder: string, home = os.homedir()): string {
  const h = real(home)
  const writes = [real(folder), real(os.tmpdir()), "/private/tmp", "/private/var/folders", ...STATE.map((s) => path.join(h, s))]
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* ${writes.map((w) => `(subpath ${q(w)})`).join(" ")} (regex ${q(`^${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/${STATE_FILES.source.slice(1)}`)}) (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/(fd|ttys)"))`,
    `(deny file-read* ${SECRETS.map((s) => `(subpath ${q(path.join(h, s))})`).join(" ")})`,
    "",
  ].join("\n")
}

/** The AI's command, run inside the fence for folder. */
export function fenced(s: Spawn, folder: string): Spawn {
  return { ...s, command: "/usr/bin/sandbox-exec", args: ["-p", profile(folder), s.command, ...s.args] }
}

/** Whether the fence can hold: macOS with sandbox-exec (RAEA_NO_FENCE=1 turns it off, and the first run asks again). */
export const canFence = () => process.platform === "darwin" && !process.env.RAEA_NO_FENCE

/** Commands that reach outward, which ask even inside the fence: pushing, uploading, remote shells, other logins. */
const OUTWARD = /(^|[\s;&|(])(git\s+push|gh|ssh|scp|rsync|sftp|ftp|nc|curl\s[^|;&]*(-d|--data|-F|--form|-T|--upload-file|-X\s*(POST|PUT|PATCH|DELETE))|wget\s[^|;&]*--post|npm\s+(publish|login|adduser)|security|osascript|sudo|open)(\s|$)/

/** Inside the fence, a tool call goes ahead unless it reaches outward (a command above, or a fetch to the web). */
export function fenceAllows(toolCall?: acp.RequestPermissionRequest["toolCall"]): boolean {
  if (!toolCall) return false
  if (toolCall.kind === "fetch") return false
  const command = (toolCall.rawInput as { command?: unknown } | undefined)?.command
  if (typeof command === "string") return !OUTWARD.test(command)
  return true
}
