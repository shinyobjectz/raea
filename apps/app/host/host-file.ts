// Where an outside session finds the running app (Shane 11-09: `raea show` from any agent opens in raea, not Preview):
// the installed app's host writes its address to ~/.raea/app-host.json (RAEA_HOST_FILE) once it listens, and takes it
// away when it closes, if it's still its own. `raea show` and `raea library` (engine/cli native.ts) read it when they
// weren't started by the app (RAEA_FEED_HOST). A dev page or a test writes none unless it names a file.
// A second host (an app check run beside the person's app) never takes a file a live host holds: it took it, then
// removed it as its own when it closed, and the running app had none (11-18 and 11-26: `raea show` from Claude
// outside the app couldn't find it). The app's host also writes it again whenever it's gone or its holder has died.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { installedApp } from "./installed.ts"

export const HOST_FILE = () => process.env.RAEA_HOST_FILE || path.join(homedir(), ".raea", "app-host.json")

/** Only the installed app (on any system: installed.ts), windowed, or a host given a file of its own. */
const writes = () => !!process.env.RAEA_HOST_FILE || (installedApp() && process.env.RAEA_APP_HEADLESS !== "1")

/** the pid in the host file, if a process with it is running */
function liveHolder(file: string): number | null {
  try {
    const pid = (JSON.parse(readFileSync(file, "utf8")) as { pid?: number }).pid
    if (!pid) return null
    process.kill(pid, 0)
    return pid
  } catch (e) {
    // EPERM: it runs, as another user
    return (e as NodeJS.ErrnoException).code === "EPERM" ? -1 : null
  }
}

/** true when this host holds the file now: written, or already its own; false while another live host holds it */
export function writeHostFile(url: string): boolean {
  if (!writes()) return false
  const file = HOST_FILE()
  const holder = existsSync(file) ? liveHolder(file) : null
  if (holder !== null && holder !== process.pid) return false
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify({ url, pid: process.pid, version: process.env.RAEA_APP_VERSION ?? "dev", at: new Date().toISOString() }) + "\n")
  renameSync(`${file}.tmp`, file)
  return true
}

/** the file kept while this host runs: written again when it's gone or its holder died (every `ms`) */
export function keepHostFile(url: string, ms = 15_000): () => void {
  if (!writes()) return () => {}
  const t = setInterval(() => {
    try {
      writeHostFile(url)
    } catch {
      // a disk that refuses now may take it next time
    }
  }, ms)
  t.unref?.()
  return () => clearInterval(t)
}

export function removeHostFile() {
  if (!writes()) return
  const file = HOST_FILE()
  try {
    if (existsSync(file) && (JSON.parse(readFileSync(file, "utf8")) as { pid?: number }).pid === process.pid) rmSync(file)
  } catch {
    // a file another host wrote, or one that doesn't parse: left as it is
  }
}
