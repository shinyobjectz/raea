// The taste loop on the feed's host (docs/craft-system.md, J): every correction the person makes, by note or by hand, is
// kept in ~/.raea/taste/corrections.jsonl. After each one the zoo's taste.propose (model.ts) reads the open ones and says whether the
// newest repeats an earlier correction; if it does, it proposes one standing rule. Accepted, the rule joins a section of the
// person's taste (~/.raea/taste/<file>.ts, `export default taste({...})` from "raea/brief") and, where it's mechanical,
// carries a check that `raea check` measures.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { tasteProposeFn, type TasteProposeIn, type TasteProposeOut } from "../../../zoo/fns.ts"
import { ask, run } from "./model.ts"
import { aboutOf, headerOf, rulesModule } from "./rules-file.ts"

export const TASTE = () => process.env.RAEA_TASTE ?? path.join(homedir(), ".raea/taste")
const LEDGER = () => path.join(TASTE(), "corrections.jsonl")

export interface Correction {
  id: string
  when: string
  project: string
  /** the item it was made on */
  item: string
  /** what kind of work the item is (watch, play, board…) */
  kind: string
  by: "note" | "edit"
  /** the person's words, or what the hand edit did, in words */
  said: string
  /** the craft move the note was read as */
  verb?: string
  part?: string
  /** set once a proposal took it in: accepted or declined, it doesn't count again */
  settled?: "accepted" | "declined"
}

export interface Proposal {
  /** the taste line, written as a standing rule in the person's terms */
  line: string
  /** which taste file: taste (everything), motion, games, sound or ui */
  file: string
  /** the `## Section` it goes under: one the file already has (Camera, Picture…), or Always / Never */
  section: string
  /** a mechanical check, when the rule is one: a form `raea check` measures and its value */
  check?: string
  /** the axis of the person's fingerprint that could hold it, when one does (Fingerprint › Rules trains it there) */
  axis?: string
  /** raea's question to the person */
  ask: string
  /** the corrections it comes from */
  of: string[]
}

/** The forms a taste check can take, as `raea check` measures them (raea apps/direction systems.rs). */
export const FORMS: Record<string, string> = {
  "text-hold": "S: every text holds at least S seconds",
  "text-above": "P%: every text's bottom edge sits above P% of the frame's height",
  "text-below": "P%: every text's top edge sits below P% of the frame's height",
  "text-margin": "N: every text keeps N px (at 1080 on the short side) from each edge",
  loudness: "L: integrated loudness within 1 LU of L LUFS (instead of -14)",
  "still-max": "S: nothing holds still longer than S seconds (instead of 3)",
}
const FILES = ["taste", "motion", "games", "sound", "ui"]
/** the taste file for an item's kind of work */
const KIND_FILE: Record<string, string> = { watch: "motion", look: "motion", play: "games", listen: "sound", read: "ui", artifact: "ui" }

/** Where a rule goes: everywhere when the model says so, sound when it's about sound, else the kind of work the
 *  newest correction was made on (the model's own pick of a file drifted to ui for captions on a video). */
export function fileFor(said: string | undefined, kind: string): string {
  if (said === "taste" || said === "sound") return said
  return KIND_FILE[kind] ?? (FILES.includes(said ?? "") ? said! : "taste")
}

export function ledger(): Correction[] {
  if (!existsSync(LEDGER())) return []
  return readFileSync(LEDGER(), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Correction)
}

function save(all: Correction[]) {
  writeFileSync(LEDGER(), all.map((c) => JSON.stringify(c)).join("\n") + "\n")
}

/** A check as the model wrote it, kept only when it's a form raea measures with a number: `text-above 62%`. */
export function validCheck(check: unknown): string | undefined {
  if (typeof check !== "string") return undefined
  const m = check.trim().match(/^([a-z-]+)\s+(-?\d+(?:\.\d+)?)\s*(%|s|px|lufs)?$/i)
  return m && m[1].toLowerCase() in FORMS ? `${m[1].toLowerCase()} ${m[2]}${m[3] ? (m[3] === "%" ? "%" : ` ${m[3]}`) : ""}` : undefined
}

/** What taste.propose reads: the forms a check can take, each taste file's sections, the fingerprint's axes and the open
 *  corrections, oldest first. */
export function proposeInput(open: Correction[], sections: Record<string, string[]>, axes: { name: string; words: string }[]): TasteProposeIn {
  const corrections = open.map(({ id, when, project, kind, item, by, said, verb, part }) => ({ id, when: when.slice(0, 10), project, kind, item, by, said, ...(verb ? { verb } : {}), ...(part ? { part } : {}) }))
  return { forms: FORMS, sections, axes, corrections }
}

/** taste.propose's answer as a proposal for the newest correction, or none: it must repeat at least one open correction,
 *  and its file, section, check and axis are held to what raea keeps. */
