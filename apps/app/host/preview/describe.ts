// What a project's file is (raea docs/preview.feature PV2a), one answer for every kind: a composition, a component,
// an image, a video, a sound, a model, a font, a document. Whether time is part of it and it plays, whether it is 3D,
// whether it takes input, its props, what it includes, how heavy it is, and from that whether the preview needs a
// lighter copy of it (proxies.ts). The preview page, the proxy store and agents read the same answer.
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs"
import path from "node:path"
import { kindOf as assetKind } from "../assets.ts"
import { type Composition, compositionsIn, importsOf } from "../compositions.ts"
import { probe } from "../media.ts"
import { componentProps, type PropDef } from "../props.ts"
import { type ModelNode, readModel } from "./glb.ts"

export type Kind = "composition" | "component" | "image" | "video" | "sound" | "model" | "font" | "document" | "code" | "other"

export interface Description {
  /** relative to the project's folder */
  path: string
  kind: Kind
  /** time is part of it: it has a length and plays */
  timed: boolean
  seconds?: number
  fps?: number
  /** what it draws in: a flat picture, a 3D scene, both (a page over or in a scene), or nothing (a sound) */
  space: "2d" | "3d" | "both" | "none"
  /** it reads the person's keys or pointer (a game, an interactive piece) */
  input: boolean
  /** picture size in px, where it has one */
  size?: [number, number]
  /** a composition's or component's props, as controls */
  props?: PropDef[]
  /** the component's exported name, for a component */
  export?: string
  /** what it is made of: media files, components, models, a model's nodes */
  includes: { media: string[]; components: string[]; models: string[]; nodes?: ModelNode[]; clips?: { name: string; seconds: number }[] }
  weight: { bytes: number; pixels?: number; triangles?: number }
  /** a model raea draws from a converted copy (FBX, OBJ, USD, .blend: Blender makes the .glb) */
  convert?: boolean
  /** a Gaussian splat (.ply, .spz, .splat) */
  splat?: boolean
  /** its text can be shown as it is (a document, code), and how many lines it has (in its first TEXT_LIMIT bytes when
   *  it is longer: `cut`) */
  lines?: number
  /** only its first TEXT_LIMIT bytes are shown (a 3 MB bake): the page asks for that much */
  cut?: boolean
  /** the light copies its preview wants, heaviest need first (proxies.ts makes them): none when it is light as it is */
  proxies: Variant[]
}

/** A light copy's kind: a small still, a 540-line video, a sound's peaks, a model at a lower level of detail, a full
 *  still of something only a render can draw (a font's specimen), a model converted to the .glb raea draws, a timed
 *  scene's film for its timeline (drawn as a draft). */
export type Variant = "thumb" | "light" | "peaks" | "lod" | "still" | "glb" | "film"

export const LIGHT_LINES = 540
export const SMALL_VIDEO = 4 << 20
export const HEAVY_IMAGE = 1 << 20
/** a model past this many triangles gets lower levels of detail (RAEA_HEAVY_TRIANGLES sets another count) */
export const HEAVY_TRIANGLES = Number(process.env.RAEA_HEAVY_TRIANGLES) || 100_000

/** The level of detail a heavy model's preview opens on: each level halves the triangles, down to about 50,000. */
export const lodLevel = (triangles: number) => Math.max(1, Math.min(4, Math.ceil(Math.log2(Math.max(1, triangles) / (HEAVY_TRIANGLES / 2)))))
export const HEAVY_MODEL = 16 << 20
/** text up to this size is shown as it is */
export const TEXT_LIMIT = 1 << 20

/** A file's first `n` bytes as text. */
function headOf(file: string, n: number): string {
  const fd = openSync(file, "r")
  try {
    const buf = Buffer.alloc(n)
    return buf.subarray(0, readSync(fd, buf, 0, n, 0)).toString("utf8")
  } finally {
    closeSync(fd)
  }
}

/** What a source's own text says of it: 3D (it imports raea's 3D, Bevy's parts or three), timed (it reads the
 *  frame or sequences its children), input (it reads keys, the pointer or a gamepad). */
