import { execFile } from "node:child_process"
import { createReadStream, existsSync, mkdirSync, readFileSync, watch, writeFileSync, type FSWatcher } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import os from "node:os"
import path from "node:path"
import { API, readAccount } from "../auth.ts"
import { client, type Client, type Token } from "./api.ts"
import { asQuery, f16, modelState, modelCached, texts } from "./embed.ts"
import { indexFile, type Kind } from "./index-file.ts"
import { runJob, type Job as CloudJob } from "./job.ts"
import { isLocal, localIndex } from "./local.ts"
import { posterFile, withPosters, type Placed } from "./posters.ts"
import { ensure } from "../preview/proxies.ts"
import { sendFile } from "../send-file.ts"
import { forget, measure, placeOf, scan, volumes, type Volume } from "./scan.ts"
import { osWords } from "../../src/lib/machine.ts"

// Libraries on this machine (raea-platform docs/libraries.feature): POST /host/library {op, ...}
//   list {workspace?}                                  -> {libraries}  (raea-api's, with each source's local state)
//   create {workspace, name, by?, where?: cloud|local|best}  -> library (local unless asked for the cloud; best: the cloud when the plan has room there)
//   rename {library, name} | delete {library}
//   add {library, path, by?}                           -> source; an agent's (by: "agent:NAME") path the person
//                                                         hasn't granted comes back {state: "needs-approval", path}
//   requests {library?}                                -> {requests}  agents' folders waiting for the person
//   approve {library, path}                            -> source  (the person's yes, from the page)
//   deny {request}                                     -> {ok}
//   pick {prompt?}                                     -> {path | null}  the system's folder chooser
//   volumes                                            -> {volumes}  drives plugged in now
//   remove {source}
//   scan {source?}                                     -> {queued}  (all of this machine's sources when none)
//   files {library, after?}                            -> raea-api's list, with local paths
//   tag {sha256, tags}
//   search {workspace, words, libraries?, kind?, tags?, path?, limit?, sound?} -> {by, hits}, each with `local` when this
//                                                         computer has it; sound: true ranks only sound (a described sound)
//   status                                             -> {model, queue, indexing, done, failed, errors}
//   drives                                             -> {connections}  the Google Drive accounts connected to raea
//   drive-connect                                      -> {url}  open it in the browser to connect one
//   drive-pick {connection}                            -> {url, state}  Google's Picker, to open in the browser
//   drive-picked {library, connection, state}          -> {files: null} while the person picks, then the picked files
//                                                         put in the library's drive source (made on first use) and
//                                                         queued for the cloud indexer: {files, queued}
//   jobs {library}                                     -> {jobs}  the index jobs for its cloud and Drive files
//   claim                                              -> {ran}  index the account's waiting cloud and Drive files now
// Two indexes answer: raea-api's cloud libraries (turbopuffer; a paid plan's) and the local one (local.ts: Free and
// signed out, everything on this machine). Each library and source goes to the index that holds it, by its id; a new
// library stays here unless made with where: "cloud" on a plan that has it (RAEA_LIBRARY_MODE=cloud makes that the
// default, =local refuses the cloud even for search), and search asks
// both and merges by score (both fuse the same way).
// Sources this machine can read (its folders, and drives plugged in, by volume UUID) are scanned at start, watched,
// and their new files indexed one at a time in the background. A drive unplugged marks its sources offline.
// Files no computer has (a cloud source's, a Drive source's) are indexed by one of the account's own computers, never
// by raea's servers (LB6b): with nothing of its own to index and on mains power, this one claims the account's waiting
// jobs from raea-api, one at a time, and runs each with the runner raea's own indexer used (job.ts).

interface Source { id: string; library_id: string; kind: string; device_id: string | null; volume: string | null; root: string; label: string; online: boolean }
interface Library { id: string; workspace: string; name: string; sources: Source[]; files: number; indexed: number }
interface Job { source: string; file: string; rel: string; sha: string; kind: Kind }

const GRANTS = () => process.env.RAEA_LIBRARY_GRANTS ?? path.join(os.homedir(), ".raea/library/granted.json")
const granted = (): string[] => (existsSync(GRANTS()) ? JSON.parse(readFileSync(GRANTS(), "utf8")) : [])
function grant(p: string) {
  mkdirSync(path.dirname(GRANTS()), { recursive: true })
  writeFileSync(GRANTS(), JSON.stringify([...new Set([...granted(), p])]))
}
const isGranted = (p: string) => granted().some((g) => p === g || p.startsWith(g.endsWith("/") ? g : g + "/"))

