// Fingerprint on the feed's host (raea docs/fingerprint.feature, docs/fingerprint.md): the person's sense of good work,
// kept in ~/.raea/fingerprints/<name> by `raea fingerprint`. The page asks for one status: the fingerprint's report
// (each axis's state, held-out score and labels), what it has learned from, whether this computer can run it (the encoders
// on disk, memory, disk, a raea that has the verb), and the notes the person has already left, which teach it once
// notes are read (FP5). It can make the fingerprint and start a bootstrap from finished renders; both run raea, and a
// bootstrap's progress is the last line raea printed.
import { execFile, spawn } from "node:child_process"
import { existsSync, readdirSync, readFileSync, realpathSync, statfsSync, statSync, writeFileSync } from "node:fs"
import { arch, cpus, homedir, totalmem } from "node:os"
import path from "node:path"
import { fingerprintMap, type FingerprintMap } from "./fingerprint-map.ts"
import { renderFolders } from "./paths.ts"
import { readAccount } from "./auth.ts"
import { existingProjectDir } from "./projects.ts"
import { git } from "./repo.ts"
import { root } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const HOME = () => process.env.RAEA_FINGERPRINTS ?? path.join(homedir(), ".raea/fingerprints")
const MODELS = () => process.env.RAEA_MODELS ?? path.join(homedir(), ".local/share/raea-models")
const FETCHED = () => path.join(homedir(), ".cache/raea-feed/models")

/** what the encoders need: 8 GB of memory (the service holds about 2 GB while it works) and 2 GB of disk for them */
const NEED_MEM_GB = 8
const NEED_DISK_GB = 2

export interface Axis {
  axis: string
  group: string
  modality: string
  /** gating: it can hold a post back; advice: it says, never holds; words: only its words so far; none: a measure
   *  with no words, waiting for labels */
  state: "gating" | "advice" | "words" | "none"
  held_out: number | null
  words: number | null
  /** labels of each kind: [defect, clean] */
  labels: [number, number]
  projects: number
  why: string
  /** each disguised defect's share caught (a blur sharpened after, a freeze under a slow zoom) */
  cheats: Record<string, number>
  check?: string
}

export interface Model {
  id: string
  label: string
  bytes: number | null
}

/** the kinds of piece and project tags a fingerprint judges (FP14c) */
export interface Applies {
  kinds?: string[]
  tags?: string[]
}

/** the kinds of piece raea knows; anything else a fingerprint applies to is a project tag */
export const KINDS = ["film", "ad", "game", "playable", "still", "sound"]

/** one of the person's fingerprints, for the switcher */
export interface Listed {
  name: string
  about?: string
  extends?: string
  applies?: Applies
  axes: number
  knows: number
  default: boolean
}

export interface FingerprintStatus {
  /** the fingerprint's name, or null before one is made */
  name: string | null
  who?: string
  made?: number
  /** what it tracks and when it judges (fingerprint.ts `about`, docs/fingerprint.feature FP14a) */
  about?: string
  /** the fingerprint it builds on */
  extends?: string
  /** whether it's the one that judges when nothing nearer picks another (~/.raea/fingerprints/default) */
  isDefault: boolean
  /** every fingerprint in ~/.raea/fingerprints */
  list: Listed[]
  axes: Axis[]
  gate: { labels_each: number; projects: number; held_out_auc: number; cheat_caught: number }
  evidence: { rows: number; by_source: Record<string, number> }
  bootstrap: { sources: number; holds: number; curves: number } | null
  cannot_judge: string[]
  machine: {
    chip: string
    arch: string
    mem_gb: number
    free_gb: number | null
    need: { mem_gb: number; disk_gb: number }
    models: Model[]
    /** raea is found and has `raea fingerprint` */
    raea: "ready" | "no-verb" | "missing"
  }
  /** notes already left on posts, and the moments in them (a note's numbered lines with a time) */
  notes: { notes: number; moments: number; projects: number }
  renders: number
  job: Job | null
  /** each axis as a direction in its encoder's space, read back in words (fingerprint-map.ts) */
  map: FingerprintMap
}

