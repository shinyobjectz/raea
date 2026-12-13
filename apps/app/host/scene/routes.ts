// The scene inspector's host calls (raea docs/scene-feed.feature):
//   POST /host/scene {op: "open", file, export?}         what the stage plays for a scene item's entry (an absolute
//                                                         path: a composition's .tsx, a component's, a model), with
//                                                         its description; {op: "done", file} removes a wrapper
//   POST /host/scene {op: "read", shown, key}            a picked part's code: its element's attributes, where it
//                                                         stands (place.ts), its declared motion (motion.ts), and the
//                                                         components it was drawn in with the props each was given
//   POST /host/scene {op: "place", shown, key, to}       its position, rotation or scale written where it stands
//   POST /host/scene {op: "prop", shown, key, name, value}   a prop set on the part's own element, or on a component
//                                                         where it is used (a procedural part's count, gap, seed)
//   POST /host/scene {op: "default", file, export, name, value}   a prop entry's own prop: its default in its file
//   POST /host/scene {op: "key", shown, key, frame, to, remove?}   a motion key moved, added or removed
//   POST /host/scene {op: "draw", shown, key?, drawn}    a primitive written into the scene beside that part
//   POST /host/scene {op: "remove", shown, key}          a part taken out
//   POST /host/scene {op: "undo", shown, key}            the file as it was before the last write
//   POST /host/scene {op: "check", file, frame?}         raea check's scene rules from that frame: what floats, sinks or clips
//   POST /host/scene {op: "film", file}                  a timed scene rendered as it is now, for its timeline: {media}
//   POST /host/scene {op: "frames", file, window: [a, b]}   that range of a timed scene's frames, drawn unless kept: {media, cached, window}
//   POST /host/scene {op: "held", file, windows}         which of those ranges are kept already: {held: [{window, media}], bytes}
//   POST /host/scene {op: "forget", file}                every range kept for the scene, cleared: {forgot}
//   POST /host/scene {op: "pressure"}                    how short of memory this machine is: ok, warn or critical
//   GET  /host/scene-poster?file=ABS[&frame=N]           the entry's small still, from the proxy store
import { execFile, execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import os from "node:os"
import path from "node:path"
import { compositionsIn, projectRoot } from "../compositions.ts"
import { type Finding, reportFindings } from "../finding.ts"
import { type Element, elementAt, remember, setAt, undo, undoable, type Value } from "../preview/jsx.ts"
import { sequencesOf, type SeqOp, withSequences } from "../sequences.ts"
import { describe } from "../preview/describe.ts"
import { MEDIA } from "../paths.ts"
import { dropEarlier, ensure, STORE } from "../preview/proxies.ts"
import { describeFile, viewFile, type Viewed } from "../preview/routes.ts"
import { componentView, dropView } from "../preview/views.ts"
import { componentProps, type Literal, type PropDef, setDefault } from "../props.ts"
import { sendFile } from "../send-file.ts"
import { type Drawn, drawAt, removeAt, SHAPES } from "./draw.ts"
import { frames, framesBytes, framesForget, framesHeld } from "./frames.ts"
import { type Axis, type Motion, motionAt, setKey } from "./motion.ts"
import { type Move, placeAt, type Placement, placementAt, type Vec3 } from "./place.ts"
import { osWords } from "../../src/lib/machine.ts"

/** The folder a scene's file is read in: its raea project's, else its own. */
const rootOf = (file: string) => projectRoot(path.dirname(file)) ?? path.dirname(file)

/** The feed's own sample scenes (samples/scene, the built-in world's scene item): `sample:scene/room.tsx`. */
const SAMPLES = () => process.env.RAEA_FEED_SAMPLES ?? path.resolve(import.meta.dirname, "../../samples")

function entryFile(given: unknown): { root: string; rel: string; abs: string } {
  const sample = typeof given === "string" && /^sample:[\w./-]+$/.test(given) && !given.includes("..") ? path.join(SAMPLES(), given.slice(7)) : undefined
  const file = sample ?? (typeof given === "string" ? given.replace(/^~(?=\/)/, process.env.HOME ?? "~") : given)
  if (typeof file !== "string" || !path.isAbsolute(file)) throw new Error(osWords("a scene's entry is an absolute path to a file on this Mac"))
  const abs = path.resolve(file)
  if (!existsSync(abs)) throw new Error(`${path.basename(abs)} isn't there any more`)
  const root = rootOf(abs)
  return { root, rel: path.relative(root, abs), abs }
}

/** Where a pick's key says its element is written: the file (beside what the stage shows), line and column. */
export function placeOfKey(shown: string | undefined, key: string | undefined): { file: string; line: number; col: number } {
  const m = /^(.*?):(\d+):(\d+)/.exec(key ?? "")
  if (!m || !shown || !path.isAbsolute(shown)) throw new Error("which part, in which file?")
  const file = path.resolve(path.dirname(shown), m[1])
  if (path.basename(file).startsWith(".raea-view-")) throw new Error("that is the preview's own frame, not part of the scene")
  if (!/\.[jt]sx?$/.test(file) || !existsSync(file)) throw new Error(`${m[1]} isn't beside the scene`)
  return { file, line: Number(m[2]), col: Number(m[3]) }
}

export interface Use {
  /** where the component is used: file:line:col, as a key */
  key: string
  file: string
  element: Element | null
}

/** The components a part was drawn in, nearest first: each use's own element, from the key's `|file:line:col` tail. */
function usesOf(shown: string, key: string): Use[] {
  return key
    .split("|")
    .slice(1)
    .flatMap((k) => {
      try {
        const at = placeOfKey(shown, k)
        return [{ key: k, file: at.file, element: elementAt(at.file, at.line, at.col) }]
      } catch {
        return []
      }
    })
}

export interface Read {
  file: string
  element: Element | null
  place: Placement | null
  motion: Motion | null
  uses: Use[]
  undoable: boolean
}

function read(shown: string, key: string): Read {
  const at = placeOfKey(shown, key)
  return { file: at.file, element: elementAt(at.file, at.line, at.col), place: placementAt(at.file, at.line, at.col), motion: motionAt(at.file, at.line, at.col), uses: usesOf(shown, key), undoable: undoable(at.file) }
}

/** A prop alone, lit to be looked at: the preview's view of a component (views.ts componentView: its stand-ins, its
 *  moment) with a three-quarter camera and plain light added where the component brings none of its own. The page
 *  moves the camera out to what is really drawn. */
function propView(root: string, rel: string, exp: string, defs: PropDef[], size: { width?: number; height?: number }) {
  const view = componentView(root, rel, exp, {}, { ...size, defs, tag: "scene" })
  const own = readFileSync(path.join(root, rel), "utf8")
  const rig = [
    ...(/<Camera3d\b|<PerspectiveCamera\b/.test(own) ? [] : [`<Camera3d transform={Transform.fromXyz(2.4, 1.7, 3.2).lookingAt([0, 0.4, 0])} />`]),
    ...(/Light\b/.test(own) ? [] : [`<AmbientLight brightness={220} />`, `<DirectionalLight transform={Transform.fromXyz(3, 6, 4).lookingAt([0, 0, 0])} illuminance={9000} shadow_maps_enabled />`]),
  ]
  if (!rig.length) return view
  const text = readFileSync(view.file, "utf8")
  const lit = text
    .replace(/(import \{ AbsoluteFill)/, `import { Camera3d } from "raea/camera"\nimport { AmbientLight, DirectionalLight } from "raea/light"\nimport { Transform } from "raea/transform"\n$1`)
    .replace(/<AbsoluteFill>\n/g, `<AbsoluteFill style={{ background: "#15171c" }}>\n    ${rig.join("\n    ")}\n`)
  if (lit !== text) writeFileSync(view.file, lit)
  return view
}

const vec = (v: unknown): Vec3 | undefined => (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n)) ? (v as Vec3) : undefined)

