// A rules file: a taste module raea reads (core/brief taste.rs: a title and sections of rules, each in words and maybe
// with a check `raea check` measures), and after it what the app keeps about each rule that raea's schema has
// no field for: when it applies (the "if this" of "if this, then this"), what else checks it (a script in the project,
// an axis of the fingerprint), who wrote it, why, and the corrections it came from. raea evaluates only a spec's
// default export, so this second export never stops `raea context`, `raea spec` or `raea check` reading the
// file (the schema refuses fields it doesn't know), while an agent still reads it: `raea context` prints a taste file
// as written. Pure: tested in rules-file.test.ts.
import { literal } from "../src/brief/spec.ts"
import type { TasteSpec } from "./taste.ts"

export type Rule = TasteSpec["sections"][number]["rules"][number]

export interface RuleAbout {
  /** when the rule applies, in words: "a caption is on screen" */
  when?: string
  /** the fingerprint axis that holds it (clip, dark…) */
  axis?: string
  /** a script in the project, run with the file, that exits 0 while the rule holds (project and workspace rules) */
  run?: string
  /** the agent that wrote it */
  by?: string
  /** what the agent was told, or saw, that made it a rule */
  why?: string
  /** an agent's rule the person has kept (until then it waits for them in Fingerprint › Rules) */
  kept?: boolean
  /** the corrections (~/.raea/taste/corrections.jsonl) it was made from */
  from?: string[]
  /** the day it was added, YYYY-MM-DD */
  added?: string
}

/** What the app keeps about each rule, by the rule's words. */
export type About = Record<string, RuleAbout>

const HEAD = `import { taste } from "raea/brief";`
const ABOUT_NOTE = "// What the raea app keeps about each rule, by its words: when it applies, what checks it besides raea check, who\n// wrote it and what it came from. raea reads only the rules above; agents and the app read this too.\n"
const ABOUT = /\n*(?:\/\/[^\n]*\n)*export const about\s*=\s*(\{[\s\S]*\})\s*;?\s*$/

/** The `about` a file keeps, or nothing when it has none or someone wrote it as more than JSON. */
export function aboutOf(src: string): About {
  const m = ABOUT.exec(src)
  if (!m) return {}
  try {
    const v = JSON.parse(m[1]) as unknown
    return v && typeof v === "object" && !Array.isArray(v) ? (v as About) : {}
  } catch {
    return {}
  }
}

/** The comment lines a file has over its default export (a workspace's "every project here follows them"), kept when
 *  the app writes it again. */
export function headerOf(src: string): string {
  const body = src.replace(ABOUT, "")
  const at = body.indexOf("export default")
  if (at < 0) return ""
  const lines = body
    .slice(0, at)
    .split("\n")
    .filter((l) => l.trim().startsWith("//"))
  return lines.length ? `${lines.join("\n")}\n` : ""
}

/** Only what's kept about rules the file still has, and nothing empty. */
export function pruned(t: TasteSpec, about: About): About {
  const texts = new Set(t.sections.flatMap((s) => s.rules.map((r) => r.text)))
  const out: About = {}
  for (const [text, a] of Object.entries(about)) {
    if (!texts.has(text)) continue
    const kept = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== "" && v !== false && !(Array.isArray(v) && !v.length)))
    if (Object.keys(kept).length) out[text] = kept as RuleAbout
  }
  return out
}

/** The file as the app writes it: raea's module, then what it keeps about the rules when there's any. */
export function rulesModule(t: TasteSpec, about: About = {}, header = ""): string {
  const spec = { title: t.title, note: t.note, for: t.for, kinds: t.kinds, sections: t.sections.map((s) => ({ heading: s.heading, rules: s.rules.map((r) => ({ text: r.text, check: r.check ?? undefined })) })) }
  const kept = pruned(t, about)
  const tail = Object.keys(kept).length ? `\n${ABOUT_NOTE}export const about = ${JSON.stringify(kept, null, 2)};\n` : ""
  // literal() leaves an empty list out, and raea's schema needs the sections even when the last rule went
  const body = literal(spec as never)
  return `${HEAD}\n\n${header}export default taste(${spec.sections.length ? body : body.replace(/\n}$/, "\n  sections: [],\n}")});\n${tail}`
}

/** Where a rule is in a file: its section's place and its own. */
export function findRule(t: TasteSpec, section: string, text: string): [number, number] {
  const si = t.sections.findIndex((s) => s.heading.toLowerCase() === section.toLowerCase())
  const ri = si < 0 ? -1 : t.sections[si].rules.findIndex((r) => r.text === text)
  if (ri < 0) throw new Error(`No rule “${text}” under ${section} now: it changed on disk. Look again.`)
  return [si, ri]
}

const setRule = (t: TasteSpec, [si, ri]: [number, number], rule: Rule | null): TasteSpec => ({
  ...t,
  sections: t.sections.map((s, i) => (i === si ? { ...s, rules: rule ? s.rules.map((r, j) => (j === ri ? rule : r)) : s.rules.filter((_, j) => j !== ri) } : s)),
})

/** A rule added at the end of its section, the section made when it's missing. */
export function putRule(t: TasteSpec, section: string, rule: Rule): TasteSpec {
  const at = t.sections.findIndex((s) => s.heading.toLowerCase() === section.toLowerCase())
  const sections = at < 0 ? [...t.sections, { heading: section, rules: [rule] }] : t.sections.map((s, i) => (i === at ? { ...s, rules: [...s.rules, rule] } : s))
  return { ...t, sections }
}

/** A rule taken out; a section it leaves empty goes with it. */
export function dropRule(t: TasteSpec, about: About, section: string, text: string): { spec: TasteSpec; about: About; rule: Rule; kept: RuleAbout } {
  const at = findRule(t, section, text)
  const rule = t.sections[at[0]].rules[at[1]]
  const spec = setRule(t, at, null)
  const { [text]: kept = {}, ...rest } = about
  return { spec: { ...spec, sections: spec.sections.filter((s) => s.rules.length) }, about: rest, rule, kept }
}

export interface RuleChange {
  text?: string
  section?: string
  /** null takes it off */
  check?: Rule["check"] | null
  when?: string | null
  run?: string | null
  axis?: string | null
  kept?: boolean
}

/** A rule changed in place (or under another section of the same file), what's kept about it following its words. */
export function editRule(t: TasteSpec, about: About, section: string, text: string, to: RuleChange): { spec: TasteSpec; about: About } {
  const at = findRule(t, section, text)
  const was = t.sections[at[0]].rules[at[1]]
  const words = to.text?.trim() || was.text
  if (words !== text && t.sections.some((s) => s.rules.some((r) => r.text === words))) throw new Error(`There's already a rule “${words}” in this file.`)
  const rule: Rule = { text: words, check: to.check === null ? undefined : (to.check ?? was.check ?? undefined) }
  const a: RuleAbout = { ...about[text] }
  for (const k of ["when", "run", "axis"] as const) if (to[k] !== undefined) a[k] = to[k]?.trim() || undefined
  if (to.kept !== undefined) a.kept = to.kept
  const { [text]: _, ...rest } = about
  const moved = to.section && to.section.toLowerCase() !== section.toLowerCase()
  const spec = moved ? putRule(dropRule(t, about, section, text).spec, to.section!, rule) : setRule(t, at, rule)
  return { spec, about: { ...rest, [words]: a } }
}
