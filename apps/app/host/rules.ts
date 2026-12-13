// The person's rules as one tree (Shane 11-16: "a tree of rules or files like a
// skill that the agent can find, if this then this"): their own taste (~/.raea/taste: taste.ts for everything, then
// motion, games, sound and ui for each kind of work), each workspace's house rules (<workspace>/taste.ts) and each
// project's own rules (<project>/taste.ts), nearest last. Every file is a taste module raea already reads; what raea's
// schema has no field for (when a rule applies, what checks it, who wrote it) is its `about` export (rules-file.ts).
// A file is checked by raea before it replaces the one on disk, and a workspace's or project's is committed in its
// repo, as every change in a workspace is.
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { readAccount } from "./auth.ts"
import { show, titleOf } from "./projects.ts"
import { git } from "./repo.ts"
import { aboutOf, headerOf, rulesModule, type About, type RuleAbout } from "./rules-file.ts"
import { TASTE, type TasteSpec } from "./taste.ts"
import { inTurn, root } from "./workspace.ts"

export type Level = "yours" | "workspace" | "project"
/** the person's own taste files, in reading order: taste.ts always, then each kind of work's */
export const YOURS = ["taste", "motion", "games", "sound", "ui"] as const
const KIND_LABEL: Record<string, string> = { taste: "everything", motion: "video and motion", games: "games", sound: "sound", ui: "apps and tools" }

export interface RuleRow extends RuleAbout {
  section: string
  text: string
  check?: { form: string; value: number }
}

export interface Place {
  level: Level
  file: string
  /** yours: which file (taste, motion…) */
  kind?: string
  workspace?: string
  project?: string
  /** who the rules are for, as the page names them: "Yours", the workspace's name, the project's title */
  place: string
}

export interface RulesFile extends Place {
  title: string
  sections: { heading: string; rules: RuleRow[] }[]
  /** there's no file yet */
  missing?: boolean
  /** raea couldn't read it, in its words */
  error?: string
}

export type Reader = (file: string) => Promise<TasteSpec>

const RAEA = () => process.env.RAEA_BIN ?? "raea"

/** `raea spec FILE --as taste`: the file's rules as raea reads them, or its refusal in its own words. */
export const raeaReader: Reader = (file) =>
  new Promise((ok, no) =>
    execFile(RAEA(), ["spec", file, "--as", "taste"], { timeout: 30_000, maxBuffer: 4 << 20 }, (e, out, err) => {
      if (!e) return ok(JSON.parse(out) as TasteSpec)
      const said = `${out}\n${err}`.split("\n").map((l) => l.trim()).find((l) => /^REFUSED|error/i.test(l))
      no(new Error((said ?? (e as Error).message).replace(/^REFUSED\s+/, "")))
    }),
  )

const read = new Map<string, { stamp: string; spec: TasteSpec }>()
const stampOf = (file: string) => {
  const s = statSync(file)
  return `${s.mtimeMs}:${s.size}`
}

/** A file's rules, what's kept about them and its header comment; undefined when there's no file. Read again only when
 *  the file changed. */
export async function readRules(file: string, reader: Reader = raeaReader): Promise<{ spec: TasteSpec; about: About; header: string } | undefined> {
  if (!existsSync(file)) return undefined
  const src = readFileSync(file, "utf8")
  const stamp = stampOf(file)
  const had = reader === raeaReader ? read.get(file) : undefined
  const spec = had?.stamp === stamp ? had.spec : await reader(file)
  if (reader === raeaReader) read.set(file, { stamp, spec })
  return { spec, about: aboutOf(src), header: headerOf(src) }
}