/** The rules the 3D view's check asks of raea check's scene source: contact (what floats, sinks or clips at the
 *  frame) and stage (3D type that can't be read, parts that snap, a camera that lurches, empty frames from it on). */
const SCENE_RULES = "scene.contact,scene.stage"

/** raea's check of a scene from one frame (raea docs/check.feature: `raea check EDIT.tsx`, its scene source), as it
 *  says it. Its --json is the check's report, whose findings are read in either shape (finding.ts). */
function check(file: string, frame: number): Promise<{ frame: number; findings: Finding[] }> {
  const at = Math.max(0, Math.round(frame))
  return new Promise((ok, fail) => {
    execFile(process.env.RAEA_BIN ?? "raea", ["check", file, "--frames", String(at), "--only", SCENE_RULES, "--json"], { cwd: path.dirname(file), maxBuffer: 16 << 20, timeout: 120_000 }, (err, out, errOut) => {
      // it exits 1 when it finds an error: its report is still its answer. With no report (exit 2: a file with no 3D,
      // a scene that doesn't load) what it said is the error
      let r: unknown
      try {
        r = JSON.parse(out)
      } catch {
        return fail(new Error((errOut || err?.message || "the scene's check didn't run").trim().split("\n").slice(-3).join("\n")))
      }
      try {
        ok({ frame: at, findings: reportFindings(r).filter((f) => f.severity !== "note") })
      } catch (e) {
        fail(e as Error)
      }
    })
  })
}

