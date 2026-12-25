// What a file or job check is run on (raea/check `over: "file" | "job"`, docs/goal.feature MK30): a delivered file with
// what's known of it, and the job, its contract and its files. What costs (a transcript, the scene, levels, a sheet) is
// read the first time a check asks and kept for the others.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import type { Moment } from "raea/check"
import type { Contract } from "raea/brief"
import * as media from "./media.ts"
import type { Faces, Levels, Word } from "./media.ts"
import type { Scene } from "./packs/place.ts"
import type { Project } from "./project.ts"

/** a sound clip in a render's manifest: its comp frames, its source and the source second at `from` */
export type Clip = { key?: string; from: number; to: number; src: string; at: number; gainDb?: number; bus?: string; fadeIn?: number; fadeOut?: number }
/** a text on a frame, in render pixels: its layout box and its ink */
export type ManifestText = { text: string; caption?: boolean; box?: number[]; ink?: number[]; opacity?: number; size?: number; allowOverlap?: boolean; apart?: number }
/** `raea render --manifest`: the frames with their texts, and the sound's clips */
export type Manifest = { width?: number; height?: number; fps?: number; length?: number; frames?: { frame: number; text?: ManifestText[]; videos?: unknown[] }[]; keys?: string[]; sounds?: { fps?: number; clips?: Clip[] }; findings?: unknown[] }

/** whether a render shows footage, as far as its manifest says (a video on some frame): a 3D shot or motion graphics
 *  drawn whole by raea has no one in it for a scene reader to find, and its texts are the manifest's own (12-05: a
 *  local 3D shot's check waited on a scene reader for faces it couldn't have). No manifest: it may, so it's read */
export const footageIn = (m: Manifest | null) => !m || (m.frames ?? []).some((fr) => (fr.videos?.length ?? 0) > 0)
/** whether a render plays any sound, as far as its manifest says: with none, nothing is said to be captioned */
export const soundIn = (m: Manifest | null) => !m || (m.sounds?.clips?.length ?? 0) > 0

export interface FileFacts {
  /** as the project names it (relative to its folder) */
  path: string
  /** on this machine */
  abs: string
  /** the project's folder (brief.ts's) */
  root: string
  kind: "video" | "image" | "audio" | "other"
  /** made here: not under media/, which holds what was handed over */
  made: boolean
  /** when it last changed (ms) and its size, which a look is tied to */
  stamp: string
  seconds: number | null
  width: number | null
  height: number | null
  fps: number
  manifest: Manifest | null
  /** The independent plan and actual transcription, in viewing order. */
  dialogue?: { source:"lines" | "timeline"; expected:string; heard:string; edges:number[] }
  moment: Moment
  contract: Contract | null
  /** what it says, word by word */
  words(): Promise<Word[]>
  /** what a source take says, and where it is on this machine (a farm's /work/ path read under the project) */
  take(src: string): string | null
  takeWords(src: string): Promise<Word[]>
  /** a file's level every 10 ms over [a, b] s (this file's when `src` is unset) */
  levels(a?: number, b?: number, src?: string): Levels
  /** what's in its frames, RATE a second (or at those seconds) */
  scene(at?: number[]): Promise<{ rate: number; faces: Faces[]; scenes: Scene[] }>
  /** its contact sheet's path */
  sheet(): string
}

export interface Job {
  root: string
  brief: string | null
  /** the brief's text (cut.brief), when it has one */
  briefText: string | null
  contract: Contract | null
  /** the brief's run, and what it reaches (project.ts) */
  project: Project
  moment: Moment
  /** the deliverables it names, relative to root, and the ones there now */
  deliverables: string[]
  files: FileFacts[]
  /** a command run in the project's folder, stopped at its timeout */
  run(cmd: string, secs: number): Promise<{ ok: boolean; said: string }>
}

const KIND = [[/\.(mp4|mov|m4v|webm|mkv)$/i, "video"], [/\.(png|jpe?g|webp|gif)$/i, "image"], [/\.(wav|mp3|m4a|aac|flac|ogg)$/i, "audio"]] as const
export const kindOf = (f: string): FileFacts["kind"] => KIND.find(([re]) => re.test(f))?.[1] ?? "other"
/** what was handed over (a take, a logo): under media/ */
export const given = (rel: string) => /^(\.\/)?media\//.test(rel)

/** the render's manifest beside a file: FILE.render.json (raea cloud's, the render tool's), else FILE.manifest.json */
export function manifestOf(abs: string): Manifest | null {
  const p = [`${media.stem(abs)}.render.json`, `${media.stem(abs)}.manifest.json`].find(existsSync)
  if (!p) return null
  try {
    return JSON.parse(readFileSync(p, "utf8")) as Manifest
  } catch {
    return null
  }
}

