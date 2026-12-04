// What a file or job check is run on (raea/check `over: "file" | "job"`, docs/goal.feature MK30): a delivered file with
// what's known of it, and the job, its contract and its files. What costs (a transcript, the scene, levels, a sheet) is
// read the first time a check asks and kept for the others.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import type { Moment } from "raea/check"
import type { Contract } from "./contract.ts"
import * as media from "./media.ts"
import type { Faces, Levels, Word } from "./media.ts"
import type { Scene } from "./packs/place.ts"
import { outOf, planScene, said } from "./plan.ts"
import type { Project } from "./project.ts"

/** a sound clip in a render's manifest: its comp frames, its source and the source second at `from` */
export type Clip = { key?: string; from: number; to: number; src: string; at: number; gainDb?: number; bus?: string; fadeIn?: number; fadeOut?: number }
/** a text on a frame, in render pixels: its layout box and its ink */
export type ManifestText = { text: string; box?: number[]; ink?: number[]; opacity?: number; size?: number; lines?: number }
/** a video on a frame, in render pixels: its source and the source second it shows, its box (and what of it a box it's
 *  in leaves showing, `clip`), its object-fit and object-position ([x px, x share of the free space, y px, y share]) */
export type ManifestVideo = { src: string; at: number; box: number[]; clip?: number[]; fit?: string; position?: number[]; opacity?: number }
/** `raea render --manifest`: the frames with their texts and videos, and the sound's clips; `plan`: written by `raea
 *  render --plan`, which draws nothing (every frame laid out, no picture) */
export type Manifest = { width?: number; height?: number; fps?: number; length?: number; plan?: boolean; frames?: { frame: number; text?: ManifestText[]; videos?: ManifestVideo[]; pictures?: { kind?: string; box?: number[]; opacity?: number }[] }[]; sounds?: { fps?: number; clips?: Clip[] } }
/** what was seen of a file and said (FILE.seen.json, `raea goal seen`); `look` is its design judged at full size */
export type Seen = { video: string; render: string; seen: string; look?: string; surprise?: string; at?: string }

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
  /** a cut checked on its plan, before it's drawn (plan.ts): `manifest` is the plan, `path` and `abs` name the export
   *  it's of (which may not be there yet), and its words and scene are what its takes say and its sources show */
  plan: boolean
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
  /** what was seen of it since its last change, or null */
  seen(): Seen | null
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

/** a source a manifest names, on this machine: its own path, or the part after a farm job's work/ under the project */
export function onMachine(src: string, roots: string[]): string | null {
  if (existsSync(src)) return src
  const rel = src.includes("/work/") ? src.slice(src.lastIndexOf("/work/") + 6) : src.replace(/^\/+/, "")
  for (const r of roots) {
    const p = path.resolve(r, rel)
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
    plan: false,
    moment,
    contract,
    words: once(() => media.words(abs)),
    take: (src) => onMachine(src, roots),
    takeWords: (src) => {
      const f = onMachine(src, roots)
      if (!f) return Promise.reject(new media.Unmet(`${src} isn't on this machine`))
      if (!takeWords.has(f)) takeWords.set(f, media.words(f, true))
      return takeWords.get(f)!
    },
    levels: (a, b, src) => media.levels(src ? (onMachine(src, roots) ?? src) : abs, a, b),
    scene: (at) => {
      const k = at?.join(",") ?? ""
      if (!scenes.has(k)) scenes.set(k, media.scene(abs, at))
      return scenes.get(k)!
    },
    sheet: () => media.sheet(abs),
    seen: () => {
      const f = `${media.stem(abs)}.seen.json`
      if (!existsSync(f)) return null
      try {
        const s = JSON.parse(readFileSync(f, "utf8")) as Seen
        return s.render === stamp ? s : null
      } catch {
        return null
      }
    },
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

/** a composition checked on a plan of one of its cuts (`raea goal check --at edit --manifest OUT.plan.json EDIT.tsx`):
 *  the facts of the export the plan is of (OUT.mp4 beside the plan), known before it's drawn. Its words are its voice
 *  clips' takes' words where the clips put them, its scene its videos' source frames' (plan.ts); its own level, sheet
 *  and look wait for the export */
export function planFacts(plan: Manifest, planAbs: string, root: string, moment: Moment, contract: Contract | null): FileFacts {
  const abs = `${outOf(planAbs)}.mp4`
  const roots = [root, path.dirname(planAbs)]
  const fps = Number(plan.fps) || 30
  const takeWords = new Map<string, Promise<Word[]>>()
  const take = (src: string) => onMachine(src, roots)
  const wordsOfTake = (src: string) => {
    const f = take(src)
    if (!f) return Promise.reject(new media.Unmet(`${src} isn't on this machine`))
    if (!takeWords.has(f)) takeWords.set(f, media.words(f, true))
    return takeWords.get(f)!
  }
  const st = statSync(planAbs)
  return {
    path: path.relative(root, abs),
    abs,
    root,
    kind: "other",
    made: true,
    stamp: `${Math.round(st.mtimeMs)} ${st.size}`,
    seconds: (Number(plan.length) || plan.frames?.length || 0) / fps,
    width: Number(plan.width) || null,
    height: Number(plan.height) || null,
    fps,
    manifest: plan,
    plan: true,
    moment,
    contract,
    words: once(async () => {
      const clips = plan.sounds?.clips ?? []
      const got = new Map<string, Word[]>()
      for (const c of clips) {
        if (got.has(c.src)) continue
        try {
          got.set(c.src, await wordsOfTake(c.src))
        } catch {}
      }
      return said(clips, plan.sounds?.fps ?? fps, (src) => got.get(src) ?? null)
    }),
    take,
    takeWords: wordsOfTake,
    levels: (a, b, src) => (src ? media.levels(take(src) ?? src, a, b) : { start: a ?? 0, db: [] }),
    scene: once(() => planScene(root, plan, take)),
    sheet: () => {
      throw new media.Unmet("a plan has no picture to make a sheet of: render it")
    },
    seen: () => null,
  }
}
