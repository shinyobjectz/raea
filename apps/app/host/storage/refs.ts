// Which of a project's media its code names (raea docs/platform.feature: "keeps what that device uses most (open
// compositions ...)"): a render, a check or an agent reads those from disk, so they never leave this computer. A file is
// named when its path from the project or its file name appears in any of the project's source files; the file name
// alone counts too, which keeps a little more than needed rather than letting a render find a pointer.
import { readdir, readFile, stat } from "node:fs/promises"
import path from "node:path"

const SOURCE = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".json", ".css", ".html", ".md", ".fountain", ".yaml", ".yml", ".toml"])
const SKIP = new Set(["node_modules", ".git", "out", "renders", "dist", "target"])

async function sources(dir: string, depth = 0): Promise<string[]> {
  if (depth > 8) return []
  const list = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out: string[] = []
  for (const e of list) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) out.push(...(await sources(p, depth + 1)))
    } else if (SOURCE.has(path.extname(e.name).toLowerCase())) out.push(p)
  }
  return out
}

/** The text of a project's source files, for looking names up in (a big generated file is left out). */
export async function sourceText(projectDir: string): Promise<string> {
  const parts: string[] = []
  for (const f of await sources(projectDir)) {
    if (((await stat(f).catch(() => null))?.size ?? Infinity) > 2 << 20) continue
    parts.push(await readFile(f, "utf8").catch(() => ""))
  }
  return parts.join("\n")
}

/** Whether a file (its absolute path) is named in the project's source text. */
export function named(text: string, projectDir: string, file: string): boolean {
  const rel = path.relative(projectDir, file).split(path.sep).join("/")
  return text.includes(rel) || text.includes(path.basename(file))
}