interface Job {
  op: "new" | "bootstrap"
  /** the fingerprint it makes or trains */
  fp: string
  running: boolean
  line: string
  ok?: boolean
}

let job: Job | null = null
let verb: Promise<FingerprintStatus["machine"]["raea"]> | null = null

const readJson = <T>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T
  } catch {
    return null
  }
}

function defaultName(): string | null {
  try {
    const n = readFileSync(path.join(HOME(), "default"), "utf8").trim()
    return n && existsSync(path.join(HOME(), n, "fingerprint.json")) ? n : null
  } catch {
    return null
  }
}

function size(file: string): number | null {
  try {
    return statSync(file).size
  } catch {
    return null
  }
}

/** the encoders' weights, where raea keeps them (a local SigLIP copy, or what raea fetched) */
function models(): Model[] {
  const first = (...files: string[]) => files.map(size).find((n) => n !== null) ?? null
  return [
    { id: "siglip", label: "SigLIP 2, for pictures", bytes: first(path.join(MODELS(), "siglip2-base-p16-224/onnx/vision_model.onnx"), path.join(FETCHED(), "siglip2-base-p16-224/vision_model.onnx")) },
    { id: "clap", label: "CLAP, for sound", bytes: first(path.join(FETCHED(), "clap-htsat-unfused-fp32/audio.onnx"), path.join(MODELS(), "clap-htsat-unfused-fp32/audio.onnx")) },
    { id: "yamnet", label: "YAMNet, for sound events", bytes: size(path.join(MODELS(), "yamnet/yamnet.onnx")) },
  ]
}

/** whether this computer's raea has `raea fingerprint`, asked once a host run */
function raeaReady(): Promise<FingerprintStatus["machine"]["raea"]> {
  verb ??= new Promise((done) =>
    execFile(RAEA(), ["fingerprint", "--help"], { timeout: 10_000 }, (e, out) => {
      if (e && (e as NodeJS.ErrnoException).code === "ENOENT") return done("missing")
      done(String(out).includes("raea fingerprint new") ? "ready" : "no-verb")
    }),
  )
  return verb
}

function freeGb(): number | null {
  try {
    const s = statfsSync(homedir())
    return Math.round((s.bavail * s.bsize) / 1e9)
  } catch {
    return null
  }
}