/** A timed scene as a film for its timeline (docs/scene-feed.feature SF2b): a render of it as it is now, at a light
 *  copy's rate (proxies.ts filmKbps), one of the proxy store's copies (variant film, keyed by the file's state), so the feed's one strip shows its frames, its
 *  cuts and its sound as it does a render's, and the store's limit, sweep, list and Clear all cover it. Made in the
 *  background at low priority (and not while a stage is opening); a film of an earlier state of the file goes when
 *  the new one is in. Null where the store isn't under the feed's media (nothing serves it). */
export async function film(abs: string): Promise<{ media: string } | null> {
  const rel = path.relative(MEDIA, STORE())
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null
  // films from before they were the store's own (a full render each, in scene/, never counted): this scene's go
  const old = path.join(STORE(), "scene")
  const of = createHash("sha1").update(abs).digest("hex").slice(0, 12)
  if (existsSync(old)) for (const f of readdirSync(old)) if (f.startsWith(`${of}-`) || f.startsWith(`.${of}-`)) rmSync(path.join(old, f), { force: true })
  const e = await ensure(abs, "film", { project: rootOf(abs) })
  dropEarlier(abs, "film", e.key)
  return { media: `${rel.split(path.sep).join("/")}/${e.file}` }
}

let pressureAt = 0
let pressureWas: { level: "ok" | "warn" | "critical"; free: number } = { level: "ok", free: 1 }

/** How short of memory this machine is, as the system says it (macOS: the kernel's memory pressure level, which is
 *  what rises when it starts to compress and swap), else by how little is free. Read at most every three seconds. */
export function pressure(now = Date.now()): { level: "ok" | "warn" | "critical"; free: number } {
  // RAEA_SCENE_PRESSURE=warn|critical: said to be so, for trying what the page does about it
  const said = process.env.RAEA_SCENE_PRESSURE
  if (said === "warn" || said === "critical" || said === "ok") return { level: said, free: os.freemem() / os.totalmem() }
  if (now - pressureAt < 3000) return pressureWas
  pressureAt = now
  const free = os.freemem() / os.totalmem()
  let level: "ok" | "warn" | "critical" = free < 0.04 ? "critical" : free < 0.08 ? "warn" : "ok"
  if (process.platform === "darwin") {
    try {
      const n = Number(execFileSync("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"], { encoding: "utf8", timeout: 1000 }).trim())
      level = n >= 4 ? "critical" : n >= 2 ? "warn" : "ok"
    } catch {
      // the free share stands in
    }
  }
  return (pressureWas = { level, free: Math.round(free * 1000) / 1000 })
}

export interface SceneAsk {
  /** tracks, sequences: the timeline's edits to a scene's sequences, in order (raea docs/timeline.feature TL14c) */
  ops?: SeqOp[]
  /** frames: the range to draw; held: the ranges asked about (TL10f) */
  window?: number[]
  windows?: number[][]
  op?: string
  file?: string
  export?: string
  shown?: string
  key?: string
  to?: Move | Partial<Record<Axis, number>>
  frame?: number
  remove?: boolean
  drawn?: Drawn
  name?: string
  value?: Value
  width?: number
  height?: number
}