export function proposalOf(out: TasteProposeOut, open: Correction[], newest: Correction, axes: { name: string }[]): Proposal | undefined {
  if (!out.repeats || !out.line.trim() || !out.ask.trim()) return undefined
  const ids = new Set(open.map((x) => x.id))
  const of = out.of.filter((id) => ids.has(id))
  if (!of.includes(newest.id)) of.push(newest.id)
  if (of.length < 2) return undefined
  return {
    line: out.line.trim(),
    file: fileFor(out.file, newest.kind),
    section: /^[\w ,&'-]{2,40}$/.test(out.section.trim()) ? out.section.trim() : "Always",
    check: validCheck(out.check),
    ...(axes.some((a) => a.name === out.axis) ? { axis: out.axis } : {}),
    ask: out.ask.trim(),
    of,
  }
}

/** Records a correction and asks taste.propose whether it repeats an earlier one. */
export async function record(c: Omit<Correction, "id" | "when">): Promise<{ correction: Correction; proposal?: Proposal }> {
  mkdirSync(TASTE(), { recursive: true })
  const correction: Correction = { ...c, id: `c-${Date.now().toString(36)}`, when: new Date().toISOString() }
  appendFileSync(LEDGER(), JSON.stringify(correction) + "\n")
  const open = ledger().filter((x) => !x.settled)
  if (open.length < 2) return { correction }
  const axes = axesNow()
  const { out } = await ask(tasteProposeFn, proposeInput(open, await sections(), axes), { what: "The taste loop" })
  return { correction, proposal: proposalOf(out, open, correction, axes) }
}

/** The default fingerprint's axes and their first words (~/.raea/fingerprints/<default>/fingerprint.json), for a
 *  proposal to name the one that could hold its rule; none before a fingerprint is made. */
export function axesNow(home = process.env.RAEA_FINGERPRINTS ?? path.join(homedir(), ".raea/fingerprints")): { name: string; words: string }[] {
  try {
    const name = readFileSync(path.join(home, "default"), "utf8").trim()
    const fp = JSON.parse(readFileSync(path.join(home, name, "fingerprint.json"), "utf8")) as { axes?: { name: string; words?: string[] }[] }
    return (fp.axes ?? []).map((a) => ({ name: a.name, words: a.words?.[0] ?? "" }))
  } catch {
    return []
  }
}

/** A taste file as raea reads it (core/brief taste.rs). */
export interface TasteSpec {
  title: string
  note?: string | null
  for?: string | null
  kinds?: string[]
  sections: { heading: string; rules: { text: string; check?: { form: string; value: number } | null }[] }[]
}

const tasteFile = (f: string) => path.join(TASTE(), `${f}.ts`)

/** A taste file's data, checked by raea (`raea spec`); undefined when there's no file yet. */
export async function readTaste(file: string): Promise<TasteSpec | undefined> {
  if (!existsSync(file)) return undefined
  return JSON.parse(await run(process.env.RAEA_BIN ?? "raea", ["spec", file, "--as", "taste"])) as TasteSpec
}

/** Each taste file's section headings, so a rule goes under the topic it belongs to (none before the file is made). */
async function sections(read = readTaste): Promise<Record<string, string[]>> {
  const heads = await Promise.all(FILES.map((f) => read(tasteFile(f)).catch(() => undefined)))
  return Object.fromEntries(FILES.map((f, i) => [f, heads[i]?.sections.map((s) => s.heading) ?? []]))
}

/** A rule added at the end of its section, making the section when it's missing. */
export function addRule(t: TasteSpec, section: string, rule: TasteSpec["sections"][number]["rules"][number]): TasteSpec {
  const at = t.sections.findIndex((s) => s.heading.toLowerCase() === section.toLowerCase())
  const sections = at < 0 ? [...t.sections, { heading: section, rules: [rule] }] : t.sections.map((s, i) => (i === at ? { ...s, rules: [...s.rules, rule] } : s))
  return { ...t, sections }
}

/** A check as validCheck keeps it (`text-above 62%`), as the schema's { form, value }. */
export function checkOf(check: string | undefined): { form: string; value: number } | undefined {
  const m = check?.match(/^([a-z-]+) (-?\d+(?:\.\d+)?)/)
  return m ? { form: m[1], value: Number(m[2]) } : undefined
}

/** Corrections settled by id: accepted into a rule or declined, so they don't count again. */
export function settleIds(ids: string[], how: "accepted" | "declined" | undefined) {
  save(ledger().map((c) => (ids.includes(c.id) ? { ...c, settled: how } : c)))
}

/** The person's answer: accepted (in raea's words or their own) writes the rule and its check, with the
 *  corrections it came from (what the file keeps `about` it, rules-file.ts, so Fingerprint › Rules can teach the
 *  fingerprint those moments); declined settles the corrections so they don't propose again. Returns the file
 *  written, when one was. */
export async function settle(p: Proposal, accept: boolean, line = p.line, read = readTaste): Promise<{ file?: string; check?: string }> {
  settleIds(p.of, accept ? "accepted" : "declined")
  if (!accept) return {}
  const file = tasteFile(p.file)
  const check = validCheck(p.check)
  const now = (await read(file)) ?? { title: `Taste: ${p.file}`, sections: [] }
  const src = existsSync(file) ? readFileSync(file, "utf8") : ""
  const about = { ...aboutOf(src), [line]: { from: p.of, added: new Date().toISOString().slice(0, 10), kept: true, ...(p.axis ? { axis: p.axis } : {}) } }
  writeFileSync(file, rulesModule(addRule(now, p.section, { text: line, check: checkOf(check) }), about, headerOf(src)))
  console.log(`[taste] ${path.basename(file)}: ${line}${check ? ` (check: ${check})` : ""}`)
  return { file, check }
}
