// Skills already on this computer, for an agent's skills to pick from (the agent editor, src/agent/sources/Sources.tsx):
// raea's own, and every folder with a SKILL.md under the skill folders (~/.claude/skills, or RAEA_SKILL_DIRS, colon
// separated). An agent names a local one by its folder's path; src/agent/sources/skills.ts reads its SKILL.md from there.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { osWords } from "../../src/lib/machine.ts"

export interface SkillHere {
  /** what the skills field keeps */
  source: string
  name: string
  description?: string
  /** where it came from: raea's own, or the folder it's in */
  from: string
}

const LIMIT = 96 * 1024

const dirs = () => (process.env.RAEA_SKILL_DIRS ?? path.join(os.homedir(), ".claude", "skills")).split(":").filter(Boolean)

/** A SKILL.md's name and description from its frontmatter (`name:` and `description:` lines). */
export function frontOf(md: string): { name?: string; description?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md)
  if (!m) return {}
  const one = (k: string) => {
    const v = new RegExp(`^${k}:\\s*(.*)$`, "m").exec(m[1])?.[1]?.trim()
    return v ? v.replace(/^["']|["']$/g, "") : undefined
  }
  return { name: one("name"), description: one("description") }
}

/** The skills on this computer: raea's own first, then each local folder's, by name. */
export function skillsHere(): SkillHere[] {
  const out: SkillHere[] = [{ source: "raea", name: "raea", description: osWords("raea's own skill, as the raea on this Mac ships it"), from: "raea" }]
  for (const d of dirs()) {
    let names: string[] = []
    try {
      names = readdirSync(d)
    } catch {
      continue
    }
    for (const n of names.sort()) {
      if (n.startsWith(".") || n.startsWith("_")) continue
      const dir = path.join(d, n)
      const md = path.join(dir, "SKILL.md")
      if (!existsSync(md)) continue
      try {
        const head = readFileSync(md, "utf8").slice(0, 4096)
        const f = frontOf(head)
        // raea's own is listed once, as raea, from the raea on this computer
        if ((f.name ?? n) === "raea") continue
        out.push({ source: dir, name: f.name ?? n, description: f.description, from: d.replace(os.homedir(), "~") })
      } catch {
        // an unreadable one isn't offered
      }
    }
  }
  return out
}

/** The SKILL.md a local source names (a folder holding one, or a .md file; `~` is home), or undefined when the source
 *  isn't a local path. Throws when it is one with nothing there. */
export function localSkill(source: string): string | undefined {
  const s = source.trim()
  if (!s.startsWith("/") && !s.startsWith("~/")) return undefined
  const p = s.startsWith("~/") ? path.join(os.homedir(), s.slice(2)) : s
  const file = existsSync(p) && statSync(p).isDirectory() ? path.join(p, "SKILL.md") : p
  if (!/\.md$/i.test(file) || !existsSync(file)) throw new Error(`no SKILL.md at ${source}`)
  const t = readFileSync(file, "utf8")
  return t.length > LIMIT ? `${t.slice(0, LIMIT)}\n\n[cut at ${LIMIT / 1024} KB]` : t
}
