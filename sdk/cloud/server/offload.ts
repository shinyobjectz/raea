// raea on a CPU box with its renders on a GPU worker (docs/cloud.feature CL15). image/raea.sh runs this for
// `raea render ...` when RAEA_CLOUD_GPU_URL names a raea cloud server on a GPU (RAEA_CLOUD_GPU_TOKEN its token):
//
//   1. the render's project goes there as tar.zst: the folder of its composition, or the nearest one above it with
//      package.json, raea.lock or brief.ts (RAEA_CLOUD_GPU_ROOT names another), without .git or what's in out/
//      (RAEA_CLOUD_GPU_EXCLUDE: tar patterns, space-separated, to send instead);
//   2. `raea render` runs there with the same arguments, its paths made relative to that folder, and prints here as
//      it comes;
//   3. the files it made or changed land back here: an output path outside the folder (-o /tmp/x.mp4) is written
//      there as .raea-cloud-out-N-NAME at its top and moved to its place after.
// In a raea repo, with this box signed in, the project's media goes by hash instead (media.ts, CR23): the farm fetches
// it from R2, and the media the render makes goes to R2 from the farm, here only as pointer files.
//
// A render that reads a path outside its project (an input, --words, ...) can't go: it runs here, on the CPU, and
// says why. So does every render when the worker can't be reached and RAEA_CLOUD_GPU_FALLBACK=cpu; otherwise that
// fails, so a box meant to render on a GPU never quietly renders on its CPU.

import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { RaeaCloud, type JobStage } from "../src/index.ts"
import { excluded, excludes as mediaExcludes, farmBlobs, farmInputs, inputs, lfsOf, localSources, outputs, unusedMedia } from "./media.ts"
import { lightCopies, originalsRecord, recordOriginals, resolveOriginals, settle, withOriginals } from "./originals.ts"

const REAL = process.env.RAEA_REAL ?? "/opt/raea/bin/raea"
// flags whose value is a path raea writes; the rest of a render's path arguments are read
const WRITES = new Set(["-o", "--out", "--audio", "--manifest", "--review"])
const READS = new Set(["--input", "--words", "--perception", "--bundle", "--dir", "--taste"])
const COMPOSITION = /\.(tsx|ts|jsx|js|mjs|html)$/

const say = (s: string) => process.stderr.write(`raea cloud: ${s}\n`)

function local(args: string[], why?: string, root?: string): never {
  if (why) say(`${why}, so this runs here, on the CPU`)
  // here every take is its light copy: the record says so, as the farm's would (CL20)
  const lit = lightCopies(root ?? process.cwd())
  if (lit.length) say(`NO ORIGINAL: a render here reads footage's light copies, so it's a draft that's never shown or published`)
  const r = spawnSync(REAL, args, { stdio: "inherit" })
  const oi = args.indexOf("-o")
  const mi = args.indexOf("--manifest")
  const out = oi >= 0 ? path.resolve(process.cwd(), args[oi + 1] ?? "") : ""
  if (lit.length && !r.status && out && existsSync(out)) keep(out, mi >= 0 ? path.resolve(process.cwd(), args[mi + 1] ?? "") : null, { read: [], light: [...lit].sort() })
  process.exit(r.status ?? 1)
}

/** the render's record of what it read (originals.ts recordOriginals), said aloud when it couldn't be kept */
function keep(out: string, manifest: string | null, rec: { read: string[]; light: string[] }) {
  for (const f of recordOriginals(out, manifest, rec).failed) say(`WARNING: couldn't add what this render read to ${f} (not a JSON object): raea cloud can't tell whether it read a light copy`)
}

const inside = (root: string, p: string) => p === root || p.startsWith(root + path.sep)

/** The project a render's composition is in: its folder, or the nearest above it that holds a project's files. */
export function projectRoot(composition: string, cwd: string, stop = os.homedir()): string {
  const start = path.dirname(path.resolve(cwd, composition))
  for (let d = start; ; d = path.dirname(d)) {
    if (["package.json", "raea.lock", "brief.ts"].some((f) => existsSync(path.join(d, f)))) return d
    if (d === stop || d === path.dirname(d)) return start
  }
}

