// A project's compositions and components (docs/organize.md, 11-07): the .tsx in its folder, read for the Compositions
// page. Which file is which is raea's reading (`raea project scan`, raea docs/projects.feature PJ8, registry.ts): a
// composition is a file whose registerRoot registers a <Composition>, or a default export with none; a component is a
// .tsx a composition imports; a .tsx that's neither is listed as a component with its lint. With a raea from before the
// scan, a .tsx with a default export is a composition and one without a component. NAME.tsx and NAME-v2.tsx,
// NAME-v3.tsx… are one composition's versions. A render's manifest (NAME.render.json beside it; a folder's plain
// render.json is its edit.tsx's) gives its size, fps, length and the media every frame drew: what the composition used;
// with none, the size its <Composition> is registered at. Nothing here writes.
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import { MEDIA, renderFile } from "./paths.ts"
import { type Lint, num, scanProject } from "./registry.ts"

export type { Lint } from "./registry.ts"

export interface CompositionFile {
  /** the file, relative to the project's folder */
  path: string
  /** its version: 1 for NAME.tsx, n for NAME-vN.tsx */
  version: number
  modified: string
  /** its newest render on this machine (raea render, make.ts), as a media path under /media */
  render?: { media: string; at: string }
}

export interface Composition {
  /** NAME, with its folder: "maddle/edit" */
  id: string
  name: string
  folder: string
  /** newest version first */
  versions: CompositionFile[]
  /** from its newest render's manifest */
  size?: [number, number]
  fps?: number
  seconds?: number
  /** media its renders drew (the manifest's sources), each once */
  media: string[]
  /** the components it imports, by id */
  components: string[]
  /** what raea's scan says about its files (PJ8): not connected (warn), or worth knowing (info) */
  lint: Lint[]
}

export interface ComponentFile {
  /** NAME with its folder: "maddle/lib" */
  id: string
  name: string
  path: string
  modified: string
  /** the compositions that import it, by id */
  usedBy: string[]
  /** the components that import it, by id: where a part used only inside others (a kit's glow inside its line) is seen */
  within: string[]
  lint: Lint[]
}

export interface ProjectCompositions {
  dir: string
  compositions: Composition[]
  components: ComponentFile[]
  /** the scan's lint about no row here: the folder and its .ts files */
  lint: Lint[]
}

/** Folders that hold no compositions: media, renders, packages, raea's own. */
const SKIP = new Set(["node_modules", ".git", ".raea", "media", "out", "renders", "raw-audio", "stills", "dist", "build"])
const MAX_FILES = 400

/** Every .tsx under the folder, a few levels down, skipping media and packages. */
/** A preview's own wrapper (host/preview/views.ts, host/props.ts preview): written beside what it shows and removed once
 *  opened or rendered, so one found older than this was left by an app that stopped first (a killed run left 24 in a
 *  project's folders, untracked files beside the person's code). */
const LEFT_AFTER_MS = 10 * 60_000
const WRAPPER = /^\.raea-(view|preview)-[^/]+\.tsx$/

/** The wrappers `tsxIn` passed that are older than LEFT_AFTER_MS, removed; what was removed. */
export function dropLeftWrappers(found: string[], now = Date.now()): string[] {
  return found.filter((f) => {
    try {
      if (now - statSync(f).mtimeMs < LEFT_AFTER_MS) return false
      rmSync(f, { force: true })
      return true
    } catch {
      return false
    }
  })
}

function tsxIn(dir: string, rel = "", depth = 0, out: string[] = [], wrappers: string[] = []): string[] {
  if (depth > 4 || out.length >= MAX_FILES) return out
  let entries: import("node:fs").Dirent[]
  try {
    entries = readdirSync(path.join(dir, rel), { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.isFile() && WRAPPER.test(e.name)) wrappers.push(path.join(dir, rel, e.name))
    if (e.name.startsWith(".") || SKIP.has(e.name)) continue
    const p = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) tsxIn(dir, p, depth + 1, out, wrappers)
    else if (e.name.endsWith(".tsx") && !e.name.endsWith(".gen.tsx")) out.push(p)
  }
  return out
}

