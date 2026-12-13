// The preview's host calls (raea docs/preview.feature):
//   POST /host/describe {workspace, project, path, as?}       what the file is (describe.ts) and its file on this
//                                                              computer; with `as`, that light copy's file too
//   POST /host/view {workspace, project, path, export?, props?, width?, height?}
//                                                              the composition the stage plays for it: the file itself
//                                                              for a composition, a wrapper for a component or a model
//                                                              (views.ts), with its description; {done: FILE}
//                                                              removes a wrapper the stage has opened
//   GET  /host/proxy?workspace&project&path&as=thumb|light|peaks[&frame=N][&have=1]
//                                                              the file's light copy, made if the store hasn't it
//                                                              (have=1: only if it has it, else 404)
//   POST /host/proxies {op: list|clear|sweep|limit|hold, ...}  the store (proxies.ts); hold {ms}: no new still is
//                                                              drawn for that long (a stage is opening), 0 lets go
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import { existingProjectDir } from "../projects.ts"
import { componentProps, type Literal } from "../props.ts"
import { sendFile } from "../send-file.ts"
import { describe, type Description, lodLevel, type Variant } from "./describe.ts"
import { copyFileSync, existsSync, realpathSync, statSync } from "node:fs"
import os from "node:os"
import { compositionsIn, projectRoot } from "../compositions.ts"
import { nextName } from "../make.ts"
import { type Element, elementAt, setAt, undo, undoable, type Value } from "./jsx.ts"
import { ensure, newest, optsOf, peek } from "./proxies.ts"
import { execFile } from "node:child_process"
import { openCmd, revealCmd } from "../os-open.ts"
import { componentView, dropView, modelView, splatView, type View } from "./views.ts"
import { osWords } from "../../src/lib/machine.ts"

type DirOf = (workspace: string | undefined, project: string) => Promise<string | null>

/** The file a relative path names inside the project's folder; never outside it, never a dot file. */
export function within(dir: string, rel: string): string {
  if (!rel || rel.split(/[\\/]/).some((p) => p === ".." || p.startsWith("."))) throw new Error("no such file in this project")
  const file = path.resolve(dir, rel)
  if (!file.startsWith(path.resolve(dir) + path.sep)) throw new Error("no such file in this project")
  return file
}

async function dirFor(b: { workspace?: string; project?: string }, dirOf: DirOf): Promise<string> {
  const dir = b.project ? await dirOf(b.workspace, b.project).catch(() => null) : null
  if (!dir) throw new Error(osWords("this project has no folder on this Mac"))
  return dir
}

/** What the file is, and where it is on this computer: raea's window plays a video or a sound from its file, not over
 *  HTTP from this host. With `as`, that light copy's file too (made if the store hasn't it). */
export async function describeFile(b: { workspace?: string; project?: string; path?: string; as?: Variant }, dirOf: DirOf = existingProjectDir): Promise<Description & { file: string; copy?: string }> {
  const dir = await dirFor(b, dirOf)
  const file = within(dir, b.path ?? "")
  const d = await describe(dir, b.path!)
  const copy = b.as && d.proxies.includes(b.as) ? (await ensure(file, b.as, { project: dir })).path : undefined
  return { ...d, file, ...(copy ? { copy } : {}) }
}

export interface Viewed {
  description: Description
  /** what the stage plays */
  view: View & { target?: [number, number, number]; radius?: number; /** it opens on this lower level of detail */ light?: { level: number }; /** a splat opened turned over */ flip?: boolean }
}

export async function viewFile(b: { workspace?: string; project?: string; path?: string; export?: string; props?: Record<string, Literal>; width?: number; height?: number; done?: string }, dirOf: DirOf = existingProjectDir): Promise<Viewed | { dropped: boolean }> {
  const dir = await dirFor(b, dirOf)
  // the stage has opened a wrapper: it goes from the project's folder
  if (typeof b.done === "string") return { dropped: path.resolve(b.done).startsWith(path.resolve(dir) + path.sep) && dropView(b.done) }
  const abs = within(dir, b.path ?? "")
  const d = await describe(dir, b.path!)
  const fps = d.fps ?? 30
  if (d.kind === "component") {
    const exp = b.export ?? d.export ?? "default"
    // the props of the export shown, for stand-ins: describe's are its first export's
    const defs = exp === d.export ? d.props : componentProps(dir, b.path!, [], exp).props
    const view = componentView(dir, b.path!, exp, b.props ?? {}, { width: b.width, height: b.height, defs })
    // a part the preview plays through its moments (timeProp) is timed, whatever its file says
    return { description: view.timed ? { ...d, timed: true } : d, view }
  }
  if (d.kind === "model") {
    if (d.splat) return { description: d, view: splatView(dir, b.path!, { width: b.width, height: b.height }) }
    // a model raea can't load is drawn from its converted .glb (the store's, made once by Blender)
    const from = d.convert ? (await ensure(abs, "glb", { project: dir })).path : undefined
    // a heavy model opens on its lower level of detail (the store's, made once), and the page asks for the full one
    // when the view is still or it is big on screen
    const level = d.proxies.includes("lod") && d.weight.triangles ? lodLevel(d.weight.triangles) : 0
    const light = level ? await ensure(abs, "lod", { project: dir, level }).then((e) => e.path, () => undefined) : undefined
    return { description: d, view: { ...modelView(dir, b.path!, { width: b.width, height: b.height, light, from }), ...(light ? { light: { level } } : {}) } }
  }
  if (d.kind === "composition") return { description: d, view: { file: abs, size: d.size ?? [1920, 1080], fps, frames: Math.max(1, Math.round((d.seconds ?? 0) * fps)) } }
  throw new Error(`a ${d.kind} isn't played on the stage`)
}