export function readSource(source: string): { three: boolean; page: boolean; timed: boolean; input: boolean; models: string[]; media: string[] } {
  const from = [...source.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((m) => m[1])
  const three = from.some((f) => /^raea\/(3d|mesh|camera|light|pbr|scene|gltf|splat|physics|character)\b|^three\b|^@react-three\//.test(f))
  const strings = [...source.matchAll(/["'`]([^"'`\n]+\.(glb|gltf|vrm|ply|spz|splat|mp4|mov|webm|png|jpe?g|webp|wav|mp3|m4a))["'`]/gi)].map((m) => m[1])
  return {
    three,
    page: /<(AbsoluteFill|div|span|p|h[1-6]|img|Img|Video|svg)\b/.test(source),
    timed: /\b(useCurrentFrame|useTime|useClock|interpolate|spring)\s*\(|<(Sequence|Series|Audio|Video|TransitionSeries)\b/.test(source),
    input: /\b(useInput|useKeys|usePointer|useGamepad)\s*\(|\bon(Click|PointerDown|KeyDown)=/.test(source),
    models: [...new Set(strings.filter((s) => /\.(glb|gltf|vrm|ply|spz|splat)$/i.test(s)))],
    media: [...new Set(strings.filter((s) => !/\.(glb|gltf|vrm|ply|spz|splat)$/i.test(s)))],
  }
}

/** A .tsx with the local modules it imports (a few levels down), read as one source: a component is 3D when a part
 *  it draws is. */
function sourceWith(dir: string, file: string, depth = 2, seen = new Set<string>()): string {
  if (seen.has(file)) return ""
  seen.add(file)
  let text = ""
  try {
    text = readFileSync(path.join(dir, file), "utf8")
  } catch {
    return ""
  }
  if (depth <= 0) return text
  const more = importsOf(text, file).flatMap((i) => [`${i}.tsx`, `${i}.ts`, `${i}/index.tsx`]).map((f) => sourceWith(dir, f, depth - 1, seen))
  return [text, ...more].join("\n")
}

const spaceOf = (s: { three: boolean; page: boolean }): Description["space"] => (s.three ? (s.page ? "both" : "3d") : "2d")

/** The light copies a described thing wants. */
export function proxiesFor(d: Pick<Description, "kind" | "size" | "weight" | "convert" | "splat">): Variant[] {
  const { bytes, triangles } = d.weight
  switch (d.kind) {
    case "video":
      return (d.size?.[1] ?? 0) > LIGHT_LINES && bytes >= SMALL_VIDEO ? ["thumb", "light"] : ["thumb"]
    case "image":
      return bytes >= HEAVY_IMAGE || (d.size?.[0] ?? 0) > 1024 ? ["thumb"] : []
    case "sound":
      return ["peaks"]
    case "model":
      if (d.convert) return ["glb", "thumb"]
      if (d.splat) return ["thumb"]
      return (triangles ?? 0) > HEAVY_TRIANGLES || bytes >= HEAVY_MODEL ? ["thumb", "lod"] : ["thumb"]
    case "font":
      return ["thumb", "still"]
    case "composition":
    case "component":
      return ["thumb"]
    default:
      return []
  }
}

/** What the file at `rel` in the project at `dir` is. Media is probed (raea media probe); a .tsx is read. */
export async function describe(dir: string, rel: string): Promise<Description> {
  const abs = path.join(dir, rel)
  const bytes = statSync(abs).size
  const none = { media: [], components: [], models: [] }
  const done = (d: Omit<Description, "proxies" | "path">): Description => ({ path: rel, ...d, proxies: proxiesFor(d) })
  if (rel.endsWith(".tsx")) {
    const all = compositionsIn(dir)
    const comp: Composition | undefined = all.compositions.find((c) => c.versions.some((v) => v.path === rel))
    const src = readSource(sourceWith(dir, rel))
    const size = comp?.size
    if (comp) {
      const seconds = comp.seconds
      return done({ kind: "composition", timed: src.timed || (seconds ?? 0) > 1 / (comp.fps ?? 30), seconds, fps: comp.fps, space: spaceOf(src), input: src.input, size, includes: { media: [...new Set([...comp.media, ...src.media])], components: comp.components, models: src.models }, weight: { bytes, pixels: size ? size[0] * size[1] : undefined } })
    }
    let read: ReturnType<typeof componentProps> | undefined
    try {
      read = componentProps(dir, rel, all.compositions.flatMap((c) => c.versions.map((v) => v.path)))
    } catch {
      // a .tsx the compiler can't find a component in: described without props
    }
    const own = all.components.find((c) => c.path === rel)
    return done({ kind: "component", timed: src.timed, space: spaceOf(src), input: src.input, props: read?.props, export: read?.export, includes: { media: src.media, components: own ? importsOf(readFileSync(abs, "utf8"), rel).filter((i) => all.components.some((c) => c.id === i)) : [], models: src.models }, weight: { bytes } })
  }
  const k = assetKind(rel)
  if (k === "model") {
    if (/\.(glb|gltf|vrm)$/i.test(rel)) {
      const m = readModel(abs)
      const seconds = Math.max(0, ...m.clips.map((c) => c.seconds))
      return done({ kind: "model", timed: seconds > 0, seconds: seconds || undefined, space: "3d", input: false, includes: { ...none, nodes: m.nodes, clips: m.clips }, weight: { bytes, triangles: m.triangles } })
    }
    const splat = /\.(ply|spz|splat)$/i.test(rel)
    return done({ kind: "model", timed: false, space: "3d", input: false, includes: none, weight: { bytes }, ...(splat ? { splat: true } : { convert: true }) })
  }
  if (k === "image" || k === "video" || k === "audio") {
    // an .svg, .exr or .hdr isn't probed: an image by its name
    const p = await probe(abs).catch(() => null)
    const pic = p?.video ?? (p as { image?: { width: number; height: number } } | null)?.image
    const size = pic ? ([pic.width, pic.height] as [number, number]) : undefined
    const seconds = k === "image" ? undefined : p?.duration
    return done({ kind: k === "audio" ? "sound" : k, timed: k !== "image" && (seconds ?? 0) > 0, seconds, fps: p?.video?.fps, space: k === "audio" ? "none" : "2d", input: false, size, includes: none, weight: { bytes, pixels: size ? size[0] * size[1] : undefined } })
  }
  // a document or code is shown as its text when it is text and not huge
  const texty = (k === "doc" && !/\.pdf$/i.test(rel)) || k === "code"
  const cut = texty && bytes > TEXT_LIMIT
  const lines = texty ? (cut ? headOf(abs, TEXT_LIMIT) : readFileSync(abs, "utf8")).split("\n").length : undefined
  return done({ kind: k === "font" ? "font" : k === "doc" ? "document" : k === "code" ? "code" : "other", timed: false, space: k === "font" || k === "doc" ? "2d" : "none", input: false, includes: none, weight: { bytes }, ...(lines !== undefined ? { lines } : {}), ...(cut ? { cut } : {}) })
}