/** the most stills a render draws here, on the box's CPU, instead of on the farm (RAEA_CLOUD_STILLS_HERE; 0 sends all) */
const STILLS_HERE = Number(process.env.RAEA_CLOUD_STILLS_HERE ?? 12)

/** Why a render of a few stills is drawn here, or null for one that goes to the farm. 12-07, round 50: five of Dutch's
 *  stills drew in 0.6 s on the farm and came back after 104.8 s (the job sent, started and fetched back), and every run
 *  looked at stills once to three times before its first cut; drawn here they took 14.7 s. A still is a look for the
 *  agent (review/), never published, so it reads the light copies here. */
export function stillsHere(args: string[], most = STILLS_HERE): string | null {
  if (args[0] !== "render" || most <= 0) return null
  const o = args[args.indexOf("-o") + 1] ?? ""
  if (args.includes("-o") && /\.(mp4|mov|m4v|webm|gif)$/i.test(o)) return null
  const at = args.indexOf("--at")
  const n = at >= 0 ? (/^\d+(\.\d+)?(,\d+(\.\d+)?)*$/.test(args[at + 1] ?? "") ? args[at + 1].split(",").length : Infinity) : args.includes("--frame") ? 1 : Infinity
  return n <= most ? `${n} still${n === 1 ? "" : "s"} draw quicker here than the farm sends them back` : null
}

export interface Plan {
  root: string
  args: string[]
  /** outputs outside the root: where the worker writes them (relative to root), and where they go after */
  moves: { from: string; to: string }[]
}

/** The render's arguments made relative to its project, or why it can't leave this machine. */
export function plan(args: string[], cwd: string, root?: string): Plan | string {
  const comp = args.find((a, i) => i > 0 && !a.startsWith("-") && COMPOSITION.test(a) && !WRITES.has(args[i - 1]))
  const bundle = args[args.indexOf("--bundle") + 1]
  const from = comp ?? (args.includes("--bundle") ? bundle : undefined)
  if (!from) return "this render names no composition"
  const r = root ? path.resolve(cwd, root) : projectRoot(from, cwd)
  const moves: Plan["moves"] = []
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    const flag = args[i - 1]
    const isPath = i > 0 && !a.startsWith("-") && (WRITES.has(flag) || READS.has(flag) || a === from || existsSync(path.resolve(cwd, a)))
    if (!isPath) {
      out.push(a)
      continue
    }
    const abs = path.resolve(cwd, a)
    if (inside(r, abs)) out.push(path.relative(r, abs) || ".")
    else if (WRITES.has(flag)) {
      // a file at the top of the project, not in a folder: the folder isn't sent, and a still's writer (unlike a video's
      // encoder) doesn't make one, so a PNG made outside the project was never written (11-25, StreetTalk's storyboards)
      const rel = `.raea-cloud-out-${moves.length}-${path.basename(abs)}`
      moves.push({ from: rel, to: abs })
      out.push(rel)
    } else return `${a} is outside the project sent to the GPU (${r})`
  }
  return { root: r, args: out, moves }
}

/** `--at 10 40 400` read as `--at 10,40,400`: frames after --at given with spaces (or "10, 40") are one list. raea
 *  render takes one argument besides its flags and refused the rest (12-07, round 53: a Body Shop agent's stills call
 *  failed on "40"), a call any agent can make that has only one meaning */
export function joinAt(args: string[]): string[] {
  const i = args.indexOf("--at")
  if (args[0] !== "render" || i < 0) return args
  let j = i + 1
  while (j < args.length && /^[\d.,-]+$/.test(args[j]) && /\d/.test(args[j])) j++
  if (j - (i + 1) < 2) return args
  const list = args.slice(i + 1, j).join(",").replace(/,+/g, ",").replace(/^,|,$/g, "")
  return [...args.slice(0, i + 1), list, ...args.slice(j)]
}