/** every note left on a post in a workspace under raea.root, and its timed lines */
async function notesLeft(): Promise<FingerprintStatus["notes"]> {
  const out = { notes: 0, moments: 0, projects: 0 }
  const base = await root().catch(() => "")
  const dirs = (d: string) => {
    try {
      return readdirSync(d)
    } catch {
      return []
    }
  }
  for (const ws of dirs(base)) {
    for (const p of dirs(path.join(base, ws, "projects"))) {
      const feed = path.join(base, ws, "projects", p, ".raea/feed")
      let any = false
      for (const f of dirs(feed).filter((f) => f.endsWith(".json"))) {
        const notes = readJson<{ notes?: { text?: string }[] }>(path.join(feed, f))?.notes ?? []
        for (const n of notes) {
          out.notes++
          out.moments += (n.text?.match(/\[\d+:\d\d/g) ?? []).length
          any = true
        }
      }
      if (any) out.projects++
    }
  }
  return out
}

type Report = {
  who?: string
  made_unix?: number
  gate?: FingerprintStatus["gate"]
  evidence?: FingerprintStatus["evidence"]
  heads?: { axis: string; modality: string | null; labels: Record<string, [number, number]>; projects: number; held_out: number | null; words: number | null; state: Axis["state"]; why: string; cheats?: Record<string, number> }[]
  bootstrap?: { sources?: unknown[]; curves?: { holds?: boolean | null }[] } | null
  cannot_judge?: string[]
}

type Taxonomy = { who?: string; about?: string; extends?: string; applies?: Applies; axes?: { name: string; group?: string; modality: string; check?: string }[] }

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/

/** every fingerprint in ~/.raea/fingerprints, the default first */
function listed(): Listed[] {
  const def = defaultName()
  let dirs: string[] = []
  try {
    dirs = readdirSync(HOME())
  } catch {}
  return dirs
    .flatMap((n): Listed[] => {
      const fp = readJson<Taxonomy>(path.join(HOME(), n, "fingerprint.json"))
      if (!fp) return []
      const heads = readJson<Report>(path.join(HOME(), n, "report.json"))?.heads ?? []
      return [{ name: n, about: fp.about, extends: fp.extends, applies: fp.applies, axes: fp.axes?.length ?? 0, knows: heads.filter((h) => h.state === "gating").length, default: n === def }]
    })
    .sort((a, b) => Number(b.default) - Number(a.default) || a.name.localeCompare(b.name))
}

/** FP: the one asked for when it exists, else the default */
export async function status(want?: string): Promise<FingerprintStatus> {
  const name = want && NAME.test(want) && existsSync(path.join(HOME(), want, "fingerprint.json")) ? want : defaultName()
  const dir = name ? path.join(HOME(), name) : null
  const r = (dir && readJson<Report>(path.join(dir, "report.json"))) || {}
  const fp = (dir && readJson<Taxonomy>(path.join(dir, "fingerprint.json"))) || {}
  const axes: Axis[] = (fp.axes ?? []).map((a) => {
    const h = r.heads?.find((h) => h.axis === a.name)
    const labels = Object.values(h?.labels ?? {}).reduce<[number, number]>((s, [b, g]) => [s[0] + b, s[1] + g], [0, 0])
    return { axis: a.name, group: a.group ?? "", modality: a.modality, state: h?.state ?? "words", held_out: h?.held_out ?? null, words: h?.words ?? null, labels, projects: h?.projects ?? 0, why: h?.why ?? "", cheats: h?.cheats ?? {}, ...(a.check ? { check: a.check } : {}) }
  })
  const curves = r.bootstrap?.curves ?? []
  const renders = (() => {
    try {
      return renderFolders().flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".mp4"))).length
    } catch {
      return 0
    }
  })()
  const cpu = cpus()[0]?.model ?? ""
  return {
    name,
    who: fp.who ?? r.who,
    made: r.made_unix,
    about: fp.about,
    extends: fp.extends,
    isDefault: !!name && name === defaultName(),
    list: listed(),
    axes,
    gate: r.gate ?? { labels_each: 16, projects: 3, held_out_auc: 0.8, cheat_caught: 0.8 },
    evidence: r.evidence ?? { rows: 0, by_source: {} },
    bootstrap: r.bootstrap ? { sources: r.bootstrap.sources?.length ?? 0, holds: curves.filter((c) => c.holds === true).length, curves: curves.length } : null,
    cannot_judge: r.cannot_judge ?? [],
    machine: { chip: cpu, arch: arch(), mem_gb: Math.round(totalmem() / 2 ** 30), free_gb: freeGb(), need: { mem_gb: NEED_MEM_GB, disk_gb: NEED_DISK_GB }, models: models(), raea: await raeaReady() },
    notes: await notesLeft(),
    renders,
    job,
    map: dir ? fingerprintMap(dir, Object.fromEntries((fp.axes ?? []).map((a) => [a.name, a.modality]))) : { nodes: [], links: [] },
  }
}

/** the newest renders that are long enough to learn from, at most `n` */
function finished(n: number): string[] {
  try {
    // every project's renders, and those from before they were kept by project (paths.ts rendersOf)
    return renderFolders()
      .flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".mp4")).map((f) => path.join(d, f)))
      .map((f) => ({ f, at: statSync(f).mtimeMs, size: statSync(f).size }))
      .filter((x) => x.size > 200_000)
      .sort((a, b) => b.at - a.at)
      .slice(0, n)
      .map((x) => x.f)
  } catch {
    return []
  }
}

/** runs `raea fingerprint ARGS`; the job's line is raea's last line, until it exits */
function start(op: Job["op"], fp: string, args: string[]): Job {
  if (job?.running) return job
  const j: Job = { op, fp, running: true, line: op === "new" ? "Making the fingerprint" : "Loading the encoders" }
  job = j
  const child = spawn(RAEA(), ["fingerprint", ...args], { stdio: ["ignore", "pipe", "pipe"] })
  // raea's lines but its usage, which follows a refusal and says nothing about why
  let why = ""
  const take = (b: Buffer) => {
    const lines = String(b).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("usage:"))
    why ||= lines.find((l) => /^(REFUSED|error|raea fingerprint[\w ]*:)/.test(l)) ?? ""
    const last = lines.pop()
    if (last) j.line = last
  }
  child.stdout.on("data", take)
  child.stderr.on("data", take)
  child.on("error", (e) => Object.assign(j, { running: false, ok: false, line: e.message }))
  child.on("exit", (code) => Object.assign(j, { running: false, ok: code === 0 }, code !== 0 && why ? { line: why.replace(/^REFUSED\s+/, "") } : {}))
  return j
}