/** NAME-vN.tsx's name and version; NAME.tsx is version 1. */
export function versionOf(file: string): { name: string; version: number } {
  const base = path.basename(file, ".tsx")
  const m = base.match(/^(.*?)-v(\d+)$/)
  return m ? { name: m[1], version: Number(m[2]) } : { name: base, version: 1 }
}

/** Whether a module is a composition: it registers its root (registerRoot, as the raea skill writes one) or has a
 *  default export raea renders. */
export const isComposition = (source: string) => /^\s*registerRoot\s*\(/m.test(source) || /^\s*export\s+default\b/m.test(source)

/** The local modules a source imports (./lib, ../kit), as paths relative to the project without the extension. */
export function importsOf(source: string, file: string): string[] {
  const out = new Set<string>()
  for (const m of source.matchAll(/\bfrom\s+["'](\.{1,2}\/[^"']+)["']/g)) {
    const to = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1])).replace(/\.(tsx|ts)$/, "")
    out.add(to)
  }
  return [...out]
}

interface Manifest {
  width?: number
  height?: number
  fps?: number
  frames?: { videos?: { src?: string }[]; images?: { src?: string }[]; audio?: { src?: string }[] }[]
}

const manifests = new Map<string, { at: number; m: Pick<Composition, "size" | "fps" | "seconds" | "media"> }>()

/** What a render manifest says: size, fps, length, and the media its frames drew. Cached by the file's time. */
export function readManifest(file: string): Pick<Composition, "size" | "fps" | "seconds" | "media"> | undefined {
  let at: number
  try {
    at = statSync(file).mtimeMs
  } catch {
    return undefined
  }
  const hit = manifests.get(file)
  if (hit && hit.at === at) return hit.m
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as Manifest
    const media = new Set<string>()
    for (const f of j.frames ?? []) for (const k of ["videos", "images", "audio"] as const) for (const s of f[k] ?? []) if (s.src) media.add(s.src)
    const m = {
      size: j.width && j.height ? ([j.width, j.height] as [number, number]) : undefined,
      fps: j.fps,
      seconds: j.fps && j.frames?.length ? Math.round((j.frames.length / j.fps) * 10) / 10 : undefined,
      media: [...media],
    }
    manifests.set(file, { at, m })
    return m
  } catch {
    return undefined
  }
}

/** The manifest that belongs to a composition's version: NAME[-vN][.play].render.json beside it, else the folder's
 *  render.json for its edit.tsx. */
function manifestFor(dir: string, folder: string, file: string, name: string): string | undefined {
  const base = path.basename(file, ".tsx")
  for (const f of [`${base}.render.json`, `${base}.play.render.json`]) {
    const p = path.join(dir, folder, f)
    if (existsSync(p)) return p
  }
  // what the feed's host rendered it to (make.ts render: renders/<project id>/NAME.render.json)
  const made = renderFile(path.join(dir, file), ".render.json")
  if (made) return made
  const plain = path.join(dir, folder, "render.json")
  return name === "edit" && existsSync(plain) ? plain : undefined
}

/** A version's render, when the host has made one: renders/<project id>/NAME.mp4 (make.ts names renders by the
 *  file's name, in its project's folder), and one made before renders were kept by project (renders/NAME.mp4). */
function renderOf(file: string): Pick<CompositionFile, "render"> {
  const mp4 = renderFile(file, ".mp4")
  try {
    return mp4 ? { render: { media: path.relative(MEDIA, mp4).split(path.sep).join("/"), at: statSync(mp4).mtime.toISOString() } } : {}
  } catch {
    return {}
  }
}

