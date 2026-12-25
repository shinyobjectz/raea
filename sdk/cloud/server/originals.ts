// Light copies on the agent VM, originals on the farm (docs/cloud.feature CL17-CL20). raea cloud brings a run's footage onto
// its agent VM as 540p light copies (footage/NAME.mp4, listed in .raea-cloud/light.txt): every look the agent takes reads
// them, and nothing on the agent VM ever puts anything else in their place. A render on the farm reads each one's full-size
// original instead, resolved here as the render is sent:
//
//   by its link   .raea-cloud/originals.json, written by raea cloud at the run's start and again before each render:
//                 {"footage/NAME.mp4": {"sha256", "bytes", "url", "expires"}}. The farm fetches the original from the
//                 library itself and keeps it by its hash, so the agent VM never downloads it or sends it on (12-05, client D
//                 run 24: each run's agent VM fetched 2.4 GB of originals and hashed and sent them to the farm again)
//   by its file   footage/originals/NAME.EXT, fetched onto the agent VM for a take the library has no hash for: sent in the
//                 light copy's place, by its own hash
//
// A light copy with neither is rendered as itself and named in the render's manifest ("originals": {"light": [...]}),
// so raea cloud never shows or publishes what was made from it.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Media } from "../src/index.ts"

export const LIGHT_LIST = ".raea-cloud/light.txt"
const ORIGINALS_MAP = ".raea-cloud/originals.json"
const ORIGINALS_DIR = "footage/originals"
/** a link that ends sooner than this isn't handed to the farm: it would be gone before the farm asks for it */
const LINK_MARGIN_MS = 5 * 60_000

export interface Original {
  sha256?: string
  bytes?: number
  url?: string
  /** when the link stops working (ms since 1970); none, it's taken as working */
  expires?: number
}

/** where each light copy a render reads comes from */
export interface Resolved {
  /** fetched by the farm from its link: the light copy's path, the original's hash, size and link */
  byLink: (Media & { href: string })[]
  /** sent from the agent VM: the light copy's path, the original's file here */
  byFile: Map<string, string>
  /** rendered as themselves: no usable link and no file */
  light: string[]
  /** why a light copy's link wasn't used, a line each */
  why: string[]
}

const read = (f: string) => {
  try {
    return readFileSync(f, "utf8")
  } catch {
    return ""
  }
}
const stem = (n: string) => n.replace(/\.[^./]*$/, "")
const HASH = /^[0-9a-f]{64}$/

/** the light copies here, as paths from the project's top (footage/NAME.mp4) */
export function lightCopies(root: string): string[] {
  const names = read(path.join(root, LIGHT_LIST)).split("\n").map((s) => s.trim()).filter(Boolean)
  return [...new Set(names.map((n) => (n.startsWith("footage/") ? n : `footage/${n}`)))].filter((p) => !p.includes("..") && existsSync(path.join(root, p)))
}

/** .raea-cloud/originals.json, each entry kept only when it's a light copy's path and an object */
function originalsMap(root: string): Record<string, Original> {
  let j: unknown
  try {
    j = JSON.parse(read(path.join(root, ORIGINALS_MAP)) || "{}")
  } catch {
    return {}
  }
  const out: Record<string, Original> = {}
  if (!j || typeof j !== "object" || Array.isArray(j)) return out
  for (const [k, v] of Object.entries(j as Record<string, unknown>)) if (v && typeof v === "object" && !Array.isArray(v)) out[k.startsWith("footage/") ? k : `footage/${k}`] = v as Original
  return out
}

/** a light copy's original fetched onto the agent VM: footage/originals/ holds it under the light copy's name, any extension */
export function originalFile(root: string, light: string): string | null {
  // prep puts every light copy straight in footage/: one in a folder of its own has no original here by its name
  if (path.posix.dirname(light) !== "footage") return null
  const dir = path.join(root, ORIGINALS_DIR)
  const want = stem(path.basename(light)).toLowerCase()
  let names: string[] = []
  try {
    names = readdirSync(dir)
  } catch {
    return null
  }
  for (const n of names.sort()) {
    if (n === "STATUS" || n.startsWith(".") || /\.(json|txt|part|lock|tsv)$/i.test(n) || stem(n).toLowerCase() !== want) continue
    const abs = path.join(dir, n)
    try {
      const st = statSync(abs)
      if (st.isFile() && st.size > 0) return abs
    } catch {}
  }
  return null
}

