// How much of a download has come, read off the disk: the bytes under the folders it grows in (an npx agent's package,
// an agent's official install, voice's parakeet-mlx and its model). Nothing reports it as it comes, so the bars watch.
import { lstatSync, readdirSync } from "node:fs"
import path from "node:path"

/** bytes in the files under `dir` (links not followed; a folder that isn't there is 0) */
export function bytesIn(dir: string): number {
  let n = 0
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return 0
  }
  for (const name of names) {
    const f = path.join(dir, name)
    try {
      const s = lstatSync(f)
      n += s.isDirectory() ? bytesIn(f) : s.isFile() ? s.size : 0
    } catch {
      // gone while it was read (npm, an install script or Hugging Face moves a download into place)
    }
  }
  return n
}
