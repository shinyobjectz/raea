// A file that left this computer comes back when it's opened (raea docs/platform.feature: "lets the rest go back to the
// cloud, to come back when it's opened"), and every file the app opens is marked used, so making room lets the
// least-used go first. The app's files all go out through sendFile, which asks here first.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { realpath } from "node:fs/promises"
import { bringBack, lfsFiles, topOf } from "./lfs.ts"
import { named } from "./refs.ts"

export const USED_FILE = () => process.env.RAEA_STORAGE_USED ?? path.join(homedir(), ".raea", "storage-used.json")
const POINTER = "version https://git-lfs.github.com/spec/v1"

/** Whether a file is an LFS pointer standing in for bytes that left, read without waiting. */
export function isPointerSync(file: string): boolean {
  try {
    const s = statSync(file)
    if (!s.isFile() || s.size > 1024) return false
    const fd = openSync(file, "r")
    const b = Buffer.alloc(POINTER.length)
    readSync(fd, b, 0, b.length, 0)
    closeSync(fd)
    return b.toString("utf8") === POINTER
  } catch {
    return false
  }
}

let used: Record<string, number> | null = null
let dirty: NodeJS.Timeout | null = null
/** When each file was last opened through the app, by its absolute path. */
export function usedTimes(): Record<string, number> {
  if (!used) {
    try {
      used = existsSync(USED_FILE()) ? (JSON.parse(readFileSync(USED_FILE(), "utf8")) as Record<string, number>) : {}
    } catch {
      used = {}
    }
  }
  return used
}

/** Marks a file opened now (kept to disk a moment later, once for a run of opens). */
export function markUsed(file: string) {
  // by its real path, as making room finds it through Git
  let real = file
  try {
    real = realpathSync(file)
  } catch {
    // gone: marked as asked
  }
  usedTimes()[real] = Date.now()
  if (dirty) return
  dirty = setTimeout(() => {
    dirty = null
    try {
      mkdirSync(path.dirname(USED_FILE()), { recursive: true })
      writeFileSync(USED_FILE(), JSON.stringify(used))
    } catch {
      // the times are a hint for what goes first: lost ones only make a file look older
    }
  }, 2000)
  dirty.unref?.()
}

/** The composition's own text and the local files it imports (./parts, ../shared/x), a few levels down: what a
 *  render of it reads names from. */
export function compositionText(tsx: string, depth = 4, seen = new Set<string>()): string {
  if (depth < 0 || seen.has(tsx) || seen.size > 200) return ""
  seen.add(tsx)
  let text: string
  try {
    text = readFileSync(tsx, "utf8")
  } catch {
    return ""
  }
  const parts = [text]
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
    const base = path.resolve(path.dirname(tsx), m[1])
    const file = [base, `${base}.tsx`, `${base}.ts`, `${base}.jsx`, `${base}.js`, path.join(base, "index.tsx"), path.join(base, "index.ts")].find((f) => {
      try {
        return statSync(f).isFile()
      } catch {
        return false
      }
    })
    if (file) parts.push(compositionText(file, depth - 1, seen))
  }
  return parts.join("\n")
}

/** Before raea renders a composition: every file of its repo that left this computer (an LFS pointer) and that the
 *  composition names comes back first. raea reads files from disk and knows nothing of LFS, so a file the slider let
 *  go and a composition started naming after would render as its 130-byte pointer. Returns the files brought back;
 *  a folder in no repo, or with nothing let go, costs one git call. */
export async function bringBackFor(tsx: string): Promise<string[]> {
  let top: string
  try {
    top = await topOf(path.dirname(await realpath(tsx)))
  } catch {
    return []
  }
  const away = (await lfsFiles(top).catch(() => [])).filter((f) => !f.here)
  if (!away.length) return []
  const text = compositionText(tsx)
  const dir = path.dirname(await realpath(tsx))
  const names = away.map((f) => f.name).filter((n) => named(text, dir, path.join(top, n)))
  if (names.length) await bringBack(top, names)
  return names
}

const coming = new Map<string, Promise<void>>()
/** Brings a file back if it left, once however many ask at the same time. */
export function fetchBack(file: string): Promise<void> {
  if (!isPointerSync(file)) return Promise.resolve()
  const had = coming.get(file)
  if (had) return had
  const p = (async () => {
    // Git answers with real paths (a symlinked ~/Studio, macOS's /var): the file's own, to find it in the repo
    const real = await realpath(file)
    const top = await topOf(path.dirname(real))
    await bringBack(top, [path.relative(top, real).split(path.sep).join("/")])
  })().finally(() => coming.delete(file))
  coming.set(file, p)
  return p
}
