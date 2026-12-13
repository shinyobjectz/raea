import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { openCmd } from "./os-open.ts"
import { MEDIA } from "./paths.ts"
import type { UpdateStatus } from "./wire.ts"
import { updateFailed } from "./telemetry.ts"

// raea.app updates itself (docs/app.feature AP6). The channel is a manifest, raea-app.json, that tools/raea-app/build.sh
// writes beside the zip: {version, url, sha256, size}, url absolute (or relative to the manifest after redirects). The app names its channel in
// Info.plist (RaeaUpdateURL); launch.sh hands it here with the bundle's path and version (RAEA_APP_BUNDLE,
// RAEA_APP_VERSION, RAEA_UPDATE_URL). A newer version is downloaded, its sha256 checked, unzipped into the update folder
// (~/.raea/update, RAEA_UPDATE_DIR) and its signature checked against raea's Developer ID team and bundle id (as
// Squirrel.Mac does); only then is it "ready". The swap happens in launch.sh once the window closes: on a restart the
// page asks for, or on the next quit. Outside raea.app (the dev server, a node) there is nothing to update.
// The Windows and Linux apps (RAEA_APP_VERSION with no bundle) can't swap themselves yet: their channel is
// raea.io/download/<os> (RAEA_UPDATE_URL overrides it), whose redirect names the newest build's file
// (raea-0.1.2-windows-x86_64.app.exe), and a newer one is "available": the page offers it, and "download" opens it in
// the person's browser to install over this one (the Windows installer does; on Linux, as the first install was).
// POST /host/update {op: "status" | "check" | "restart" | "download"} -> Status.

const run = promisify(execFile)
const TEAM = "BJJZ79J5NL"
/** what a downloaded raea.app must satisfy: Apple's chain to raea's Developer ID, and raea.app's bundle id */
export const REQUIREMENT = `anchor apple generic and identifier "io.raea.app" and certificate leaf[subject.OU] = "${TEAM}"`

export interface Manifest {
  version: string
  url: string
  sha256: string
  size?: number
  /** the release's feature loop (docs/release.feature RL7): a short, silent MP4 the update card plays */
  video?: string
}

/** a feature loop bigger than this isn't fetched; the card shows without it */
const VIDEO_MAX = 40 << 20

/** The release's feature loop, kept in the feed's media (whats-new/<version>.mp4) so the window plays it from disk:
 *  its path under /media, or undefined when there's none or it can't be had. Fetched once per version. */
export async function featureLoop(m: Pick<Manifest, "version" | "video">, base: string): Promise<string | undefined> {
  if (!m.video || !/^[\w.-]+$/.test(m.version)) return undefined
  const rel = `whats-new/${m.version}.mp4`
  const file = path.join(process.env.RAEA_FEED_MEDIA ?? MEDIA, rel)
  if (await access(file).then(() => true, () => false)) return rel
  try {
    const r = await fetch(new URL(m.video, base), { redirect: "follow" })
    if (!r.ok || Number(r.headers.get("content-length") ?? 0) > VIDEO_MAX) return undefined
    const bytes = Buffer.from(await r.arrayBuffer())
    if (bytes.length > VIDEO_MAX || bytes.subarray(4, 8).toString("latin1") !== "ftyp") return undefined
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(`${file}.part`, bytes)
    await rename(`${file}.part`, file)
    return rel
  } catch {
    return undefined
  }
}
export type Status = UpdateStatus

/** semver order, prereleases before their release and compared field by field (dev.3 < dev.10) */
export function newer(a: string, b: string): boolean {
  const split = (v: string) => {
    const [core, pre] = v.replace(/^v/, "").split("-", 2) as [string, string | undefined]
    return { core: core.split(".").map(Number), pre: pre?.split(".") }
  }
  const x = split(a), y = split(b)
  for (let i = 0; i < 3; i++) if ((x.core[i] ?? 0) !== (y.core[i] ?? 0)) return (x.core[i] ?? 0) > (y.core[i] ?? 0)
  if (!x.pre || !y.pre) return !x.pre && !!y.pre
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i]
    if (p === undefined || q === undefined) return q === undefined
    if (p === q) continue
    const np = /^\d+$/.test(p), nq = /^\d+$/.test(q)
    if (np && nq) return Number(p) > Number(q)
    if (np !== nq) return nq
    return p > q
  }
  return false
}

const DIR = () => process.env.RAEA_UPDATE_DIR ?? path.join(homedir(), ".raea/update")
/** where a person gets raea.app by hand when it can't update itself */
export const MAC_DOWNLOAD = "https://raea.io/download/mac"