/** An agent's folder waiting for the person's yes, kept across restarts. */
export interface Request { id: string; library: string; path: string; by: string; at: number }
const REQUESTS = () => process.env.RAEA_LIBRARY_REQUESTS ?? path.join(os.homedir(), ".raea/library/requests.json")
const requests = (): Request[] => (existsSync(REQUESTS()) ? JSON.parse(readFileSync(REQUESTS(), "utf8")) : [])
function keepRequests(r: Request[]) {
  mkdirSync(path.dirname(REQUESTS()), { recursive: true })
  writeFileSync(REQUESTS(), JSON.stringify(r))
}
function ask(library: string, p: string, by: string): Request {
  const was = requests().find((r) => r.library === library && r.path === p)
  if (was) return was
  const r = { id: `rq-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, library, path: p, by, at: Date.now() }
  keepRequests([...requests(), r])
  return r
}
const answered = (library: string, p: string) => keepRequests(requests().filter((r) => !(r.library === library && r.path === p)))

/** What reads in moments: onboarding reads a folder this small at once, and a bigger one after (addSource quick). */
const QUICK = { files: 40, bytes: 4 * 1024 ** 3 }

/** The system's own folder chooser on each system, or null when the person cancels. */
function chooseFolder(prompt: string): Promise<string | null> {
  // tests answer for the person (raea apps/site/api test/library-page.sh): no dialog on anyone's screen
  // and only into a library of their own: a pick with this computer's real library home put test folders in a person's Footage
  if (process.env.RAEA_LIBRARY_PICK && !(process.env.RAEA_LIBRARY_HOME && process.env.RAEA_LIBRARY_GRANTS)) return Promise.reject(new Error("RAEA_LIBRARY_PICK needs RAEA_LIBRARY_HOME and RAEA_LIBRARY_GRANTS (a test's own library)"))
  if (process.env.RAEA_LIBRARY_PICK) return Promise.resolve(process.env.RAEA_LIBRARY_PICK)
  const picked = (out: string) => out.trim().replace(/(?<=.)[\\/]$/, "") || null
  if (process.platform === "darwin") {
    const script = `POSIX path of (choose folder with prompt ${JSON.stringify(prompt)})`
    return new Promise((ok) => execFile("osascript", ["-e", script], (e, out) => ok(e ? null : picked(out))))
  }
  if (process.platform === "win32") {
    // Windows' own folder dialog, from the PowerShell every Windows has; the prompt goes in the environment, never in
    // the command, and the path comes back as UTF-8 (a folder named in Cyrillic or with an accent is still its name)
    const ps = "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = $env:RAEA_CHOOSE_PROMPT; $d.ShowNewFolderButton = $true; if ($d.ShowDialog() -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; [Console]::Out.Write($d.SelectedPath) }"
    return new Promise((ok) => execFile("powershell.exe", ["-NoProfile", "-STA", "-NonInteractive", "-Command", ps], { env: { ...process.env, RAEA_CHOOSE_PROMPT: prompt }, windowsHide: true, encoding: "utf8" }, (e, out) => ok(e ? null : picked(out))))
  }
  // Linux: the desktop's own chooser, GNOME's (zenity) or KDE's (kdialog), whichever is there
  const tries: [string, string[]][] = [["zenity", ["--file-selection", "--directory", `--title=${prompt}`]], ["kdialog", ["--title", prompt, "--getexistingdirectory", os.homedir()]]]
  return new Promise((ok, no) => {
    const next = (i: number) => {
      if (i === tries.length) return no(new Error("no folder chooser on this computer (zenity or kdialog); give a path"))
      // a chooser that isn't installed is the next one's turn; one the person closed answers with nothing
      execFile(tries[i][0], tries[i][1], (e, out) => ((e as NodeJS.ErrnoException | null)?.code === "ENOENT" ? next(i + 1) : ok(e ? null : picked(out))))
    }
    next(0)
  })
}

/** Whether this computer is on mains power: a laptop on battery leaves the account's cloud index jobs to another. */
function onPower(): Promise<boolean> {
  if (process.platform !== "darwin" || process.env.RAEA_LIBRARY_ON_BATTERY === "1") return Promise.resolve(true)
  return new Promise((ok) => execFile("pmset", ["-g", "batt"], (e, out) => ok(!!e || !out.includes("'Battery Power'"))))
}

/** files a call when a scan sends a source's files to raea-api (sync) */
const SYNC_BATCH = 150

export function libraries(token: Token) {
  const cloud = client(token)
  const local = localIndex()
  const on = (id: string | undefined): Client => (isLocal(id) ? local : cloud)
  // whether this account has cloud libraries: signed in, not Free (raea-api answers 402), and with room in raea's
  // cloud storage at all. An admin on Free passes the first and has none of the second (storage.ts: Free keeps
  // nothing), which gave Stay a cloud library refusing every file (Shane 11-12: "dont i have a free plan that would
  // mean no cloud storage?"); asked again after 5 min
  let cloudAsked: { ok: boolean; at: number } | null = null
  /** whether the plan keeps anything in raea's cloud storage (Free's allowance is 0), or, unsure, that it does */
  // (within the same 20 s as the libraries check: a stalled raea-api held the page's list for 60 s more here)
  const roomIn = (c: Client) => c.call<{ allowance?: number }>("GET", "/v1/storage/usage", undefined, 20_000).then((u) => u.allowance !== 0, () => true)
  // asked once however many ops want it at once (11-15: the page's list, status and files each asked raea-api twice
  // over when the five minutes ran out together)
  let cloudAsking: Promise<boolean> | null = null
  /** why raea-api couldn't say (unreachable, slow): the page's listing says so, and it's asked again in 30 s, not 5 min */
  let cloudUnsure: string | null = null
  async function cloudOK(): Promise<boolean> {
    if (process.env.RAEA_LIBRARY_MODE === "local") return false
    if (cloudAsked && Date.now() - cloudAsked.at < (cloudUnsure ? 30_000 : 300_000)) return cloudAsked.ok
    cloudAsking ??= (async () => {
      let ok = false
      let unsure: string | null = null
      if (await cloud.signedIn())
        ok = await cloud.call("GET", "/v1/libraries?workspace=-", undefined, 20_000).then(
          () => roomIn(cloud),
          (e: { status?: number; message?: string }) => (e.status === 402 ? false : ((unsure = e.message ?? "raea-api didn't answer"), !!cloudAsked?.ok)),
        )
      cloudAsked = { ok, at: Date.now() }
      cloudUnsure = unsure
      return ok
    })().finally(() => (cloudAsking = null))
    return cloudAsking
  }
  const queue: Job[] = []
  const queued = new Set<string>()
  const watchers = new Map<string, FSWatcher & { root?: string }>()
  const timers = new Map<string, NodeJS.Timeout>()
  let working: { job: Job; step: string } | null = null
  /** a scan sending a source's files to raea-api, while it does */
  let scanning: { source: string; sent: number; of: number } | null = null
  let done = 0, failed = 0
  const errors: { file: string; error: string; at: number }[] = []
  let mounted: Volume[] = []
  let device: string | null = null

  /** Where a source is on this machine now, or null. */
  function rootOf(s: Source): string | null {
    if (s.kind === "folder") return (s.device_id === device || s.device_id === "local") && existsSync(s.root) ? s.root : null
    if (s.kind === "volume") {
      const v = mounted.find((m) => m.uuid === s.volume)
      return v ? path.join(v.mount, s.root) : null
    }
    return null // a cloud or drive source's files are indexed by claimed jobs (claimJobs, LB6b)
  }

  /** this computer's libraries and the account's cloud ones, asked at once. `tolerant` (the page's listing): raea-api failing
   *  or slow leaves this computer's libraries listed and says why in `cloudError`; before 11-15 it failed the whole list (the
   *  local ones went too) after up to a minute. Everything else wants the cloud's answer or the error. */
  async function listAll(workspace?: string, tolerant = false): Promise<{ libraries: Library[]; cloudError: string | null }> {
    const q = `/v1/libraries${workspace ? `?workspace=${encodeURIComponent(workspace)}` : ""}`
    // the plan check that couldn't reach raea-api is said too (it listed no cloud libraries and no reason)
    const theirs = cloudOK().then((ok) =>
      ok ? cloud.call<{ libraries: Library[] }>("GET", q, undefined, tolerant ? 20_000 : undefined).then((r) => r.libraries.map((l) => ({ ...l, where: "cloud" })))
      : tolerant && cloudUnsure ? Promise.reject(new Error(cloudUnsure))
      : [],
    )
    const [here, there] = await Promise.all([
      local.call<{ libraries: Library[] }>("GET", q).then((r) => r.libraries),
      tolerant ? theirs.then((l) => ({ l, e: null }), (e: Error) => ({ l: [] as Library[], e: e.message })) : theirs.then((l) => ({ l, e: null })),
    ])
    const libs = [...here, ...there.l].sort((a, b) => a.name.localeCompare(b.name))
    for (const l of libs) for (const x of l.sources) sources.set(x.id, x)
    return { libraries: libs, cloudError: there.e }
  }
  const all = (workspace?: string) => listAll(workspace).then((r) => r.libraries)

  /** this computer's device id and the drives plugged in, read again when older than `ms` (the page's listing asked for both
   *  on every call: a diskutil per drive, every 3 s while the Library was open). The drives poll keeps them current. */
  let placeAt = 0
  let placing: Promise<void> | null = null
  function freshPlace(ms = 30_000): Promise<void> {
    if (Date.now() - placeAt < ms) return Promise.resolve()
    placing ??= (async () => {
      const [account, v] = await Promise.all([readAccount(), volumes()])
      device = account?.device ?? null
      mounted = v
      placeAt = Date.now()
    })().finally(() => (placing = null))
    return placing
  }
  // the sources last listed, by id: where a listed file is on this computer, for its poster (posters.ts)
  const sources = new Map<string, Source>()
  const asked = new Set<string>()
  const placed = (id: string): Placed | null => {
    const src = sources.get(id), root = src ? rootOf(src) : null
    return src && root ? { label: src.label, root } : null
  }

  /** a scan that didn't reach raea-api: said where the page shows the indexer's errors, so the library doesn't read
   *  "Up to date" with nothing indexed */
  function scanFailed(s: Source, e: unknown) {
    scanning = null
    errors.unshift({ file: s.label, error: `Couldn't scan: ${(e as Error).message}`, at: Date.now() })
    errors.length = Math.min(errors.length, 20)
  }

  async function sync(s: Source): Promise<number> {
    const root = rootOf(s)
    if (!root) {
      if (s.kind === "volume" && s.online) await on(s.id).call("POST", `/v1/libraries/sources/${s.id}/files`, { online: false })
      return 0
    }
    const { found, gone } = await scan(s.id, root)
    const need = new Set<string>()
    // SYNC_BATCH files a call: raea-api reads a few rows a file, and 979 in one call (Stay's folder, 11-12) outlasted the
    // client's 60 s, so the files were listed but none was ever queued to index. A scan sends every file each time, so
    // one that failed part-way is whole again on the next.
    for (let i = 0; i < Math.max(found.length, gone.length, 1); i += SYNC_BATCH) {
      scanning = { source: s.label, sent: i, of: found.length }
      const r = await on(s.id).call<{ index: string[] }>("POST", `/v1/libraries/sources/${s.id}/files`, { upsert: found.slice(i, i + SYNC_BATCH), remove: gone.slice(i, i + SYNC_BATCH), online: true })
      r.index.forEach((h) => need.add(h))
    }
    scanning = null
    let n = 0
    for (const f of found) {
      if (!need.has(f.sha256) || queued.has(f.sha256)) continue
      queued.add(f.sha256)
      queue.push({ source: s.id, file: path.join(root, f.path), rel: `${s.label}/${f.path}`, sha: f.sha256, kind: f.kind })
      n++
    }
    watchSource(s, root)
    void drain()
    return n
  }

  function watchSource(s: Source, root: string) {
    if (watchers.has(s.id)) return
    try {
      const w = watch(root, { recursive: true }, () => {
        clearTimeout(timers.get(s.id))
        timers.set(s.id, setTimeout(() => void sync(s).catch((e) => scanFailed(s, e)), 10_000))
      })
      w.on("error", () => (w.close(), watchers.delete(s.id)))
      watchers.set(s.id, Object.assign(w, { root }))
    } catch {
      /* a root that can't be watched is scanned at start and on demand */
    }
  }

  async function drain() {
    if (working || claiming) return
    while (queue.length) {
      const job = queue.shift()!
      working = { job, step: "starting" }
      try {
        await indexFile(on(job.source), job.file, job.rel, job.sha, job.kind, (step) => (working = { job, step }))
        done++
      } catch (e) {
        failed++
        errors.unshift({ file: job.rel, error: (e as Error).message, at: Date.now() })
        errors.length = Math.min(errors.length, 20)
        // raea's storage refused the file for the account's room (11-12: an account with no storage had 3,453 of
        // Stay's files queued, each read by the model and refused in turn): the rest for raea's cloud would be refused
        // too, so they wait for the next scan, after the plan or the room changes
        if ((e as { code?: string }).code === "over_allowance") {
          const cloudJobs = queue.filter((j) => !isLocal(j.source))
          for (const j of cloudJobs) queued.delete(j.sha)
          queue.splice(0, queue.length, ...queue.filter((j) => isLocal(j.source)))
          errors.unshift({ file: job.rel, error: `Indexing stopped: ${(e as Error).message}. ${cloudJobs.length} more wait for the next scan.`, at: Date.now() })
        }
      } finally {
        queued.delete(job.sha)
      }
    }
    working = null
    void claimJobs()
  }

  // LB6b: the account's cloud and Drive files wait for one of its computers, since raea's servers index nothing for it.
  // This one takes them while its own files are done and it isn't on battery; its own files come first, so a file found
  // here stops the claiming after the job in hand. RAEA_LIBRARY_MACHINE_JOBS=0 leaves them to the account's others.
  let claiming = false
  async function claimJobs(): Promise<number> {
    if (claiming || working || queue.length || process.env.RAEA_LIBRARY_MACHINE_JOBS === "0") return 0
    claiming = true
    let n = 0
    try {
      if (!(await cloudOK()) || !(await onPower())) return 0
      while (!queue.length) {
        const { job } = await cloud.call<{ job: CloudJob | null }>("POST", "/v1/libraries/jobs/claim", {})
        if (!job) break
        const rel = `Cloud/${job.name}`
        working = { job: { source: "", file: "", rel, sha: job.sha256, kind: job.kind }, step: "starting" }
        const r = await runJob(API(), job, (step) => working && (working.step = step.slice(job.id.length + 1)))
        working = null
        n++
        if (r.ok) done++
        else {
          failed++
          errors.unshift({ file: rel, error: r.error ?? "failed", at: Date.now() })
          errors.length = Math.min(errors.length, 20)
        }
      }
    } catch {
      /* offline, signed out or no cloud libraries on the plan: asked again on the next round */
    } finally {
      claiming = false
      working = null
    }
    if (queue.length) void drain()
    return n
  }
  const claimRound = setInterval(() => void claimJobs(), Number(process.env.RAEA_LIBRARY_CLAIM_S ?? 300) * 1000)
  claimRound.unref()

  async function syncAll(): Promise<number> {
    device = (await readAccount())?.device ?? null
    mounted = await volumes()
    let n = 0
    for (const l of await all()) for (const s of l.sources) n += await sync(s).catch((x) => (scanFailed(s, x), 0))
    return n
  }

  // drives come and go: when the set of mounted volumes changes, sources on them come online (and are scanned) or
  // go offline
  let lastVolumes = ""
  const poll = setInterval(async () => {
    const v = await volumes()
    const key = v.map((x) => x.uuid).sort().join(",")
    if (key === lastVolumes) return
    lastVolumes = key
    mounted = v
    for (const [id, w] of watchers) {
      if (w.root && !existsSync(w.root)) {
        w.close()
        watchers.delete(id)
      }
    }
    await syncAll().catch(() => {})
  }, 30_000)
  poll.unref()

  /** quick (onboarding's footage folder): a folder that reads in moments is read now; a bigger one is added and read
   *  later (a scan of it, or the host's next start), so it doesn't slow the first project down */
  async function addSource(library: string, abs: string, by?: string, quick = false) {
    const p = path.resolve(abs.replace(/^~(?=$|\/)/, os.homedir()))
    if (!existsSync(p)) throw new Error(osWords(`${p} doesn't exist on this Mac`))
    if (by?.startsWith("agent:") && !isGranted(p)) return { state: "needs-approval", ...ask(library, p, by) }
    grant(p)
    answered(library, p)
    const size = quick ? await measure(p) : null
    const later = !!size && !(size.done && size.files <= QUICK.files && size.bytes <= QUICK.bytes)
    const place = await placeOf(p)
    const body = place.kind === "volume"
      ? { kind: "volume", volume: place.volume.uuid, root: place.inner, label: `${place.volume.name}${place.inner === "/" ? "" : place.inner}` }
      : { kind: "folder", root: p, label: p.startsWith(os.homedir()) ? `~${p.slice(os.homedir().length)}` : p }
    const s = await on(library).call<Source>("POST", `/v1/libraries/${library}/sources`, body)
    // known at once, so its files' posters are found before the next listing
    sources.set(s.id, s)
    device = (await readAccount())?.device ?? device
    mounted = await volumes()
    if (!later) void sync(s).catch((e) => scanFailed(s, e))
    return size ? { ...s, files: size.files, more: !size.done, later } : s
  }

  /** The file on this machine for a hit's locations, when there is one. */
  function localOf(locations: { kind: string; root: string; volume: string | null; device_id: string | null; path: string }[]): string | null {
    for (const l of locations) {
      const root = rootOf({ ...l, id: "", library_id: "", label: "", online: true } as Source)
      if (root && existsSync(path.join(root, l.path))) return path.join(root, l.path)
    }
    return null
  }

  /** A file to put on a review link (docs/review.feature R6f, Shane 11-11: "only cloud libraries can be shared"): one of a
   *  cloud library's files, named as its listing names it (its source and `label/path`), as its copy on this computer or,
   *  when it's in raea's storage already, its hash. A library on this computer only keeps its files here. Nothing outside
   *  the library's own folders can be named, so a link (or an agent asking for one) never reaches any other file. */
  async function shareable(b: Record<string, unknown>): Promise<{ file: string } | { stored: string; name: string }> {
    const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "")
    const library = str("library"), source = str("source"), p = str("path")
    const name = path.basename(p) || "this file"
    if (isLocal(library)) throw new Error(osWords(`${name} is in a library on this Mac only, and only a cloud library's files go out on a review link. Make a cloud library (Library, +) for what you share.`))
    if (!(await cloudOK())) throw new Error("Review links share from a cloud library, which comes with Pro.")
    device = (await readAccount())?.device ?? null
    mounted = await volumes()
    const lib = (await all()).find((l) => l.id === library)
    if (!lib) throw new Error("That library isn't there any more.")
    const src = lib.sources.find((x) => x.id === source)
    if (!src) throw new Error(`${name}'s folder isn't in this library any more.`)
    if (src.kind === "cloud") {
      if (!/^[0-9a-f]{64}$/.test(str("sha256"))) throw new Error("Which file? Its hash is needed.")
      return { stored: str("sha256"), name }
    }
    if (src.kind === "drive") throw new Error(`${name} is in Google Drive; put it in one of this library's folders to share it.`)
    const root = rootOf(src)
    if (!root) throw new Error(`${name} is on ${src.kind === "volume" ? "a drive that isn't plugged in" : "another computer"}; share it from there.`)
    const rel = p.startsWith(`${src.label}/`) ? p.slice(src.label.length + 1) : ""
    const file = path.resolve(root, rel)
    if (!rel || !file.startsWith(root.endsWith(path.sep) ? root : root + path.sep) || !existsSync(file)) throw new Error(osWords(`${name} isn't in this library's folder on this Mac any more.`))
    return { file }
  }

  return {
    start: () => void syncAll().then(() => claimJobs()).catch(() => {}),
    shareable,
    /** GET /host/library/thumb?k=SHA: a poster from the local index */
    thumb(req: IncomingMessage, res: ServerResponse) {
      const q = new URL(req.url ?? "/", "http://host").searchParams
      // a file not indexed yet: its small still from the preview's store, made once
      if (q.get("s")) {
        const file = posterFile(q, placed)
        if (!file) return void ((res.statusCode = 404), res.end())
        return void ensure(file, "thumb").then((e) => sendFile(req, res, e.path), () => ((res.statusCode = 404), res.end()))
      }
      const f = local.blobPath(q.get("k") ?? "")
      if (!f) return void ((res.statusCode = 404), res.end())
      res.setHeader("content-type", "image/webp")
      res.setHeader("cache-control", "private, max-age=31536000, immutable")
      createReadStream(f).pipe(res)
    },
    close() {
      local.close()
      clearInterval(poll)
      clearInterval(claimRound)
      for (const w of watchers.values()) w.close()
      for (const t of timers.values()) clearTimeout(t)
    },
    async ask(b: Record<string, unknown>) {
      const s = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : undefined)
      switch (b.op) {
        case "list": {
          const [, r] = await Promise.all([freshPlace(), listAll(s("workspace"), true)])
          return { libraries: r.libraries.map((l) => ({ ...l, sources: l.sources.map((x) => ({ ...x, here: !!rootOf(x) })) })), cloud_error: r.cloudError }
        }
        case "create": {
          // local by default (Shane 11-04): a library goes to the cloud only when asked (or RAEA_LIBRARY_MODE=cloud), and
          // only when the plan has cloud libraries
          // best: the cloud when the plan keeps files there, else this computer (a project's library, Projects.tsx)
          const wantCloud = b.where === "cloud" || (b.where === "best" && (await cloudOK())) || (b.where !== "local" && b.where !== "best" && process.env.RAEA_LIBRARY_MODE === "cloud")
          if (wantCloud && !(await cloudOK())) throw Object.assign(new Error(osWords("Cloud libraries come with Pro; this one can live on this Mac.")), { status: 402 })
          const where = wantCloud ? cloud : local
          return where.call("POST", "/v1/libraries", { workspace: s("workspace"), name: s("name"), by: s("by") })
        }
        case "rename":
          return on(s("library")).call("PATCH", `/v1/libraries/${s("library")}`, { name: s("name") })
        case "delete":
          return on(s("library")).call("DELETE", `/v1/libraries/${s("library")}`)
        case "add":
          return addSource(s("library")!, s("path")!, s("by"), b.quick === true)
        case "approve":
          return addSource(s("library")!, s("path")!)
        case "requests":
          return { requests: requests().filter((r) => !s("library") || r.library === s("library")) }
        case "deny":
          keepRequests(requests().filter((r) => r.id !== s("request")))
          return { ok: true }
        case "pick":
          return { path: await chooseFolder(s("prompt") ?? "Choose a folder or drive for this library") }
        case "volumes":
          mounted = await volumes()
          return { volumes: mounted }
        case "remove":
          forget(s("source")!)
          watchers.get(s("source")!)?.close()
          watchers.delete(s("source")!)
          return on(s("source")).call("DELETE", `/v1/libraries/sources/${s("source")}`)
        case "scan": {
          if (!s("source")) return { queued: await syncAll() }
          device = (await readAccount())?.device ?? null
          mounted = await volumes()
          const src = (await all()).flatMap((l) => l.sources).find((x) => x.id === s("source"))
          if (!src) throw new Error("no such source")
          return { queued: await sync(src) }
        }
        case "files": {
          const lib = s("library")!
          // asked before any listing (the Library reopens on its last page): the sources are read once, beside the files
          // (they were read after them, one after another, before the first page answered)
          // (a cloud library the plan no longer lists is still asked for its own: its files are on this computer)
          const readSources = () => on(lib).call<{ libraries: Library[] }>("GET", "/v1/libraries").then((x) => { for (const l of x.libraries) for (const y of l.sources) sources.set(y.id, y) }, () => {})
          const first = !asked.has(lib) && ![...sources.values()].some((x) => x.library_id === lib)
          if (first) asked.add(lib)
          const [r] = await Promise.all([
            on(lib).call<{ files: { source: string; path: string }[]; next: string | null }>("GET", `/v1/libraries/${lib}/files${s("after") ? `?after=${encodeURIComponent(s("after")!)}` : ""}`),
            freshPlace(),
            first ? readSources() : null,
          ])
          // a source added since the sources were last read (its files listed before the next list): read once more
          if (r.files.some((f) => !sources.has(f.source)) && !asked.has(`${lib}:again`)) {
            asked.add(`${lib}:again`)
            await readSources()
          }
          return { ...r, files: withPosters(r.files as (typeof r.files[number] & { kind: string })[], placed) }
        }
        case "tag": {
          // a file may be in both indexes: tagged in each that has it
          const p = `/v1/libraries/media/${s("sha256")}/tags`
          const done = await Promise.allSettled([local.call<{ tags: string[] }>("POST", p, { tags: b.tags }), ...((await cloudOK()) ? [cloud.call<{ tags: string[] }>("POST", p, { tags: b.tags })] : [])])
          const ok = done.find((d) => d.status === "fulfilled")
          if (!ok) throw (done[0] as PromiseRejectedResult).reason
          return (ok as PromiseFulfilledResult<{ tags: string[] }>).value
        }
        case "search": {
          const words = s("words") ?? ""
          // the words embedded here once the model is on this machine (loading it from disk is seconds); during its first
          // download the search is by words, and starts the download
          let vector: string | undefined
          if (words && (modelState().phase === "ready" || (modelState().phase !== "failed" && modelCached()))) vector = f16((await texts([asQuery(words)]))[0])
          else if (words) void texts([asQuery("warm up")]).catch(() => {})
          type Hits = { hits: { score: number; file: { locations: Parameters<typeof localOf>[0] } | null }[]; rebuilding?: boolean }
          const q = { workspace: s("workspace"), words, vector, libraries: b.libraries, kind: b.kind, tags: b.tags, path: s("path"), limit: b.limit, tune: b.tune, sound: b.sound === true }
          const asked = Array.isArray(b.libraries) ? (b.libraries as string[]) : null
          const [mine, theirs] = await Promise.all([
            !asked || asked.some(isLocal) ? local.call<Hits>("POST", "/v1/libraries/search", q) : ({ hits: [] } as Hits),
            (!asked || asked.some((l) => !isLocal(l))) && (await cloudOK()) ? cloud.call<Hits>("POST", "/v1/libraries/search", { ...q, libraries: asked?.filter((l) => !isLocal(l)) }) : ({ hits: [] } as Hits),
          ])
          device = (await readAccount())?.device ?? null
          const hits = [...mine.hits, ...theirs.hits].sort((x, y) => y.score - x.score).slice(0, Math.min(200, Number(b.limit) || 40))
          // during a model change raea-api searches its old index by words (placed.ts serving)
          const by = !vector || theirs.rebuilding ? "words" : b.sound === true ? "sound" : "meaning"
          return { by, rebuilding: !!theirs.rebuilding, hits: hits.map((h) => ({ ...h, local: h.file ? localOf(h.file.locations) : null })) }
        }
        case "drives": {
          if (!(await cloudOK())) return { connections: [] }
          const r = await cloud.call<{ connections: { id: string; provider: string; name: string; broken: unknown }[] }>("GET", "/v1/connections")
          return { connections: r.connections.filter((c) => c.provider === "drive" && !c.broken).map((c) => ({ id: c.id, name: c.name })) }
        }
        case "drive-connect":
          return cloud.call("POST", "/v1/connections/drive/start", {})
        case "drive-pick":
          return cloud.call("POST", `/v1/connections/${encodeURIComponent(s("connection") ?? "")}/pick`)
        case "drive-picked": {
          // a Drive's files are read and indexed in raea's cloud (LB6), so they go into a cloud library only
          const library = s("library") ?? "", connection = s("connection") ?? ""
          if (isLocal(library)) throw new Error("Google Drive files go in a cloud library: add them to one.")
          const r = await cloud.call<{ files: { id: string }[] | null }>("GET", `/v1/connections/${encodeURIComponent(connection)}/picks/${encodeURIComponent(s("state") ?? "")}`)
          if (!r.files) return { files: null }
          if (!r.files.length) return { files: [], queued: 0 }
          const lib = (await all()).find((l) => l.id === library)
          if (!lib) throw new Error("no such library")
          const src = (lib.sources as (Source & { connection_id?: string | null })[]).find((x) => x.kind === "drive" && x.connection_id === connection)
            ?? (await cloud.call<Source>("POST", `/v1/libraries/${library}/sources`, { kind: "drive", connection_id: connection, label: "Google Drive" }))
          return cloud.call("POST", `/v1/libraries/sources/${src.id}/drive`, { files: r.files.map((f) => f.id) })
        }
        case "claim":
          return { ran: await claimJobs() }
        case "jobs":
          return isLocal(s("library")) ? { jobs: [] } : cloud.call("GET", `/v1/libraries/jobs?library=${encodeURIComponent(s("library") ?? "")}`)
        case "status":
          return {
            cloud: await cloudOK(), model: modelState(), queue: queue.length, done, failed, errors,
            indexing: working && { file: working.job.rel, step: working.step },
            scanning,
            volumes: mounted.map((v) => v.name),
          }
        default:
          throw new Error(`no library op ${String(b.op)}`)
      }
    },
  }
}