/** Each light copy a render reads (`uses`: the render's media walk would send it), resolved to its original. */
export function resolveOriginals(root: string, uses: (p: string) => boolean, now = Date.now()): Resolved {
  const map = originalsMap(root)
  const r: Resolved = { byLink: [], byFile: new Map(), light: [], why: [] }
  for (const l of lightCopies(root)) {
    if (!uses(l)) continue
    const o = map[l]
    if (o) {
      const bad =
        typeof o.sha256 !== "string" || !HASH.test(o.sha256) ? "no hash"
        : typeof o.url !== "string" || !/^https:\/\//.test(o.url) ? "no link"
        : typeof o.expires === "number" && o.expires < now + LINK_MARGIN_MS ? "its link has ended"
        : null
      if (!bad) {
        r.byLink.push({ path: l, oid: o.sha256!, size: typeof o.bytes === "number" && o.bytes > 0 ? Math.round(o.bytes) : 0, href: o.url! })
        continue
      }
      r.why.push(`${l}: ${bad}`)
    }
    const f = originalFile(root, l)
    if (f) r.byFile.set(l, f)
    else r.light.push(l)
  }
  return r
}

/** what can reach the farm: an original by its file goes only into the farm's cache (by LFS or in the tar it would go as
 *  the light copy), and one of unknown size only to a farm that says it fetches those (`links` from /v1/blobs/have: an
 *  older farm checks every size). What can't is rendered as its light copy, and said */
export function settle(r: Resolved, farm: { links: boolean } | null): Resolved {
  if (farm?.links) return r
  const out: Resolved = { byLink: [], byFile: farm ? new Map(r.byFile) : new Map(), light: [...r.light], why: [...r.why] }
  for (const m of r.byLink) {
    if (m.size > 0) out.byLink.push(m)
    else (out.light.push(m.path), out.why.push(`${m.path}: this farm doesn't fetch an original of unknown size`))
  }
  if (!farm) for (const l of r.byFile.keys()) (out.light.push(l), out.why.push(`${l}: this farm has no media cache, so its original's file can't go to it`))
  return out
}

/** the paths a render's manifest names as its sources (any "src" in it, as footage/NAME), or null when it names none */
function manifestSources(m: unknown): Set<string> | null {
  const out = new Set<string>()
  const walk = (v: unknown) => {
    if (Array.isArray(v)) for (const x of v) walk(x)
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (k === "src" && typeof x === "string") {
          const f = /(?:^|\/)footage\/([^/?#]+)$/.exec(x.replace(/\\/g, "/"))
          if (f) out.add(`footage/${f[1]}`)
        } else walk(x)
      }
  }
  walk(m)
  return out.size ? out : null
}

/** the render's media by hash: what went (by LFS or into the farm's cache) with each original by its link in its light
 *  copy's place */
export function withOriginals<M extends { path: string }>(media: M[], r: Resolved): (M | (Media & { href: string }))[] {
  const linked = new Set(r.byLink.map((m) => m.path))
  return [...media.filter((m) => !linked.has(m.path)), ...r.byLink]
}

/** a render's record of what it read, in its manifest (its --manifest, else OUT.render.json beside it, made when there's
 *  none: a still), so raea cloud never shows or publishes what was made from a light copy */
export function recordOriginals(out: string, manifest: string | null, rec: { read: string[]; light: string[] }): { files: string[]; failed: string[] } {
  const beside = `${out.slice(0, out.length - path.extname(out).length)}.render.json`
  const files: string[] = []
  const failed: string[] = []
  // into the --manifest and beside the output both: whichever raea cloud reads, it holds the record
  const targets = [...new Set([...(manifest && existsSync(manifest) ? [manifest] : []), beside])]
  let named: Set<string> | null = null
  for (const file of targets) {
    let m: Record<string, unknown> = {}
    try {
      if (existsSync(file)) m = JSON.parse(readFileSync(file, "utf8"))
    } catch {
      failed.push(file)
      continue
    }
    if (!m || typeof m !== "object" || Array.isArray(m)) {
      failed.push(file)
      continue
    }
    named ??= manifestSources(m)
    // only what this render read, when its manifest says what it read
    const r = named ? { read: rec.read.filter((f) => named!.has(f)), light: rec.light.filter((f) => named!.has(f)) } : rec
    if (!r.read.length && !r.light.length) {
      // a clean render: an earlier render's record goes, and no file is made for nothing
      if (!("originals" in m)) continue
      delete m.originals
    } else m.originals = r
    writeFileSync(file, JSON.stringify(m))
    files.push(file)
  }
  return { files, failed }
}

/** what a render read, for its manifest: the light copies sent as their originals, and those sent as themselves */
export function originalsRecord(r: Resolved): { read: string[]; light: string[] } {
  return { read: [...r.byLink.map((m) => m.path), ...r.byFile.keys()].sort(), light: [...r.light].sort() }
}