/** raea-after.sh's note of a swap it couldn't do (tools/raea-app/after.sh `kept`): the version and why */
async function failedNote(): Promise<{ version: string; why: string } | null> {
  try {
    const n = JSON.parse(await readFile(path.join(DIR(), "failed"), "utf8")) as { version?: unknown; why?: unknown }
    return typeof n.version === "string" && typeof n.why === "string" ? { version: n.version, why: n.why } : null
  } catch {
    return null
  }
}

/** the desktop app's systems besides the Mac, by Node's name, as raea.io/download names them */
const OTHER: Partial<Record<NodeJS.Platform, string>> = { win32: "windows", linux: "linux" }

/** The version in a Windows or Linux app build's file name (the end of the channel's redirect), or undefined for
 * anything else: the engine alone, or the releases page while a system has no app build. */
export function buildVersion(location: string): string | undefined {
  const file = decodeURIComponent(location.split(/[?#]/)[0]!.split("/").pop() ?? "")
  return /^raea-(\d[^/]*?)-(windows|linux)-x86_64\.app\.(exe|msi|zip|tar\.gz|AppImage)$/.exec(file)?.[1]
}

export function updater(platform: NodeJS.Platform = process.platform) {
  const bundle = process.env.RAEA_APP_BUNDLE
  const version = process.env.RAEA_APP_VERSION
  // a Windows or Linux app: launch.ps1 and linux/launch.sh say its version but carry no bundle
  const other = !bundle && version ? OTHER[platform] : undefined
  const channel = process.env.RAEA_UPDATE_URL ?? (other && `https://raea.io/download/${other}`)
  const s: Status = (bundle || other) && version ? { app: true, version, state: channel ? "idle" : "off" } : { app: false, state: "off" }
  let job: Promise<Status> | undefined
  // a failed update in usage statistics (telemetry.ts updateFailed, docs/telemetry.feature TM4): once a run for each
  // version and cause, so a check every six hours while offline isn't a row each time
  const tolds = new Set<string>()
  const told = (to: string | undefined, e: unknown) => {
    const k = `${to}|${e instanceof Error ? e.message : String(e)}`
    if (!tolds.has(k)) tolds.add(k), updateFailed(to, e)
  }

  /** Windows and Linux: the channel's redirect names the newest build; nothing is downloaded here */
  async function lookOnly(): Promise<Status> {
    s.state = "checking"
    s.error = undefined
    const r = await fetch(channel!, { redirect: "manual" })
    s.checked = new Date().toISOString()
    const to = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null
    if (!to && r.status !== 404) throw new Error(`the update channel answered ${r.status}`)
    // 404, the engine alone or the releases page: no app build for this system yet, so nothing newer
    const v = to ? buildVersion(to) : undefined
    if (!v || !newer(v, version!)) return Object.assign(s, { state: "current", next: undefined, download: undefined })
    // the feature loop is named in the Mac's manifest (raea.io/download/app), which says the same version
    const manifest = process.env.RAEA_UPDATE_MANIFEST ?? new URL("/download/app", channel!).href
    s.video = await fetch(manifest, { redirect: "follow" })
      .then((m) => (m.ok ? (m.json() as Promise<Manifest>).then((j) => (j.version === v ? featureLoop(j, m.url) : undefined)) : undefined))
      .catch(() => undefined)
    return Object.assign(s, { state: "available", next: v, download: new URL(to!, channel).href })
  }

  async function fetchAndCheck(): Promise<Status> {
    if (other) return lookOnly()
    s.state = "checking"
    s.error = undefined
    const r = await fetch(channel!, { redirect: "follow" })
    // 404: no release carries an app yet (raea.io/download/app), which is "up to date", not a fault
    if (r.status === 404) return Object.assign(s, { state: "current", next: undefined, checked: new Date().toISOString() })
    if (!r.ok) throw new Error(`the update channel answered ${r.status}`)
    const m = (await r.json()) as Manifest
    s.checked = new Date().toISOString()
    if (!m.version || !m.url || !/^[0-9a-f]{64}$/.test(m.sha256 ?? "")) throw new Error("the update channel's manifest is incomplete")
    if (!newer(m.version, version!)) return Object.assign(s, { state: "current", next: undefined })
    // the release's feature loop for the card, beside the app's download (small; the card shows without it)
    const loop = featureLoop(m, r.url).then((v) => (s.video = v))
    // the swap after the last window closed couldn't put this version in (raea-after.sh's note): say so, and offer it
    // from raea.io to install by hand, rather than Restart to update again (a manual check clears the note and retries)
    const kept = await failedNote()
    if (kept?.version === m.version) {
      await loop
      told(m.version, kept.why)
      return Object.assign(s, { state: "failed", next: m.version, error: kept.why, download: MAC_DOWNLOAD })
    }
    const dir = path.join(DIR(), m.version)
    const app = path.join(dir, "raea.app")
    // already downloaded and checked by an earlier run
    if ((await readFile(path.join(dir, "ok"), "utf8").catch(() => "")) === m.sha256) {
      await loop
      return ready(m.version, app)
    }
    s.state = "downloading"
    s.next = m.version
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const zip = path.join(dir, "raea.app.zip")
    // macOS's curl, not fetch: undici's parser asserts (and takes the host down) when a server closes mid-backpressure
    await run("/usr/bin/curl", ["-fsSL", "--retry", "2", "-o", zip, new URL(m.url, r.url).href], { maxBuffer: 1 << 20 }).catch((e: { stderr?: string }) => {
      throw new Error(`downloading ${m.version}: ${(e.stderr ?? "").trim() || "curl failed"}`)
    })
    const hash = createHash("sha256")
    await pipeline(createReadStream(zip), hash)
    const got = hash.digest("hex")
    if (got !== m.sha256) throw new Error(`${m.version}'s download doesn't match its sha256 (${got.slice(0, 12)})`)
    await run("/usr/bin/ditto", ["-x", "-k", zip, dir])
    await rm(zip)
    await verify(app, m.version)
    await writeFile(path.join(dir, "ok"), m.sha256)
    await loop
    return ready(m.version, app)
  }

  /** the unzipped app is raea's, signed and whole, and the version the manifest named */
  async function verify(app: string, v: string) {
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", `-R=${REQUIREMENT}`, app]).catch((e: { stderr?: string }) => {
      throw new Error(`${v} isn't signed by raea: ${(e.stderr ?? "").trim().split("\n").pop()}`)
    })
    const { stdout } = await run("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", path.join(app, "Contents/Info.plist")])
    if (stdout.trim() !== v) throw new Error(`the download says it's ${stdout.trim()}, not ${v}`)
  }

  /** launch.sh swaps in what `pending` names once the window closes */
  async function ready(v: string, app: string) {
    await writeFile(path.join(DIR(), "pending"), `${app}\n`)
    return Object.assign(s, { state: "ready", next: v })
  }

  function check(): Promise<Status> {
    if (!s.app || !channel) return Promise.resolve(s)
    job ??= fetchAndCheck()
      .catch((e: Error) => (told(s.next, e), Object.assign(s, { state: "failed", error: e.message })))
      .finally(() => (job = undefined))
    return job
  }

  return {
    status: () => ({ ...s }),
    check,
    /** checks now and then every six hours, unless RAEA_UPDATE=0 */
    start() {
      if (!s.app || !channel || process.env.RAEA_UPDATE === "0") return
      void check()
      setInterval(() => void check(), 6 * 3600_000).unref()
    },
    /** asks launch.sh to swap and start the new version: it closes the window, which ends this host */
    async restart(): Promise<Status> {
      if (s.state !== "ready") throw new Error("no update is ready")
      await writeFile(path.join(DIR(), "restart"), "")
      const pid = Number(await readFile(path.join(DIR(), "window.pid"), "utf8").catch(() => ""))
      if (!pid) throw new Error("raea's window isn't known to this host")
      setTimeout(() => process.kill(pid, "SIGTERM"), 200)
      return { ...s }
    },
    /** Windows and Linux, or a Mac whose swap failed: opens the newer build in the person's browser, to install by hand */
    async download(): Promise<Status> {
      if ((s.state !== "available" && s.state !== "failed") || !s.download) throw new Error("no update is available to download")
      const c = openCmd(s.download, platform)
      await run(c.bin, c.args).catch((e: { code?: number; stderr?: string }) => {
        if (!c.anyExit || typeof e.code !== "number") throw new Error(`couldn't open ${s.download}: ${(e.stderr ?? "").trim() || "the browser didn't start"}`)
      })
      return { ...s }
    },
    ask(b: { op?: string }) {
      // a check runs on while the page follows it by status; one the person asks for tries a failed swap again
      if (b.op === "check") return rm(path.join(DIR(), "failed"), { force: true }).then(() => (void check(), { ...s }))
      if (b.op === "restart") return this.restart()
      if (b.op === "download") return this.download()
      return Promise.resolve({ ...s })
    },
  }
}