async function main() {
  const args = joinAt(process.argv.slice(2))
  // a video's render manifest (every text's size and place, every sound clip) beside it, for raea goal check's frames,
  // place and sound packs, unless the render already asks for one
  {
    const oi = args.indexOf("-o")
    const o = oi >= 0 ? (args[oi + 1] ?? "") : ""
    if (args[0] === "render" && /\.(mp4|mov|m4v|webm)$/i.test(o) && !args.includes("--manifest"))
      args.push("--manifest", `${o.slice(0, o.length - path.extname(o).length)}.render.json`)
  }
  const url = process.env.RAEA_CLOUD_GPU_URL
  const token = process.env.RAEA_CLOUD_GPU_TOKEN ?? ""
  if (!url) local(args)
  const p = plan(args, process.cwd(), process.env.RAEA_CLOUD_GPU_ROOT)
  if (typeof p === "string") local(args, p)
  const few = stillsHere(args)
  if (few) local(args, few, p.root)

  const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-offload-"))
  try {
    // the worker first, before anything is packed or sent: one that doesn't answer, or runs another raea, stops here
    const cloud = new RaeaCloud({ url, token })
    let h
    try {
      h = await cloud.health()
    } catch (e) {
      if (process.env.RAEA_CLOUD_GPU_FALLBACK === "cpu") local(args, `the GPU worker at ${url} didn't answer (${(e as Error).message})`, p.root)
      throw new Error(`the GPU worker at ${url} didn't answer: ${(e as Error).message} (RAEA_CLOUD_GPU_FALLBACK=cpu renders here instead)`)
    }
    const other = otherRaea((spawnSync(REAL, ["--version"], { encoding: "utf8" }).stdout ?? "").trim(), h.raea)
    if (other) {
      // a farm on another raea can't read this box's bundle; with the fallback asked for, render here, as when it's down
      if (process.env.RAEA_CLOUD_GPU_FALLBACK === "cpu") local(args, `the GPU worker at ${url} ${other}`, p.root)
      throw new Error(`the GPU worker at ${url} ${other} (RAEA_CLOUD_GPU_FALLBACK=cpu renders here instead)`)
    }
    // kits/ (raea-game-kit) is a link into the box's shared cache, hundreds of MB, that the farm can't follow: a
    // composition uses copies of the kit files it needs in its own folder (11-21: the dangling link hung farm jobs)
    const excludes = (process.env.RAEA_CLOUD_GPU_EXCLUDE ?? "./.git ./out/* ./.raea-cloud-out ./.raea-cloud-out-* ./kits ./.raea-cloud/proxies").split(/\s+/).filter(Boolean)
    // zstd with GNU tar (the image's); gzip with another tar (a Mac's), whose zstd needs a program of its own
    const gnu = spawnSync("tar", ["--version"], { encoding: "utf8" }).stdout?.includes("GNU")
    const sent = path.join(tmp, "in.tar")
    // the media that goes by hash: out of the tar, named in its manifest
    const lfs = lfsOf(p.root)
    // video and audio no source file names stays here, out of the tar and the farm's cache (media.ts unusedMedia)
    const unused = new Set(unusedMedia(p.root, excluded(excludes)))
    if (unused.size) say(`${unused.size} video and audio files no source names stay here`)
    const skip = (rel: string) => excluded(excludes)(rel) || unused.has(rel)
    // each light copy the render reads goes as its full-size original (originals.ts): by its link, fetched by the farm
    // itself, else by its file here. The light copy's own bytes never go
    let orig = resolveOriginals(p.root, (rel) => !skip(rel))
    const linked = new Set(orig.byLink.map((m) => m.path))
    // what stays out of the farm's cache and LFS: what's skipped, and each light copy whose original goes by its link
    const unsent = (rel: string) => skip(rel) || linked.has(rel)
    let byHash = typeof lfs === "string" ? [] : await inputs(p.root, lfs, unsent)
    // not in raea's LFS: the media goes into the farm's own cache by hash, once, instead of in every render's tar
    // (RAEA_CLOUD_GPU_BLOBS=0 puts it back in the tar). A farm without the cache, or whose cache can't be reached,
    // leaves it in the tar
    let viaFarm: { media: typeof byHash; sent: number; links: boolean } | null = null
    if (typeof lfs === "string" && process.env.RAEA_CLOUD_GPU_BLOBS !== "0") {
      viaFarm = await farmInputs(p.root, farmBlobs(url, token), unsent, say, undefined, orig.byFile).catch((e) => (say(`the farm's media cache: ${(e as Error).message}; the media goes in the tar`), null))
      if (viaFarm) byHash = viaFarm.media
    }
    // what reaches the farm decides what the render reads, decided once for every path: each original by its link in its
    // light copy's place; what can't go is the light copy, recorded
    // (LFS: the farm fetches by size from R2, so an original of unknown size or by its file can't go)
    orig = settle(orig, viaFarm ? { links: viaFarm.links } : null)
    byHash = withOriginals(byHash, orig)
    if (orig.byLink.length || orig.byFile.size) say(`${orig.byLink.length + orig.byFile.size} takes go as their full-size originals${orig.byLink.length ? ` (${orig.byLink.length} fetched by the farm from the library)` : ""}`)
    for (const w of orig.why) say(w)
    if (orig.light.length) say(`NO ORIGINAL for ${orig.light.join(", ")}: rendered from the light copy, so this render is a draft that's never shown or published`)
    const extra: string[] = []
    if (unused.size) {
      writeFileSync(path.join(tmp, "unused-excludes"), mediaExcludes([...unused].map((f) => ({ path: f, oid: "", size: 0 }))))
      extra.push("-X", path.join(tmp, "unused-excludes"))
    }
    if (byHash.length) {
      writeFileSync(path.join(tmp, "media-excludes"), mediaExcludes(byHash))
      writeFileSync(path.join(tmp, ".raea-cloud-media.json"), JSON.stringify({ objects: byHash }))
      extra.push("-X", path.join(tmp, "media-excludes"))
    }
    const pack = spawnSync("tar", [gnu ? "--zstd" : "-z", "-cf", sent, ...excludes.map((e) => `--exclude=${e}`), ...extra, "-C", p.root, ".", ...(byHash.length ? ["-C", tmp, ".raea-cloud-media.json"] : [])], { encoding: "utf8" })
    if (pack.status !== 0) throw new Error(`the project didn't pack: ${pack.stderr.trim()}`)
    const folder = new Uint8Array(readFileSync(sent))

    const t0 = performance.now()
    say(`rendering on ${new URL(url).host}, ${h.device.renders === "gpu" ? `GPU ${h.device.name}` : `its CPU (${h.device.name})`}: ${p.root} (${(folder.length / 1e6).toFixed(1)} MB) sent`)
    // what's fetched from the library by its link is counted apart: its size may be unknown
    const cached = byHash.filter((m) => !("href" in m && orig.byLink.some((l) => l.path === m.path)))
    const mb = (ms: { size: number }[]) => (ms.reduce((n, m) => n + m.size, 0) / 1e6).toFixed(1)
    if (viaFarm && cached.length) say(`${cached.length} media files (${mb(cached)} MB) go by hash from the farm's cache${viaFarm.sent ? `, ${(viaFarm.sent / 1e6).toFixed(1)} MB of it sent now` : ""}`)
    else if (cached.length) say(`${cached.length} media files (${mb(cached)} MB) go by hash: the farm fetches them from R2`)
    else if (typeof lfs === "string" && existsSync(path.join(p.root, ".lfsconfig"))) say(`media goes in the tar: ${lfs}`)
    // a render farm's choices (deploy/modal/farm.py): RAEA_CLOUD_GPUS, RAEA_CLOUD_GPU_KIND (the card: it went as "gpu",
    // which the client never read, so a named card never reached the farm), RAEA_CLOUD_MAX_USD, RAEA_CLOUD_NV (1 or 0)
    const n = (v?: string) => (v ? Number(v) : undefined)
    const farm = { gpus: n(process.env.RAEA_CLOUD_GPUS), cpus: n(process.env.RAEA_CLOUD_CPUS), kept: process.env.RAEA_CLOUD_KEPT === "0" ? false : undefined, card: process.env.RAEA_CLOUD_GPU_KIND || undefined, maxUsd: n(process.env.RAEA_CLOUD_MAX_USD), nv: process.env.RAEA_CLOUD_NV === "1" ? true : process.env.RAEA_CLOUD_NV === "0" ? false : undefined, media: typeof lfs !== "string" }
    let finish: (() => Promise<number>) | undefined
    const media = typeof lfs === "string" ? undefined : async (made: Parameters<typeof outputs>[2]) => {
      const o = await outputs(p.root, lfs, made)
      finish = o.done
      return o.send
    }
    // what the job said, kept to spot a file it wanted that stayed here (out/ isn't sent: it's renders)
    let said = ""
    const stamps: string[] = []
    const onStage = (st: JobStage, sec: number) => stamps.push(`${st} ${sec.toFixed(1)}`)
    const { exit, files } = await cloud.job(p.args, folder, { as: gnu ? "zst" : "gz", farm, media, onStage, onOutput: (t, s) => ((said = (said + t).slice(-20000)), (s === "out" ? process.stdout : process.stderr).write(t)) })

    const back = path.join(tmp, "out.tar")
    writeFileSync(back, files)
    const unpack = spawnSync("tar", ["-xf", back, "-C", p.root], { encoding: "utf8" })
    if (unpack.status !== 0) throw new Error(`the results didn't unpack: ${unpack.stderr.trim()}`)
    for (const m of p.moves) {
      const from = path.join(p.root, m.from)
      if (!existsSync(from)) continue
      mkdirSync(path.dirname(m.to), { recursive: true })
      // a move across filesystems (into /tmp) is a copy
      try {
        renameSync(from, m.to)
      } catch {
        spawnSync("cp", ["-R", from, m.to])
      }
    }
    rmSync(path.join(p.root, ".raea-cloud-out"), { recursive: true, force: true })
    for (const m of p.moves) rmSync(path.join(p.root, m.from), { force: true })
    // what it read, kept with it whether it's checked or not, video or still (CL20)
    {
      const oi = args.indexOf("-o")
      const mi = args.indexOf("--manifest")
      const out = oi >= 0 ? path.resolve(process.cwd(), args[oi + 1] ?? "") : ""
      if (out && existsSync(out)) keep(out, mi >= 0 ? path.resolve(process.cwd(), args[mi + 1] ?? "") : null, originalsRecord(orig))
    }
    if (finish) {
      const bytes = await finish()
      say(`its media (${(bytes / 1e6).toFixed(1)} MB) went from the farm to R2; here it's pointers (git lfs pull PATH brings one here)`)
    }
    // the cut's floor, measured on the farm as its render ended (farm.py floor_here) and come back in this job's files:
    // newer than the cut here, which came after it, so the check reads it rather than measure again (goal floor.ts floorOf)
    {
      const oi = args.indexOf("-o")
      const out = oi >= 0 ? path.resolve(process.cwd(), args[oi + 1] ?? "") : ""
      const floor = out ? `${out.slice(0, out.length - path.extname(out).length)}.floor.json` : ""
      const came = floor ? spawnSync("tar", ["-tf", back], { encoding: "utf8" }).stdout.split("\n").some((l) => l && path.resolve(p.root, l) === floor) : false
      if (came && existsSync(out) && existsSync(floor)) {
        const now = new Date()
        utimesSync(floor, now, now)
      }
    }
    say(`done on the GPU worker in ${((performance.now() - t0) / 1000).toFixed(1)} s, exit ${exit}`)
    // where the time went, as this box saw it (a job's own clock starts in its coordinator): taken, its first line,
    // its end, its media, its files, each in seconds from the send
    say(`the job's moments here: ${stamps.join(", ")} s`)
    // 11-25: an agent kept its words in out/words/ and four renders failed on "No such file" with no reason given
    const missed = exit ? /(?:^|[\s/])(out\/[^\s:]+): No such file/m.exec(said) : null
    if (missed && excludes.includes("./out/*")) say(`${missed[1]} wasn't sent: out/ stays here, as it holds renders. Keep what a composition reads (words, data, stills it uses) in media/ or beside the composition`)
    process.exitCode = exit
    // the render moment of the one loop (docs/goal.feature MK34): `raea goal check OUT --at render`, every rule the
    // project holds a render to (its words heard whole, its edit points and levels, its faces and text, the floor),
    // before anyone reviews it. Its findings print here and an error fails the render
    const oi = args.indexOf("-o")
    const made = oi >= 0 ? path.resolve(process.cwd(), args[oi + 1] ?? "") : ""
    // 12-08, round 89: a delivery's renders run with RAEA_CLOUD_CHECK=0 and their check after; its manifest kept the
    // farm's paths for its takes, and that check refused every clip ("isn't on this machine") five times running
    if (!exit && /\.(mp4|mov|m4v|webm)$/i.test(made) && existsSync(made)) {
      // the manifest where the runner reads it: OUT.render.json beside the video
      const mi = args.indexOf("--manifest")
      const man = mi >= 0 ? path.resolve(process.cwd(), args[mi + 1] ?? "") : ""
      const beside = `${made.slice(0, made.length - path.extname(made).length)}.render.json`
      if (man && man !== beside && existsSync(man)) writeFileSync(beside, readFileSync(man))
      // its takes named as they are here, not as the farm's cache holds them, so every edit point is checked; and which
      // light copies it read as their originals and which as themselves (raea cloud shows none of the latter)
      if (existsSync(beside)) {
        try {
          const m = JSON.parse(readFileSync(beside, "utf8"))
          if (byHash.length && localSources(m, byHash, p.root)) writeFileSync(beside, JSON.stringify(m))
        } catch (e) {
          say(`${path.basename(beside)}: ${(e as Error).message}`)
        }
      }
      const code = process.env.RAEA_CLOUD_CHECK === "0" ? 0 : checkRender(REAL, made)
      if (code) process.exitCode = code
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Why a render can't go to a worker that runs another raea than this box (its frames drawn by one engine and its cut
 *  checked by another: a farm on a full release drew an rc box's compositions wrong), or nothing. Both are named;
 *  RAEA_CLOUD_GPU_ANY_VERSION=1 lets it go anyway. A worker still reading its own version is let through. */
export function otherRaea(box: string, worker: string, any = process.env.RAEA_CLOUD_GPU_ANY_VERSION === "1"): string | undefined {
  const version = /^\d+\.\d+\.\d+\S*$/
  if (any || box === worker || !version.test(box) || !version.test(worker)) return undefined
  return `runs raea ${worker} and this box raea ${box}: deploy the farm on ${box} (RAEA_VERSION=${box}), or put the box on ${worker} (RAEA_CLOUD_GPU_ANY_VERSION=1 sends it anyway)`
}

/** raea's one check on a finished render, as the box runs it */
export const CHECK_ARGS = (made: string) => ["goal", "check", made, "--at", "render"]

/** The render's check run by `raea` at `real`: 0 when it passes, 1 when it found an ERROR, and the check's own exit
 *  (never 0) when it couldn't run, so a refused or crashed check fails the render instead of passing it unchecked */
export function checkRender(real: string, made: string, stdio: "inherit" | "pipe" = "inherit"): number {
  say(`raea goal check ${path.basename(made)} --at render`)
  const r = spawnSync(real, CHECK_ARGS(made), { stdio, env: { ...process.env, RAEA_REAL: real } })
  if (r.status === 0) return 0
  if (r.status === 1) {
    say(`${path.basename(made)} fails its checks: fix every ERROR above (each says what to change), then render again before any review`)
    return 1
  }
  say(`raea goal check couldn't check ${path.basename(made)} (exit ${r.status ?? r.signal}): the render isn't done until it can`)
  return r.status || 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    say((e as Error).message)
    process.exit(1)
  })