export interface Ask {
  op?: "new" | "bootstrap" | "use" | "which" | "postmortem" | "list" | "keep"
  /** keep: the project's folder or its workspace's */
  place?: "project" | "workspace"
  /** the fingerprint to show, train or make the default */
  fp?: string
  /** a new one's name, what it's for and what it builds on */
  name?: string
  about?: string
  extends?: string
  /** what a new one judges: kinds of piece and project tags, together (KINDS sorts them) */
  applies?: string[]
  count?: number
  /** which: the project whose pieces it asks about */
  workspace?: string
  project?: string
}

/** the fingerprint that judges a project's pieces, and why (`raea fingerprint which DIR --json`, FP14c) */
export interface Judge {
  name: string
  about?: string
  level: string
  why: string
  /** it's one of the person's own (~/.raea/fingerprints), which the page can show */
  mine: boolean
}

const judged = new Map<string, { at: number; judge: Promise<Judge | null> }>()

/** FP14e: who judges this project; asked again after a minute, since `use` and a new fingerprint change the answer */
async function which(workspace: string | undefined, project: string | undefined): Promise<Judge | null> {
  const dir = project ? await existingProjectDir(workspace, project) : null
  if (!dir) return null
  const seen = judged.get(dir)
  if (seen && Date.now() - seen.at < 60_000) return seen.judge
  const judge = new Promise<Judge | null>((done) =>
    execFile(RAEA(), ["fingerprint", "which", dir, "--json"], { timeout: 10_000 }, (e, out) => {
      if (e) return done(null)
      try {
        const c = (JSON.parse(String(out)) as { chosen?: Judge & { dir: string } }).chosen
        done(c ? { name: c.name, about: c.about, level: c.level, why: c.why, mine: path.resolve(path.dirname(c.dir)) === path.resolve(HOME()) } : null)
      } catch {
        done(null)
      }
    }),
  )
  judged.set(dir, { at: Date.now(), judge })
  return judge
}

/** FP7a: a project closed (archived) is looked back on: `raea fingerprint postmortem DIR` scores its versions and asks
 *  the person at most ten questions in the app. It runs on its own, apart from the page's one job, and says nothing when
 *  the fingerprint that judges the project has no trained heads yet. Tests never run it (RAEA_NO_POSTMORTEM). */
async function postmortem(workspace: string | undefined, project: string | undefined): Promise<{ started: boolean }> {
  const dir = project && !process.env.RAEA_NO_POSTMORTEM ? await existingProjectDir(workspace, project) : null
  if (!dir) return { started: false }
  const child = spawn(RAEA(), ["fingerprint", "postmortem", dir], { stdio: "ignore", detached: true })
  child.on("error", () => {})
  child.unref()
  return { started: true }
}

/** raea fingerprint ARGS, its output or its refusal in its own words */
function raeaFp(args: string[]): Promise<string> {
  return new Promise((ok, fail) =>
    execFile(RAEA(), ["fingerprint", ...args], { timeout: 60_000 }, (e, out, err) => {
      if (!e) return ok(String(out))
      const said = `${out}\n${err}`.split("\n").map((l) => l.trim()).find((l) => /^(REFUSED|error|raea fingerprint[\w ]*:)/.test(l))
      fail(new Error((said ?? e.message).replace(/^(REFUSED\s+|raea fingerprint[\w ]*:\s*)/, "")))
    }),
  )
}

/** FP14e: one of the person's fingerprints kept in a project's or its workspace's folder, so it travels with that repo
 *  and judges the pieces there (FP8a, FP14c): `share` copies its taxonomy and evidence (no heads, no media) into
 *  PLACE/.raea/fingerprints/NAME, `use` makes it that level's default, and the folder is committed as every change in a
 *  workspace is. One already kept there is used as it is. */