export async function askScene(b: SceneAsk): Promise<unknown> {
  switch (b.op) {
    case "pressure":
      return pressure()
    case "film":
      return film(entryFile(b.file).abs)
    case "frames": {
      const w = b.window
      if (!Array.isArray(w) || w.length !== 2 || !w.every((n) => Number.isFinite(n))) throw new Error("which frames? a window of two frame numbers")
      return frames(entryFile(b.file).abs, [w[0], w[1]])
    }
    case "forget":
      return framesForget(entryFile(b.file).abs)
    case "held":
      return { bytes: framesBytes(entryFile(b.file).abs), held: framesHeld(entryFile(b.file).abs, (b.windows ?? []).filter((w) => Array.isArray(w) && w.length === 2 && w.every((n) => Number.isFinite(n))) as [number, number][]) }
    case "open": {
      const e = entryFile(b.file)
      const d = e.abs.endsWith(".tsx") ? await describe(e.root, e.rel) : null
      if (d?.kind === "component") {
        const exp = b.export ?? d.export ?? "default"
        const defs = (exp === d.export ? d.props : componentProps(e.root, e.rel, [], exp).props) ?? []
        const view = propView(e.root, e.rel, exp, defs, { width: b.width, height: b.height })
        return { description: view.timed ? { ...d, timed: true } : d, view, root: e.root, path: e.rel, component: { export: exp, props: defs } }
      }
      const dirOf = async () => e.root
      const v = (await viewFile({ project: "scene", path: e.rel, export: b.export, width: b.width, height: b.height }, dirOf)) as Viewed
      return { ...v, root: e.root, path: e.rel }
    }
    case "describe": {
      const e = entryFile(b.file)
      return describeFile({ project: "scene", path: e.rel }, async () => e.root)
    }
    case "done": {
      const e = typeof b.file === "string" ? path.resolve(b.file) : ""
      return { dropped: !!e && dropView(e) }
    }
    case "read":
      return read(b.shown ?? "", b.key ?? "")
    case "place": {
      const at = placeOfKey(b.shown, b.key)
      const to = (b.to ?? {}) as Move
      const move: Move = { ...(vec(to.position) && { position: vec(to.position) }), ...(vec(to.rotation) && { rotation: vec(to.rotation) }), ...(vec(to.scale) && { scale: vec(to.scale) }) }
      if (!Object.keys(move).length) throw new Error("where to? a position, a rotation or a scale, three numbers each")
      const place = placeAt(at.file, at.line, at.col, move)
      return { file: at.file, place, shift: place.shift, undoable: true }
    }
    case "prop": {
      // a prop of the part's own element, or of a component where it is used (a key's `|file:line:col`)
      const at = placeOfKey(b.shown, b.key)
      if (typeof b.name !== "string" || b.value === undefined) throw new Error("which prop, and what value?")
      const now = elementAt(at.file, at.line, at.col)
      if (JSON.stringify(now?.attrs.find((a) => a.name === b.name)?.value) === JSON.stringify(b.value)) return { file: at.file, element: now, undoable: undoable(at.file) }
      return { file: at.file, element: setAt(at.file, at.line, at.col, b.name, b.value), undoable: true }
    }
    case "default": {
      // a prop entry's own prop: its default, written in the component's file
      const e = entryFile(b.file)
      if (typeof b.name !== "string" || b.value === undefined || Array.isArray(b.value)) throw new Error("which prop, and what value?")
      return setDefault(e.root, e.rel, b.export ?? "default", b.name, b.value as Literal)
    }
    case "key": {
      const at = placeOfKey(b.shown, b.key)
      if (typeof b.frame !== "number" || !Number.isFinite(b.frame)) throw new Error("which frame's key?")
      const to = Object.fromEntries(Object.entries((b.to ?? {}) as Record<string, unknown>).filter(([k, v]) => ["x", "y", "z"].includes(k) && typeof v === "number" && Number.isFinite(v))) as Partial<Record<Axis, number>>
      return { file: at.file, motion: setKey(at.file, at.line, at.col, Math.round(b.frame), to, !!b.remove), undoable: true }
    }
    case "draw": {
      const d = b.drawn
      if (!d || !SHAPES.includes(d.shape) || !vec(d.base) || !vec(d.size)) throw new Error("what to draw? a shape, where its base is and its size")
      // beside the part pointed at, in that part's file; with none, in the file the stage shows
      const at = b.key ? placeOfKey(b.shown, b.key) : { file: path.resolve(b.shown ?? ""), line: 0, col: 0 }
      if (!existsSync(at.file) || path.basename(at.file).startsWith(".raea-view-")) throw new Error("there is no scene file here to draw into")
      const made = drawAt(at.file, at.line, at.col, { shape: d.shape, base: d.base, size: d.size, ...(typeof d.turn === "number" && { turn: d.turn }), ...(typeof d.name === "string" && { name: d.name }), ...(typeof d.color === "string" && { color: d.color }) })
      return { file: at.file, key: `${path.relative(path.dirname(path.resolve(b.shown ?? at.file)), at.file) || path.basename(at.file)}:${made.line}:${made.col}`, name: made.name, shift: made.shift, undoable: true }
    }
    case "remove": {
      const at = placeOfKey(b.shown, b.key)
      return { file: at.file, ...removeAt(at.file, at.line, at.col), undoable: true }
    }
    case "undo": {
      const at = placeOfKey(b.shown, b.key)
      return { file: at.file, undone: undo(at.file), undoable: undoable(at.file) }
    }
    case "check": {
      const e = entryFile(b.file)
      return check(e.abs, b.frame ?? 0)
    }
    // the timeline under a scene (docs/timeline.feature TL14c): its sequences as tracks, and an edit to them written
    // into the scene's own file, as a hand's move is, so the stage opens it again and Undo here is the inspector's
    case "tracks":
    case "sequences":
    case "untrack": {
      const e = entryFile(b.file)
      if (!e.abs.endsWith(".tsx")) return { parts: [], fps: 30, total: 0, undoable: false }
      if (b.op === "sequences") {
        // a scene's parts are 3D: their time is the timeline's to change, their props the stage's
        const ops = (b.ops ?? []).filter((o) => o.op === "move" || o.op === "split" || o.op === "delete")
        if (ops.length !== (b.ops ?? []).length) throw new Error("a scene's sequences take a move, a trim, a split or a delete here")
        const was = readFileSync(e.abs, "utf8")
        const next = withSequences(was, ops)
        if (next !== was) remember(e.abs, was, next)
      }
      if (b.op === "untrack") undo(e.abs)
      const { clips, fps, total } = sequencesOf(readFileSync(e.abs, "utf8"))
      return { parts: clips, fps, total, mode: "sequences", undoable: undoable(e.abs) }
    }
  }
  throw new Error(`no scene op ${b.op}`)
}

