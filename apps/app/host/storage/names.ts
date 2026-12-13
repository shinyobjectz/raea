// What names a file, for the dry run of raea's SOP for old video (plan.ts) and the move's check again (trash.ts).
// Every text file under the folders read (the workspaces, and the workspace that posted a render) is read, whatever
// its extension or size: feed items, compositions and other code, notes, timelines (.otio, .fcpxml, .edl, .xml), shell
// and Python scripts. A file is skipped only by a media extension, or when its first megabyte holds a NUL byte (it's
// binary). Each is read a megabyte at a time, never whole, and nothing is kept of it but:
//
//   - every file name written out (lower case, NFC, with URI escapes, \u escapes and HTML entities decoded), and the
//     folder names in each path written out;
//   - for names a word can't hold (a space, a quote, a bracket), and for folders, whether they're written anywhere;
//   - templates: a path with a variable in it (`out/shot-${i}.mp4`, f"shot-{i}.mp4", shot-$i.mp4, shot-%02d.mp4,
//     "out/shot-" + i) names every file its fixed parts fit. A template with a fixed start (shot-) names those files
//     wherever they are; one that starts with its variable (`${name}.mp4`) names every such file in its own workspace,
//     since what it names can't be told from the text.
//
// Names are compared case-folded, as a Mac's disk compares them. None of this can see a name a program builds some
// other way (from a list it reads, or a hash), so the dry run says how many files it read, and never that nothing
// names a file.
import { createReadStream, type Dirent } from "node:fs"
import { readdir, realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { MEDIA as MEDIA_EXT } from "../repo.ts"

export interface Template {
  /** the file name it fits, as a pattern over lower-case NFC names */
  re: RegExp
  /** where it applies: null everywhere, else only under this folder (a template that starts with its variable) */
  scope: string | null
  /** it names files in the feed's renders/ too (its path goes through renders/) */
  renders: boolean
  /** as written, for the why */
  text: string
}

export interface Names {
  tokens: Set<string>
  segments: Set<string>
  /** needles found written out by a plain search */
  found: Set<string>
  templates: Template[]
  looked: { roots: string[]; folders: number; files: number; mb: number }
  partial?: string
}

/** at most this much text read in all; past it the dry run lists nothing */
export const MAX_TEXT = 1 << 30
const CHUNK = 1 << 20
/** what a chunk carries over from the one before, so a name across the seam is read whole */
const SEAM = 1024
/** folders never read: installed packages, Git's own, builds */
const UNREAD = new Set(["node_modules", ".git", "dist", "target", ".venv", "venv", "__pycache__", ".next", ".turbo"])
/** binary by extension: media (repo.ts's list) and other formats no name is written in as text */
const BINARY = new Set([...MEDIA_EXT, "sqlite", "db", "wasm", "dylib", "so", "o", "a", "node", "pyc", "class", "jar", "dmg", "iso", "pkg", "car", "nib", "icns", "ico", "bmp", "mts", "m2ts", "braw", "r3d", "arw", "cr2", "cr3", "nef", "orf", "spz", "mezz", "prores", "lfs"])

const norm = (s: string) => s.normalize("NFC").toLowerCase()
const NOT_WORD = /[\s"'`(){}<>,;=[\]|*?\\]/
/** what a file name can't hold: a word written out ends there */
const SPLIT = /[\s"'`(){}<>,;=[\]|*?\\]+/
/** an extension, and where a name could end after it */
const EXT_END = /\.[a-z0-9]{2,5}(?![a-z0-9])/g
const WORDY = /^[^\s"'`(){}<>,;=[\]|*?\\]+\.[a-z0-9]{2,5}$/

/** The file names a stretch of text writes out: each word cut after each extension in it (clip.mp4 and
 *  clip.mp4.render.json from the one word). Linear in the text: a megabyte with no space in it costs a scan, never a
 *  regex's backtracking over it. */
function* namesIn(c: string): Generator<string> {
  for (const w of c.split(SPLIT)) {
    if (w.length < 4 || !w.includes(".")) continue
    for (const m of w.matchAll(EXT_END)) yield w.slice(0, m.index + m[0].length)
  }
}
/** a variable in a path: ${x}, $x, {x} or {} (Python), %d and %05d (printf, ffmpeg) */
const MARK = /\$\{[^}\n]{0,80}\}|\$[a-z_][a-z0-9_]*|\{[a-z0-9_.:[\]]{0,40}\}|%0?\d{0,2}d/g
const STOP = /[\s"'`(),;=[\]|*?\\<>]/
/** "out/shot-" + i: a string that's a path's start, joined to a variable */
const CONCAT = /(["'`])([^"'`\n\\]{1,200})\1\s*\+\s*[a-z_$(]/g
const KNOWN_DIR = /(^|\/)(out|renders|media|assets|footage|frames|shots|takes|versions)\/$/
const ESC = /[.*+?^${}()|[\]\\/]/g

function decode(s: string): string {
  let t = s
  if (t.includes("\\u")) t = t.replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
  if (t.includes("&")) t = t.replace(/&#x([0-9a-f]{1,6});|&#(\d{1,7});|&amp;/gi, (m, hex?: string, dec?: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : "&"))
  return t
}

const pct = (s: string) =>
  s.includes("%")
    ? s.replace(/(?:%[0-9a-f]{2})+/gi, (m) => {
        try {
          return decodeURIComponent(m)
        } catch {
          return m
        }
      })
    : s

/** What a name needs a plain search for: one a word can't hold, and its last word, which must be written too. */
export interface Needle {
  needle: string
  tail: string | null
}

export function needleOf(name: string, folder = false): Needle | null {
  const n = norm(name)
  if (folder) return { needle: n, tail: null }
  if (WORDY.test(n)) return null
  const parts = n.split(NOT_WORD)
  const last = parts[parts.length - 1]
  return { needle: n, tail: WORDY.test(last) ? last : null }
}

class Reader {
  tokens = new Set<string>()
  segments = new Set<string>()
  found = new Set<string>()
  templates = new Map<string, Template>()
  // plain fields, not parameter properties: the host runs under Node's type stripping, which can't erase those
  private loose: Needle[]
  private folders: string[]
  constructor(loose: Needle[], folders: string[]) {
    this.loose = loose
    this.folders = folders
  }

  private word(w: string) {
    const slash = w.lastIndexOf("/")
    const base = slash >= 0 ? w.slice(slash + 1) : w
    this.tokens.add(base)
    if (slash > 0) for (const s of w.slice(0, slash).split("/")) if (s) this.segments.add(s)
  }

  private template(text: string, scope: string) {
    const marked = text.replace(MARK, "\0")
    const slash = marked.lastIndexOf("/")
    const base = slash >= 0 ? marked.slice(slash + 1) : marked
    if (!base.includes("\0")) return
    const dynamic = base.startsWith("\0")
    const re = new RegExp(`^${base.split("\0").map((p) => p.replace(ESC, "\\$&")).join(".*")}$`)
    const t: Template = { re, scope: dynamic ? scope : null, renders: text.includes("renders/"), text }
    this.templates.set(`${re.source}\0${t.scope ?? ""}\0${t.renders}`, t)
  }

  /** One stretch of a file's text, already decoded and folded. */
  read(c1: string, scope: string) {
    const c2 = pct(c1)
    for (const c of c2 === c1 ? [c1] : [c1, c2]) {
      const words = new Set<string>()
      for (const w of namesIn(c)) {
        words.add(w.slice(w.lastIndexOf("/") + 1))
        this.word(w)
      }
      for (const l of this.loose) if (!this.found.has(l.needle) && (!l.tail || words.has(l.tail)) && c.includes(l.needle)) this.found.add(l.needle)
      for (const f of this.folders) if (!this.found.has(`${f}/`) && (c.includes(`${f}/`) || c.includes(`"${f}"`) || c.includes(`'${f}'`))) this.found.add(`${f}/`)
    }
    // templates: each variable widened to the path around it
    for (const m of c1.matchAll(MARK)) {
      let l = m.index
      let r = m.index + m[0].length
      while (l > 0 && m.index - l < 200 && !STOP.test(c1[l - 1])) l--
      while (r < c1.length && r - m.index < 200 && !STOP.test(c1[r])) r++
      const t = /^(.*\.[a-z0-9]{2,5})(?![a-z0-9])/.exec(c1.slice(l, r))?.[1]
      if (t) this.template(t, scope)
    }
    for (const m of c1.matchAll(CONCAT)) {
      const s = m[2]
      const slash = s.lastIndexOf("/")
      const start = s.slice(slash + 1)
      // a path's folder (out/ + name: anything in it) or a name's start (shot- + i)
      if (start ? /^[^\s:]{2,}$/.test(start) && (slash >= 0 || /[-_.]$/.test(start)) : KNOWN_DIR.test(s)) this.template(`${s}\${}`, scope)
    }
  }
}

/** Reads one file a megabyte at a time; false when it turned out binary. */
async function readFile(file: string, r: Reader, scope: string, budget: { left: number }): Promise<boolean> {
  let carry = ""
  let first = true
  const stream = createReadStream(file, { encoding: "utf8", highWaterMark: CHUNK })
  try {
    for await (const chunk of stream as AsyncIterable<string>) {
      if (first && chunk.includes("\u0000")) return false
      first = false
      budget.left -= Buffer.byteLength(chunk)
      if (budget.left < 0) return true
      const text = carry + chunk
      r.read(norm(decode(text)), scope)
      carry = text.slice(-SEAM)
    }
  } catch {
    // unreadable now (gone, no permission): as if it weren't there
  } finally {
    stream.destroy()
  }
  return true
}

async function walk(dir: string, r: Reader, scope: string, budget: { left: number }, seen: Set<string>, depth: number): Promise<number> {
  if (depth > 12 || budget.left < 0) return 0
  const real = await realpath(dir).catch(() => null)
  if (!real || seen.has(real)) return 0
  seen.add(real)
  let files = 0
  let list: Dirent[]
  try {
    list = await readdir(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const e of list) {
    if (budget.left < 0) break
    const p = path.join(dir, e.name)
    // a link is followed: to a folder (a workspace's linked project) or a file
    const kind = e.isSymbolicLink() ? await stat(p).then((s) => (s.isDirectory() ? "dir" : s.isFile() ? "file" : null), () => null) : e.isDirectory() ? "dir" : e.isFile() ? "file" : null
    if (kind === "dir") {
      if (!UNREAD.has(e.name)) files += await walk(p, r, scope, budget, seen, depth + 1)
    } else if (kind === "file") {
      const ext = path.extname(e.name).slice(1).toLowerCase()
      if (BINARY.has(ext)) continue
      if (await readFile(p, r, scope, budget)) files++
    }
  }
  return files
}

/** Reads every root for names. `needles`: the names (and folders) a plain search has to find, from needleOf. */
export async function readNames(roots: string[], needles: { loose: Needle[]; folders: string[] } = { loose: [], folders: [] }): Promise<Names> {
  const r = new Reader(needles.loose, needles.folders.map(norm))
  const budget = { left: MAX_TEXT }
  const seen = new Set<string>()
  let files = 0
  let folders = 0
  for (const root of roots) {
    files += await walk(root, r, root, budget, seen, 0)
    folders++
    if (budget.left < 0) break
  }
  const mb = Math.round((MAX_TEXT - Math.max(0, budget.left)) / (1 << 20))
  const partial = budget.left < 0 ? `more than ${MAX_TEXT >> 20} MB of text to read in the workspaces; nothing is listed` : undefined
  return { tokens: r.tokens, segments: r.segments, found: r.found, templates: [...r.templates.values()], looked: { roots: roots.map((x) => x.replace(homedir(), "~")), folders, files, mb }, ...(partial ? { partial } : {}) }
}

/** Whether the names read hold `file` (a file, or with `folder` a folder): written out, or fitting a template that
 *  applies where it is. `renders` is the feed's renders folder. Returns the template that fit, for the why. */
export function named(n: Names, file: string, o: { folder?: boolean; renders?: string } = {}): boolean | Template {
  const base = norm(path.basename(file))
  if (o.folder) return n.segments.has(base) || n.found.has(`${base}/`) || n.tokens.has(base)
  if (n.tokens.has(base) || n.found.has(base)) return true
  for (const t of n.templates) {
    if (t.scope && !file.startsWith(t.scope + path.sep) && !(t.renders && o.renders && file.startsWith(o.renders + path.sep))) continue
    if (t.re.test(base)) return t
  }
  return false
}
