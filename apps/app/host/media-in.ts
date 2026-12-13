// A project's file named from a composition (raea docs/timeline.feature TL3j): by its path in the composition's media
// folder (media/ beside it), which a render reads and nothing else. A file elsewhere in the project (an attachment,
// a reference, a render) is copied into media/added/ first, as a clone where the disk can (APFS: no second copy of
// its bytes), and once: the same file added again is the copy already there.
import { createHash } from "node:crypto"
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { MEDIA_FILE, type SeqOp } from "./sequences.ts"

/** The composition's media folder: media/ beside it. */
export const mediaDirOf = (tsx: string): string => path.join(path.dirname(path.resolve(tsx)), "media")

/** The media folder of a composition of the project's (its .tsx under `dir`, ~/ the home folder as the host's routes
 *  take it), or why not. */
export function compositionMedia(dir: string, at: string): string {
  const tsx = at.startsWith("~/") ? path.join(homedir(), at.slice(2)) : path.resolve(at)
  // (~/Studio is a link to the folder the projects are in)
  const real = (p: string) => (existsSync(p) ? realpathSync(p) : p)
  const rel = path.relative(real(dir), real(tsx))
  if (!/\.tsx$/.test(tsx) || rel.startsWith("..") || path.isAbsolute(rel) || !existsSync(tsx)) throw new Error(`${path.basename(tsx)} isn't a composition of this project`)
  return mediaDirOf(tsx)
}

/** A file of a media folder by its path there, or null when it isn't one. */
export function inMediaFolder(media: string, file: string): string | null {
  const abs = path.resolve(media, file)
  const rel = path.relative(media, abs)
  return file && !rel.startsWith("..") && !path.isAbsolute(rel) && existsSync(abs) ? abs : null
}

/** `file` (absolute, or already a path in the media folder) as its path in the composition's media folder, copied in
 *  first when it is elsewhere. */
export function inMedia(tsx: string, file: string): string {
  if (!path.isAbsolute(file)) return file
  const media = mediaDirOf(tsx)
  const abs = path.resolve(file)
  const rel = path.relative(media, abs)
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) return rel.split(path.sep).join("/")
  if (!statSync(abs, { throwIfNoEntry: false })?.isFile()) throw new Error(`${path.basename(abs)} isn't there to add`)
  const dir = path.join(media, "added")
  mkdirSync(dir, { recursive: true })
  const ext = path.extname(abs), stem = path.basename(abs, ext)
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${stem}${ext}` : `${stem}-${n}${ext}`
    const to = path.join(dir, name)
    if (!existsSync(to)) {
      copyFileSync(abs, to, constants.COPYFILE_FICLONE)
      return `added/${name}`
    }
    if (same(abs, to)) return `added/${name}`
  }
}

/** The operations with each added file named in the composition's media folder (the rest as they are): a project's
 *  file, and a recording made on the timeline (TL8b, an attachment of the project's), copied in as they are. */
export function opsInMedia(tsx: string, ops: SeqOp[]): SeqOp[] {
  return ops.map((o) => {
    if (o.op === "voice") {
      if (!MEDIA_FILE.audio.test(o.file)) throw new Error(`${path.basename(o.file)} isn't a sound a composition plays`)
      return { ...o, file: inMedia(tsx, o.file) }
    }
    if (o.op !== "media") return o
    if (!MEDIA_FILE[o.kind]?.test(o.file)) throw new Error(`${path.basename(o.file)} isn't a ${o.kind === "image" ? "still" : o.kind === "audio" ? "sound" : "piece of footage"} a composition plays`)
    return { ...o, file: inMedia(tsx, o.file) }
  })
}

// two files are one when their sizes and bytes are
function same(a: string, b: string): boolean {
  if (statSync(a).size !== statSync(b).size) return false
  return hash(a) === hash(b)
}
const hash = (f: string) => createHash("sha1").update(readFileSync(f)).digest("hex")