/** The project's compositions and components, newest first. */
export function compositionsIn(dir: string): ProjectCompositions {
  if (!existsSync(dir)) return { dir, compositions: [], components: [], lint: [] }
  const scan = scanProject(dir)
  const scanned = scan && new Set(scan.compositions.map((c) => c.file))
  const wrappers: string[] = []
  const found = tsxIn(dir, "", 0, [], wrappers)
  dropLeftWrappers(wrappers)
  const files = found.map((p) => {
    const abs = path.join(dir, p)
    let source = ""
    try {
      source = readFileSync(abs, "utf8")
    } catch {
      // unreadable: listed with nothing in it
    }
    return { path: p, source, modified: statSync(abs).mtime.toISOString() }
  })
  const comps = new Map<string, Composition>()
  const components: ComponentFile[] = []
  const imports = new Map<string, string[]>()
  // what any file imports: a default-exported kit part (statcard.tsx) another file imports is a component, not a piece
  const imported = new Set(files.flatMap((f) => importsOf(f.source, f.path)))
  for (const f of files) {
    const folder = path.posix.dirname(f.path) === "." ? "" : path.posix.dirname(f.path)
    const registers = /^\s*registerRoot\s*\(/m.test(f.source)
    // a file that registers its root is a composition whatever the scan read of it: raea's scan reads only <Composition>
    // elements written in the file, and one made by a helper (the launch film's registerRoot(() => <>{shotComps(SHOTS)}</>))
    // was listed as a component that never opened
    const composition = scanned ? scanned.has(f.path) || registers : isComposition(f.source) && (registers || !imported.has(f.path.replace(/\.tsx$/, "")))
    if (!composition) {
      const name = path.basename(f.path, ".tsx")
      components.push({ id: folder ? `${folder}/${name}` : name, name, path: f.path, modified: f.modified, usedBy: [], within: [], lint: [] })
      imports.set(f.path, importsOf(f.source, f.path))
      continue
    }
    const { name, version } = versionOf(f.path)
    const id = folder ? `${folder}/${name}` : name
    const c = comps.get(id) ?? { id, name, folder, versions: [], media: [], components: [], lint: [] }
    c.versions.push({ path: f.path, version, modified: f.modified, ...renderOf(path.join(dir, f.path)) })
    comps.set(id, c)
    imports.set(f.path, importsOf(f.source, f.path))
  }
  const componentIds = new Set(components.map((c) => c.id))
  for (const c of components) for (const id of imports.get(c.path) ?? []) if (id !== c.id) components.find((x) => x.id === id)?.within.push(c.id)
  for (const c of comps.values()) {
    c.versions.sort((a, b) => b.version - a.version || b.modified.localeCompare(a.modified))
    // the newest version that has a render manifest says what it is and what it used
    for (const v of c.versions) {
      const m = manifestFor(dir, c.folder, v.path, c.name)
      const read = m && readManifest(m)
      if (read) {
        Object.assign(c, { size: read.size, fps: read.fps, seconds: read.seconds, media: read.media })
        break
      }
    }
    // no render yet: the size, fps and length its newest version registers, when they're written out
    const reg = scan?.compositions.find((r) => r.file === c.versions[0]?.path)
    if (!c.size && reg && num(reg.width) && num(reg.height)) c.size = [num(reg.width)!, num(reg.height)!]
    if (c.fps === undefined && reg) c.fps = num(reg.fps)
    if (c.seconds === undefined && reg && num(reg.frames) && num(reg.fps)) c.seconds = Math.round((num(reg.frames)! / num(reg.fps)!) * 10) / 10
    c.components = [...new Set(c.versions.flatMap((v) => imports.get(v.path) ?? []))].filter((i) => componentIds.has(i))
    for (const id of c.components) components.find((x) => x.id === id)?.usedBy.push(c.id)
  }
  // each lint beside the row its file is, the rest for the page
  const lint: Lint[] = []
  for (const l of scan?.lint ?? []) {
    const row = [...comps.values()].find((c) => c.versions.some((v) => v.path === l.file)) ?? components.find((c) => c.path === l.file)
    if (row) row.lint.push(l)
    else lint.push(l)
  }
  const newest = (c: Composition) => c.versions[0]?.modified ?? ""
  return {
    dir,
    compositions: [...comps.values()].sort((a, b) => newest(b).localeCompare(newest(a))),
    components: components.sort((a, b) => b.usedBy.length - a.usedBy.length || b.modified.localeCompare(a.modified)),
    lint,
  }
}

/** The raea project folder `from` is in (the nearest folder, itself or above, with .raea/project), or null; `from`
 *  must be an absolute path. A feed item's source can sit in another project than the one it's posted to. */
export function projectRoot(from: string): string | null {
  if (!path.isAbsolute(from)) return null
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    if (existsSync(path.join(d, ".raea", "project"))) return d
    if (path.dirname(d) === d) return null
  }
}