/** A file written: checked by raea from a scratch copy first, so a rules file raea can't read never lands. */
export async function writeRules(file: string, spec: TasteSpec, about: About, header: string, reader: Reader = raeaReader): Promise<void> {
  const text = rulesModule(spec, about, header)
  const tmp = mkdtempSync(path.join(tmpdir(), "raea-rules-"))
  try {
    writeFileSync(path.join(tmp, "taste.ts"), text)
    await reader(path.join(tmp, "taste.ts"))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  mkdirSync(path.dirname(file), { recursive: true })
  const next = `${file}.${process.pid}.tmp`
  writeFileSync(next, text)
  renameSync(next, file)
  read.delete(file)
}

/** A workspace's or project's rules file committed in the repo that holds it, and nothing else of that repo's. */
export async function commitRules(file: string, message: string): Promise<void> {
  const top = (await git(path.dirname(file), ["rev-parse", "--show-toplevel"]).catch(() => "")).trim()
  if (!top) return
  await inTurn(top, async () => {
    const rel = path.relative(top, realpathSync(file))
    const account = await readAccount().catch(() => null)
    const who = account ? ["-c", `user.name=${account.user.login}`, "-c", `user.email=${account.user.email}`] : []
    await git(top, ["add", "--", rel])
    if ((await git(top, ["diff", "--cached", "--name-only", "--", rel])).trim()) await git(top, [...who, "commit", "-q", "-m", message, "--", rel])
  })
}

/** The person's own files: taste.ts always (it may not be there yet), then each kind's that is. */
export function yours(): Place[] {
  return YOURS.filter((k) => k === "taste" || existsSync(path.join(TASTE(), `${k}.ts`))).map((k) => ({ level: "yours", file: path.join(TASTE(), `${k}.ts`), kind: k, place: "Yours" }))
}

/** A workspace's house rules and each of its projects' rules files on this computer. */
async function inWorkspace(ws: string): Promise<Place[]> {
  const s = await show(ws).catch(() => null)
  if (!s) return []
  const out: Place[] = []
  if (existsSync(path.join(ws, "taste.ts"))) out.push({ level: "workspace", file: path.join(ws, "taste.ts"), workspace: s.name, place: s.name })
  for (const p of s.projects) {
    const dir = path.join(ws, p.path)
    if (path.resolve(dir) !== path.resolve(ws) && existsSync(path.join(dir, "taste.ts"))) out.push({ level: "project", file: path.join(dir, "taste.ts"), workspace: s.name, project: p.name, place: titleOf(dir) ?? p.name })
  }
  return out
}

/** Every rules file on this computer: yours, then each workspace's and its projects'. */
export async function places(): Promise<Place[]> {
  const base = await root()
  const dirs = existsSync(base) ? readdirSync(base).sort().map((w) => path.join(base, w)).filter((d) => existsSync(path.join(d, ".raea/workspace"))) : []
  return [...yours(), ...(await Promise.all(dirs.map(inWorkspace))).flat()]
}

/** The files a project's work follows, nearest first: the project's (it may not be there yet), its workspace's, yours. */
export async function applying(ws: string | null, projectDir: string | null, workspace?: string, project?: string): Promise<Place[]> {
  const out: Place[] = []
  if (projectDir && ws && path.resolve(projectDir) !== path.resolve(ws)) out.push({ level: "project", file: path.join(projectDir, "taste.ts"), workspace, project, place: titleOf(projectDir) ?? project ?? "This project" })
  if (ws) out.push({ level: "workspace", file: path.join(ws, "taste.ts"), workspace, place: workspace ?? path.basename(ws) })
  return [...out, ...yours()]
}

const label = (p: Place, spec?: TasteSpec) => spec?.title || (p.level === "yours" ? `Taste: ${KIND_LABEL[p.kind ?? "taste"]}` : `${p.place}: rules`)

/** One file as the page and the agents read it. */
export async function rulesOf(p: Place, reader: Reader = raeaReader): Promise<RulesFile> {
  try {
    const r = await readRules(p.file, reader)
    if (!r) return { ...p, title: label(p), sections: [], missing: true }
    return {
      ...p,
      title: label(p, r.spec),
      sections: r.spec.sections.map((s) => ({ heading: s.heading, rules: s.rules.map((x) => ({ ...r.about[x.text], section: s.heading, text: x.text, ...(x.check ? { check: x.check } : {}) })) })),
    }
  } catch (e) {
    return { ...p, title: label(p), sections: [], error: (e as Error).message }
  }
}

/** The kind file a rule of yours goes in when it names none: its section's file, or taste.ts. */
export const yoursFile = (kind = "taste") => path.join(TASTE(), `${(YOURS as readonly string[]).includes(kind) ? kind : "taste"}.ts`)

/** A file changed: read, changed, checked and written, and committed when it's a workspace's or a project's. */
export async function change(p: Place, f: (spec: TasteSpec, about: About) => { spec: TasteSpec; about: About }, message: string, reader: Reader = raeaReader): Promise<void> {
  const had = await readRules(p.file, reader)
  const now = had ?? { spec: { title: label(p), sections: [] }, about: {}, header: p.level === "project" ? `// ${p.place}'s own rules: its work follows them after the workspace's and yours.\n` : "" }
  const next = f(now.spec, now.about)
  await writeRules(p.file, next.spec, next.about, now.header, reader)
  if (p.level !== "yours") await commitRules(p.file, message)
}

/** Today, as a rule's `added` says it. */
export const today = () => new Date().toISOString().slice(0, 10)
