// A project's media as git-lfs keeps it, for making room on this computer (raea docs/platform.feature, "I choose where my
// files live"): which files are here, whether raea's storage holds each (asked of the LFS server itself, never assumed
// from a push), a file let go back to its pointer, and one brought back. A file let go is the pointer Git already has
// for it: `git status` stays clean, since LFS's clean filter passes a pointer through as itself, and `git lfs pull`
// brings it back byte for byte.
import { readFile, rm, stat, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import path from "node:path"
import { git } from "../repo.ts"

export interface LfsFile {
  /** path from the repo's top */
  name: string
  oid: string
  size: number
  /** the bytes are in the working tree, not the pointer */
  here: boolean
}

const POINTER = "version https://git-lfs.github.com/spec/v1"

/** Whether a file on disk is an LFS pointer (a file let go), not its bytes. */
export async function isPointer(file: string): Promise<boolean> {
  const s = await stat(file).catch(() => null)
  if (!s?.isFile() || s.size > 1024) return false
  return (await readFile(file, "utf8").catch(() => "")).startsWith(POINTER)
}

/** The repo a folder is in, from its top. */
export const topOf = async (dir: string) => (await git(dir, ["rev-parse", "--show-toplevel"])).trim()

/** Every LFS file in the repo's HEAD, with whether its bytes are here. */
export async function lfsFiles(top: string): Promise<LfsFile[]> {
  const out = await git(top, ["lfs", "ls-files", "--json"]).catch(() => "")
  if (!out.trim()) return []
  const j = JSON.parse(out) as { files: { name: string; oid: string; size: number; checkout: boolean }[] | null }
  return (j.files ?? []).map((f) => ({ name: f.name, oid: f.oid, size: f.size, here: f.checkout }))
}

/** Files changed since HEAD: never let go, since only what's committed and pushed is safe elsewhere. */
export async function changed(top: string): Promise<Set<string>> {
  const out = await git(top, ["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=no"])
  return new Set(out.split("\0").filter(Boolean).map((l) => l.slice(3)))
}

/** The LFS server's URL for the repo: .lfsconfig, or the repo's own config over it. */
async function lfsUrl(top: string): Promise<string | null> {
  const own = await git(top, ["config", "lfs.url"]).catch(() => "")
  if (own.trim()) return own.trim()
  const shared = await git(top, ["config", "-f", ".lfsconfig", "lfs.url"]).catch(() => "")
  return shared.trim() || null
}

/** Whether the repo's media goes to an LFS server at all (a project saved to raea's storage). */
export const hasRemote = async (top: string) => !!(await lfsUrl(top))

const objectPath = (base: string, oid: string) => path.join(base, "lfs", "objects", oid.slice(0, 2), oid.slice(2, 4), oid)

/** Which of these objects the repo's LFS server holds, asked of the server: the batch API's download answer for an
 *  https server (raea's), the object's file for a file:// one (tests, a folder remote). */
export async function remoteHas(top: string, objects: { oid: string; size: number }[]): Promise<Set<string>> {
  const url = await lfsUrl(top)
  if (!url || objects.length === 0) return new Set()
  if (url.startsWith("file://")) {
    const base = decodeURIComponent(new URL(url).pathname)
    return new Set(objects.filter((o) => existsSync(objectPath(base, o.oid))).map((o) => o.oid))
  }
  const headers: Record<string, string> = { accept: "application/vnd.git-lfs+json", "content-type": "application/vnd.git-lfs+json" }
  const cred = await git(top, ["credential", "fill"], {}, `url=${url}\n\n`).catch(() => "")
  const user = /^username=(.*)$/m.exec(cred)?.[1]
  const pass = /^password=(.*)$/m.exec(cred)?.[1]
  if (pass) headers.authorization = `Basic ${Buffer.from(`${user ?? ""}:${pass}`).toString("base64")}`
  const have = new Set<string>()
  for (let i = 0; i < objects.length; i += 100) {
    const r = await fetch(`${url.replace(/\/$/, "")}/objects/batch`, {
      method: "POST",
      headers,
      body: JSON.stringify({ operation: "download", transfers: ["basic"], objects: objects.slice(i, i + 100) }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!r.ok) throw new Error(`raea's storage didn't answer which files it holds (${r.status})`)
    const j = (await r.json()) as { objects: { oid: string; actions?: { download?: unknown }; error?: unknown }[] }
    for (const o of j.objects) if (o.actions?.download && !o.error) have.add(o.oid)
  }
  return have
}

/** Lets a file go: its pointer from HEAD in its place, and the repo's own copy of its bytes removed. The caller has
 *  made sure the server holds it and it's unchanged. */
export async function letGo(top: string, f: LfsFile): Promise<number> {
  // the blob as stored (cat-file, not show, which would run LFS's textconv)
  const pointer = await git(top, ["cat-file", "blob", `HEAD:${f.name}`])
  if (!pointer.startsWith(POINTER) || !pointer.includes(f.oid)) throw new Error(`${f.name}: HEAD has no LFS pointer for it`)
  await writeFile(path.join(top, f.name), pointer)
  // Git takes a file whose size changed as changed without asking LFS; adding it again (the same blob, through LFS's
  // clean filter) brings its index entry up to date, so `git status` stays clean
  await git(top, ["add", "--", f.name])
  const common = path.resolve(top, (await git(top, ["rev-parse", "--git-common-dir"])).trim())
  await rm(objectPath(common, f.oid), { force: true })
  return f.size
}

/** Brings files back from the LFS server: their bytes in the working tree again. */
export async function bringBack(top: string, names: string[]): Promise<void> {
  if (names.length === 0) return
  // git lfs pull takes patterns: each name with its glob characters escaped, as its own include
  const esc = (n: string) => n.replace(/[[\]*?\\,]/g, (c) => `\\${c}`)
  for (let i = 0; i < names.length; i += 50) await git(top, ["lfs", "pull", `--include=${names.slice(i, i + 50).map(esc).join(",")}`, "--exclude="])
}