const VARIANTS: Variant[] = ["thumb", "light", "peaks", "lod", "still", "glb"]

export async function proxyFile(req: IncomingMessage, res: ServerResponse, dirOf: DirOf = existingProjectDir): Promise<void> {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  try {
    const dir = await dirFor({ workspace: q.get("workspace") ?? undefined, project: q.get("project") ?? undefined }, dirOf)
    const abs = within(dir, q.get("path") ?? "")
    const as = (q.get("as") ?? "thumb") as Variant
    if (!VARIANTS.includes(as)) throw new Error(`no such copy: ${as}`)
    const frame = q.get("frame")
    // a .tsx's still: a composition at a third of its length (its first frame is often empty), a component alone in
    // its view with its defaults and what its first use passes
    let view: string | undefined
    // have=1&stale=1, a poster: the newest still of the file the store holds, as it is now or as it was (said in
    // x-raea-stale), found without reading the file or writing a wrapper; none is a 404, and nothing is made
    if (q.get("have") && q.get("stale") && frame === null) {
      const n = newest(abs, as)
      if (!n) throw new Error("not made yet")
      const s = statSync(abs)
      // not kept by the page: whether it is of the file as it is now changes with an edit
      res.setHeader("cache-control", "no-store")
      if (n.size !== s.size || Math.round(n.time) !== Math.round(s.mtimeMs)) res.setHeader("x-raea-stale", "1")
      return sendFile(req, res, n.path)
    }
    let at = frame !== null ? Number(frame) || 0 : undefined
    if (abs.endsWith(".tsx") && (as === "thumb" || as === "still")) {
      const d = await describe(dir, q.get("path")!)
      if (d.kind === "component") {
        const read = componentProps(dir, q.get("path")!, compositionsIn(dir).compositions.flatMap((c) => c.versions.map((v) => v.path)))
        const props: Record<string, Literal> = {}
        for (const p of read.props) {
          const v = p.default ?? read.uses[0]?.props[p.name]
          if (v !== undefined) props[p.name] = v
        }
        view = componentView(dir, q.get("path")!, read.export, props, { width: 1280, height: 720, tag: "still", defs: read.props }).file
        at ??= d.timed ? 30 : 0
      } else at ??= Math.round((d.seconds ?? 0) * (d.fps ?? 30) * 0.33)
    }
    const opts = { ...(at !== undefined ? { frame: at } : {}), ...(view ? { view } : {}) }
    // have=1: only a copy the store already holds (a poster under a stage that is opening must not start a render of
    // its own beside it); none is a 404, and nothing is made
    // stale=1 as well: when there is none of it as it is now, the newest of it as it was (said in x-raea-stale)
    if (q.get("have")) {
      const now = peek(abs, as, optsOf(opts))
      const held = now ?? (q.get("stale") ? newest(abs, as) : null)
      if (view) dropView(view)
      if (!held) throw new Error("not made yet")
      res.setHeader("cache-control", "private, max-age=30")
      if (!now) res.setHeader("x-raea-stale", "1")
      return sendFile(req, res, held.path)
    }
    const e = await ensure(abs, as, { project: dir, ...opts }).finally(() => view && dropView(view))
    // the URL names the source, not its copy: a changed source is a new copy at the same URL
    res.setHeader("cache-control", "private, max-age=30")
    sendFile(req, res, e.path)
  } catch (err) {
    res.statusCode = 404
    res.end((err as Error).message)
  }
}

export interface JsxAsk {
  op?: "read" | "set" | "undo"
  /** the file the stage shows, an absolute path: a key's file is beside it */
  shown?: string
  /** a pick's key: file:line:col, then its list index and uses */
  key?: string
  name?: string
  value?: Value
  /** the first change to a composition starts its next version (NAME-vN.tsx), as the editor's changes do */
  fork?: boolean
}

/** A composition's file -> the version its first change from a card started here. The card's key goes on naming the
 *  file it was picked in, so later changes, reads and Undo for that file go to this version: without it the second
 *  change started yet another version and Undo found nothing to put back. */
const forks = new Map<string, string>()