/** GET /host/scene-poster?file=ABS[&frame=N]: the entry's small still (the proxy store's, made once per state of the
 *  file): a composition a third of the way in, a component alone with its defaults, a model in its view. */
export async function scenePoster(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  let view: string | undefined
  try {
    const e = entryFile(q.get("file"))
    const frame = q.get("frame")
    let at = frame !== null ? Number(frame) || 0 : undefined
    if (e.abs.endsWith(".tsx")) {
      const d = await describe(e.root, e.rel)
      if (d.kind === "component") {
        const got = componentProps(e.root, e.rel, compositionsIn(e.root).compositions.flatMap((c) => c.versions.map((v) => v.path)))
        const props: Record<string, Literal> = {}
        for (const p of got.props) {
          const v = p.default ?? got.uses[0]?.props[p.name]
          if (v !== undefined) props[p.name] = v
        }
        view = componentView(e.root, e.rel, got.export, props, { width: 1280, height: 720, tag: "still", defs: got.props }).file
        at ??= d.timed ? 30 : 0
      } else at ??= Math.round((d.seconds ?? 0) * (d.fps ?? 30) * 0.33)
    }
    const made = await ensure(e.abs, "thumb", { project: e.root, ...(at !== undefined ? { frame: at } : {}), ...(view ? { view } : {}) }).finally(() => view && dropView(view))
    res.setHeader("cache-control", "private, max-age=30")
    // the page asks again when the file changes: its time is part of what it asks for
    res.setHeader("x-raea-of", String(Math.round(statSync(e.abs).mtimeMs)))
    sendFile(req, res, made.path)
  } catch (err) {
    res.statusCode = 404
    res.end((err as Error).message)
  }
}