/** a source a manifest names, on this machine: its own path, or the part after a farm job's work/ under the project.
 *  A farm's manifest names a take by its job's folder ("/farm/jobs/ID/work/footage/T.mp4", "/work/footage/T.mp4") or
 *  from inside it ("work/footage/T.mp4"): 12-08, round 69, the last went unread, the takes' own words never vouched
 *  for a caption, and five captions in three runs a second hearing wrote otherwise ("It's" heard as "Is she") were
 *  ERRORs for showing a word that wasn't said */
export function onMachine(src: string, roots: string[]): string | null {
  if (existsSync(src)) return src
  const at = src.startsWith("work/") ? 5 : src.includes("/work/") ? src.lastIndexOf("/work/") + 6 : -1
  const rel = at >= 0 ? src.slice(at) : src.replace(/^\/+/, "")
  for (const r of roots) {
    const p = path.resolve(r, rel)
    if (existsSync(p)) return p
  }
  // the farm's copy of a take (.../named/HASH/NAME), as a render's manifest keeps it when the agent VM didn't name it back:
  // the project's own NAME. 12-08, round 89: client D's cuts kept such names and every check after them said "isn't on
  // this machine" for 24 runs, its agent with nothing it could fix
  const named = /\/named\/[0-9a-f]{64}\/([^/]+)$/.exec(src)?.[1]
  for (const r of named ? roots : [])
    for (const d of ["footage", "media", "."]) {
      const p = path.resolve(r, d, named!)
      if (existsSync(p)) return p
    }
  return null
}

const once = <T>(f: () => Promise<T>) => {
  let p: Promise<T> | null = null
  return () => (p ??= f())
}

export function fileFacts(rel: string, root: string, moment: Moment, contract: Contract | null): FileFacts {
  const abs = path.resolve(root, rel)
  const st = statSync(abs)
  const kind = kindOf(abs)
  const shape = kind === "video" || kind === "image" ? media.shape(abs) : null
  const manifest = kind === "video" || kind === "audio" ? manifestOf(abs) : null
  const roots = [root, ...[path.dirname(abs)]]
  const takeWords = new Map<string, Promise<Word[]>>()
  const scenes = new Map<string, Promise<{ rate: number; faces: Faces[]; scenes: Scene[] }>>()
  const p = path.relative(root, abs) || rel
  const stamp = `${Math.round(st.mtimeMs)} ${st.size}`
  return {
    path: p,
    abs,
    root,
    kind,
    made: !given(p),
    stamp,
    seconds: kind === "video" || kind === "audio" ? media.seconds(abs) : null,
    width: shape?.width ?? manifest?.width ?? null,
    height: shape?.height ?? manifest?.height ?? null,
    fps: manifest?.fps ?? shape?.fps ?? 30,
    manifest,
    moment,
    contract,
    words: once(() => media.words(abs)),
    take: (src) => onMachine(src, roots),
    takeWords: (src) => {
      const f = onMachine(src, roots)
      if (!f) return Promise.reject(new media.Unmet(`${src} isn't on this machine`))
      if (!takeWords.has(f)) takeWords.set(f, media.takeWords(f))
      return takeWords.get(f)!
    },
    levels: (a, b, src) => media.levels(src ? (onMachine(src, roots) ?? src) : abs, a, b),
    scene: (at) => {
      const k = at?.join(",") ?? ""
      if (!scenes.has(k)) scenes.set(k, media.scene(abs, at))
      return scenes.get(k)!
    },
    sheet: () => media.sheet(abs),
  }
}

/** a command in `dir` through the system's shell, stopped at its timeout: whether it passed, and its last line */
export function runIn(dir: string) {
  return async (cmd: string, secs: number) => {
    const win = process.platform === "win32"
    const r = spawnSync(win ? "cmd" : "sh", win ? ["/C", cmd] : ["-c", cmd], { cwd: dir, encoding: "utf8", timeout: secs * 1000, maxBuffer: 1 << 26 })
    const text = `${r.stdout ?? ""}${r.stderr ?? ""}`
    const last = text.split("\n").reverse().find((l) => l.trim())?.trim().slice(0, 200) ?? ""
    if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT") return { ok: false, said: `still running after ${secs} s: stopped (give the rule a longer \`timeout\`, or make it quicker)` }
    if (r.error) return { ok: false, said: `couldn't start it: ${r.error.message}` }
    return r.status === 0 ? { ok: true, said: "passes" } : { ok: false, said: `exits ${r.status ?? "by a signal"}${last ? `: ${last}` : ""}` }
  }
}