async function keep(b: Ask): Promise<Judge | null> {
  if (!b.fp || !listed().some((x) => x.name === b.fp)) throw new Error(`No fingerprint called ${b.fp}.`)
  if (b.place !== "project" && b.place !== "workspace") throw new Error("Keep it in the project or the workspace.")
  const dir = b.project ? await existingProjectDir(b.workspace, b.project) : null
  if (!dir) throw new Error(osWords("Which project: it isn't on this Mac."))
  await raeaFp(["share", b.fp, "--in", b.place, dir]).catch((e: Error) => {
    if (!/already/.test(e.message)) throw e
  })
  await raeaFp(["use", b.fp, "--in", b.place, dir])
  judged.clear()
  const chosen = (JSON.parse(await raeaFp(["which", dir, "--json"])) as { chosen?: { dir: string } }).chosen
  if (chosen && path.resolve(path.dirname(chosen.dir)) !== path.resolve(HOME())) await commitKept(path.dirname(chosen.dir), `fingerprint ${b.fp} judges this ${b.place}'s pieces`)
  return which(b.workspace, b.project)
}

/** the .raea/fingerprints folder committed in the repo that holds it, and nothing else of that repo's */
async function commitKept(folder: string, message: string) {
  const top = (await git(folder, ["rev-parse", "--show-toplevel"]).catch(() => "")).trim()
  if (!top) return
  // git answers with real paths (/private/var for /var on a Mac)
  const rel = path.relative(top, realpathSync(folder))
  const account = await readAccount().catch(() => null)
  const who = account ? ["-c", `user.name=${account.user.login}`, "-c", `user.email=${account.user.email}`] : []
  await git(top, ["add", "-A", "--", rel])
  if ((await git(top, ["diff", "--cached", "--name-only", "--", rel])).trim()) await git(top, [...who, "commit", "-q", "-m", message, "--", rel])
}

export async function fingerprint(b: Ask): Promise<unknown> {
  if (b.op === "list") return listed()
  if (b.op === "keep") return keep(b)
  if (b.op === "new") {
    const name = (b.name ?? "me").trim()
    if (!NAME.test(name)) throw new Error("A name is lowercase letters, digits and dashes, like client-ads.")
    if (existsSync(path.join(HOME(), name))) throw new Error(`There's already a fingerprint called ${name}.`)
    const about = b.about?.trim()
    const parent = b.extends && listed().some((x) => x.name === b.extends) ? b.extends : null
    const words = (b.applies ?? []).map((w) => w.trim().toLowerCase()).filter((w) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(w))
    const kinds = words.filter((w) => KINDS.includes(w))
    const tags = words.filter((w) => !KINDS.includes(w))
    judged.clear()
    return start("new", name, [
      "new",
      name,
      "--who",
      process.env.USER ?? "me",
      ...(about ? ["--about", about] : []),
      ...(parent ? ["--extends", parent] : []),
      ...(kinds.length ? ["--kinds", kinds.join(",")] : []),
      ...(tags.length ? ["--tags", tags.join(",")] : []),
    ])
  }
  if (b.op === "use") {
    if (!b.fp || !listed().some((x) => x.name === b.fp)) throw new Error(`No fingerprint called ${b.fp}.`)
    writeFileSync(path.join(HOME(), "default"), b.fp)
    judged.clear()
    return status(b.fp)
  }
  if (b.op === "which") return which(b.workspace, b.project)
  if (b.op === "postmortem") return postmortem(b.workspace, b.project)
  if (b.op === "bootstrap") {
    const fp = b.fp && NAME.test(b.fp) ? b.fp : defaultName()
    if (!fp) throw new Error("Make a fingerprint first.")
    const files = finished(Math.min(Math.max(b.count ?? 12, 4), 40))
    if (files.length < 4) throw new Error("A bootstrap needs at least 4 finished renders over 6 seconds; render a few pieces first.")
    return start("bootstrap", fp, ["bootstrap", "--fp", fp, ...files])
  }
  return status(b.fp)
}
