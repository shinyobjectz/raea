// Specs as raea reads them (raea docs/projects.feature PJ0): a brief, a script or a taste is a TypeScript module whose
// default export is data, `export default brief({...})` from "raea/brief", checked against core/brief's schemas by
// `raea context` and `raea spec`. This writes those modules, and maps the page's brief (format.ts) onto the Brief
// schema until the feed keeps brief.ts itself (PJ3). A brief's tasks aren't written: they are the project's plan
// (raea docs/plan.feature PL8a), where a brief's old ## Tasks move once (plan/migrate.ts).
import { type Brief as Parsed, parseBrief } from "./format.ts"

type Json = string | number | boolean | null | undefined | Json[] | { [k: string]: Json }

const KEY = /^[A-Za-z_$][\w$]*$/

/** A value as a TypeScript literal: unquoted keys where they can be, empty and unset fields left out. */
export function literal(v: Json, indent = 0): string {
  const pad = "  ".repeat(indent + 1)
  const end = "  ".repeat(indent)
  if (Array.isArray(v)) {
    const short = JSON.stringify(v)
    if (v.every((x) => typeof x === "string") && short.length < 70) return short
    return `[\n${v.map((x) => `${pad}${literal(x, indent + 1)},\n`).join("")}${end}]`
  }
  if (v && typeof v === "object") {
    const kept = Object.entries(v).filter(([, x]) => x !== null && x !== undefined && !(Array.isArray(x) && x.length === 0))
    return `{\n${kept.map(([k, x]) => `${pad}${KEY.test(k) ? k : JSON.stringify(k)}: ${literal(x, indent + 1)},\n`).join("")}${end}}`
  }
  return JSON.stringify(v ?? null)
}

/** A spec module: `export default brief({...})`, `taste({...})`, `script({...})`. */
export function specModule(builder: "brief" | "script" | "taste", value: object): string {
  return `import { ${builder} } from "raea/brief";\n\nexport default ${builder}(${literal(value as Json)});\n`
}

/** A file a deliverable names, as the module it became: x.brief is x.ts, x.board is x.script.ts. */
const moduleOf = (f: string) => (f.endsWith(".board") ? f.replace(/\.board$/, ".script.ts") : f.replace(/\.brief$/, ".ts"))

const FACTS: Record<string, string> = { for: "for", due: "due", audience: "audience", believe: "believe", voice: "voice", sound: "sound" }

/** The page's brief on the Brief schema (core/brief brief.rs). Facts with no field of their own become sections. */
export function briefSpec(b: Parsed): { [k: string]: Json } {
  const out: { [k: string]: Json } = { title: b.title || "Untitled", logline: b.logline }
  const sections: { heading: string; text: string }[] = []
  for (const f of b.facts) {
    const k = f.key.toLowerCase()
    if (k === "mode") out.mode = b.modes
    else if (FACTS[k]) out[FACTS[k]] = f.value
    else if (k === "not doing") out.notDoing = f.value.split(";").map((s) => s.trim()).filter(Boolean)
    else sections.push({ heading: f.key.charAt(0).toUpperCase() + f.key.slice(1), text: f.value })
  }
  out.assumed = b.facts.filter((f) => f.assumed).map((f) => f.key.toLowerCase())
  out.look = b.look?.text || undefined
  out.sections = [...sections, ...b.prose.map((p) => ({ heading: p.heading, text: p.text }))]
  out.deliver = b.deliver.map((d) => ({ name: d.name, specs: d.specs, item: d.item, brief: d.brief && moduleOf(d.brief), script: d.board && moduleOf(d.board) }))
  out.references = b.references.map((r) => ({ target: r.target, note: r.note }))
  out.agents = b.agents.map((a) => ({ name: a.name, role: a.role }))
  return out
}

/** The page's brief text as brief.ts: what an agent reads with feed_brief and what `raea context` reads. */
export const briefModule = (src: string): string => specModule("brief", briefSpec(parseBrief(src)))