/** POST /host/jsx: a picked element's own attributes (jsx.ts), read, set or put back. Only inside a raea project. */
export function askJsx(b: JsxAsk): { element: Element | null; file: string; undoable: boolean; forked?: string } {
  const m = /^(.*?):(\d+):(\d+)/.exec(b.key ?? "")
  if (!m || !b.shown || !path.isAbsolute(b.shown)) throw new Error("which element, in which file?")
  let file = path.resolve(path.dirname(b.shown), m[1])
  if (!projectRoot(path.dirname(file)) || !file.startsWith(path.resolve(projectRoot(path.dirname(file))!) + path.sep)) throw new Error("that file isn't in a raea project")
  if (path.basename(file).startsWith(".raea-view-")) throw new Error("that is the preview's own frame, not part of the piece")
  if (!existsSync(file)) throw new Error(`${m[1]} isn't in the project's folder`)
  const [line, col] = [Number(m[2]), Number(m[3])]
  // the version this file's changes already started, while the stage shows the file or that version
  const started = forks.get(file)
  const shown = path.resolve(b.shown)
  const inStarted = !!started && existsSync(started) && (shown === file || shown === started)
  if (inStarted) file = started!
  if (b.op === "undo") {
    undo(file)
    return { element: elementAt(file, line, col), file, undoable: undoable(file) }
  }
  if (b.op !== "set") return { element: elementAt(file, line, col), file, undoable: undoable(file) }
  if (b.name === undefined || b.value === undefined) throw new Error("which prop, and what value?")
  // a field clicked into reports the value it already has: that is no change, so no version and nothing to undo
  const now = elementAt(file, line, col)
  if (JSON.stringify(now?.attrs.find((a) => a.name === b.name)?.value) === JSON.stringify(b.value)) return { element: now, file, undoable: undoable(file) }
  let forked: string | undefined
  if (b.fork && !inStarted && shown === file) {
    forked = nextName(file)
    while (existsSync(forked)) forked = nextName(forked)
    copyFileSync(file, forked)
    forks.set(file, forked)
    file = forked
  }
  const element = setAt(file, line, col, b.name, b.value)
  return { element, file, undoable: true, ...(forked ? { forked } : {}) }
}

/** POST /host/open-file {workspace, project, path, how}: the file opened in the Mac's app for it, or shown in the
 *  Finder (how: "reveal"). RAEA_NO_OPEN=1 (headless runs, tests) opens nothing and says so. */
export async function openFile(b: { workspace?: string; project?: string; path?: string; how?: string }, dirOf: DirOf = existingProjectDir): Promise<{ opened: boolean; file: string }> {
  const dir = await dirFor(b, dirOf)
  const file = within(dir, b.path ?? "")
  if (!existsSync(file)) throw new Error("no such file in this project")
  if (process.env.RAEA_NO_OPEN === "1") return { opened: false, file }
  const c = b.how === "reveal" ? revealCmd(file) : openCmd(file)
  await new Promise<void>((ok, fail) => execFile(c.bin, c.args, (err) => (err && !(c.anyExit && typeof err.code === "number") ? fail(err) : ok())))
  return { opened: true, file }
}

const LOOKABLE = /\.(png|jpe?g|webp|gif|avif|heic|tiff?|bmp|mp4|mov|m4v|webm)$/i

/** The folders a chat's pictures may come from: this computer's home and its temporary folders, where agents' scratch is. */
const lookRoots = () => [os.homedir(), "/tmp", "/private/tmp", "/var/folders", "/private/var/folders"].map((r) => path.resolve(r) + path.sep)

/** GET /host/look/<name>.jpg?path=<abs>&as=thumb|still: a still (small, or as large as it is) of|still: a still of a picture or video an agent read, looked at or
 *  posted, by its absolute path, for the chat's tool runs (src/agent/media.ts; Shane 11-14: "if the agent reads an
 *  image or sheet or looks at something or posts something i want to see it in the chat ui"). Only pictures and
 *  videos, only under the home folder or the temporary ones. The small still is a preview copy; the large one is the
 *  picture itself when it's a web format of 12 MB or less, else that copy. */
export async function lookFile(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  try {
    const asked = q.get("path") ?? ""
    if (!path.isAbsolute(asked) || !LOOKABLE.test(asked)) throw new Error("a picture or video by its absolute path")
    const abs = realpathSync(asked)
    if (!lookRoots().some((r) => abs.startsWith(r)) || !LOOKABLE.test(abs)) throw new Error("not a file the chat shows")
    // large: a web picture as it is, up to 12 MB; anything else (a video, a HEIC, a huge sheet) its small copy
    if (q.get("as") === "still" && /\.(png|jpe?g|webp|gif)$/i.test(abs) && statSync(abs).size <= 12 * 1024 * 1024) return sendFile(req, res, abs)
    const e = await ensure(abs, "thumb")
    res.setHeader("cache-control", "private, max-age=30")
    sendFile(req, res, e.path)
  } catch (err) {
    res.statusCode = 404
    res.end((err as Error).message)
  }
}
