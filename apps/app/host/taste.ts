// The taste loop on the feed's host (docs/craft-system.md, J): every correction the person makes, by note or by hand, is
// kept in ~/.raea/taste/corrections.jsonl. After each one the Director reads the open ones and says whether the newest
// repeats an earlier correction; if it does, it proposes one standing rule. Accepted, the rule joins a section of the
// person's taste (~/.raea/taste/<file>.ts, `export default taste({...})` from "raea/brief") and, where it's mechanical,
// carries a check that `raea check` measures.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { ask, run } from "./director.ts"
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
  /** the Director's question to the person */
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
const KIND_FILE: Record<string, string> = { watch: "motion", board: "motion", look: "motion", play: "games", listen: "sound", read: "ui", artifact: "ui" }

/** Where a rule goes: everywhere when the Director says so, sound when it's about sound, else the kind of work the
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

/** A check as the Director wrote it, kept only when it's a form raea measures with a number: `text-above 62%`. */
export function validCheck(check: unknown): string | undefined {
  if (typeof check !== "string") return undefined
  const m = check.trim().match(/^([a-z-]+)\s+(-?\d+(?:\.\d+)?)\s*(%|s|px|lufs)?$/i)
  return m && m[1].toLowerCase() in FORMS ? `${m[1].toLowerCase()} ${m[2]}${m[3] ? (m[3] === "%" ? "%" : ` ${m[3]}`) : ""}` : undefined
}

const PROPOSE = `You are the Director on raea, keeping the person's taste: standing corrections they've made across their work. Below are corrections they've made that no rule covers yet, oldest first; the last is the newest.

Decide whether the newest correction repeats an earlier one: the same kind of change asked for again (on another item, version or project, by note or by a hand edit), not merely the same topic. "Move the caption up" and a hand edit that dragged a caption up are the same; "slower" on a game and "less glow" are not.

If it repeats, propose one standing rule. Answer with JSON only:
{"repeats": true, "of": ["ids of every correction it covers, the newest included"], "line": "the rule as the person would say it, one plain sentence that holds for their future work, not tied to one item ("Captions sit well clear of the bottom of the frame.", not "The caption under the logo should be higher.")", "file": "motion|games|sound|ui|taste", "section": "one of that file's sections, listed below, or Always or Never", "check": "a mechanical check, or null", "axis": "the fingerprint axis, listed below, that names what the rule guards against, or null", "ask": "one or two plain sentences to the person: what you noticed (how many times, where) and the rule, ending with a question"}
Otherwise: {"repeats": false}

The axis is for a rule about something seen or heard at a moment that one of the person's fingerprint axes already names (a rule against clipping sound is "clip", against murky pictures "dark"); a rule about feel, story or layout has none ("axis": null).

The file is the kind of work the rule is about: motion for video and motion graphics (captions, titles, cuts, camera, pacing), games for games, sound for voice, music and mix, ui for app and tool interfaces, taste only for a rule about every kind of work.

A check is only for a rule a measurement can hold; it must be one of these forms with a number:
${Object.entries(FORMS)
  .map(([f, d]) => `- ${f} ${d}`)
  .join("\n")}
Take the value from what the corrections did, so the check would have caught the work as it was before the correction and passes it after: if a caption's bottom edge was moved from 63% to 49% of the frame's height, "text-above 55%"; if text was held 0.8 s and the person wanted it longer, "text-hold 1.5". Rules about feel, taste or content get no check ("check": null). Write in plain, specific words. Never invent a correction.`

/** Records a correction and asks the Director whether it repeats an earlier one. */
export async function record(c: Omit<Correction, "id" | "when">): Promise<{ correction: Correction; proposal?: Proposal }> {
  mkdirSync(TASTE(), { recursive: true })
  const correction: Correction = { ...c, id: `c-${Date.now().toString(36)}`, when: new Date().toISOString() }
  appendFileSync(LEDGER(), JSON.stringify(correction) + "\n")
  const open = ledger().filter((x) => !x.settled)
  if (open.length < 2) return { correction }
  const list = open.map((x) => `- ${x.id} · ${x.when.slice(0, 10)} · ${x.project} · ${x.kind} ${x.item} · by ${x.by}${x.verb ? ` (${x.verb})` : ""}${x.part ? ` on ${x.part}` : ""}: ${x.said}`).join("\n")
  const axes = axesNow()
  const out = (await ask(PROPOSE, "", `The taste files and their sections:\n${await sections()}\n\nThe fingerprint's axes:\n${axes.map((a) => `- ${a.name}: ${a.words}`).join("\n") || "(none)"}\n\nOpen corrections:\n${list}`, "taste: does it repeat?")) as Partial<Proposal> & { repeats?: boolean }
  if (!out.repeats || !out.line || !out.ask) return { correction }
  const ids = new Set(open.map((x) => x.id))
  const of = (out.of ?? []).filter((id) => ids.has(id))
  if (!of.includes(correction.id)) of.push(correction.id)
  if (of.length < 2) return { correction }
  return {
    correction,
    proposal: {
      line: out.line.trim(),
      file: fileFor(out.file, correction.kind),
      section: typeof out.section === "string" && /^[\w ,&'-]{2,40}$/.test(out.section.trim()) ? out.section.trim() : "Always",
      check: validCheck(out.check),
      ...(typeof out.axis === "string" && axes.some((a) => a.name === out.axis) ? { axis: out.axis } : {}),
      ask: out.ask.trim(),
      of,
    },
  }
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

/** Each taste file's sections, so a rule goes under the topic it belongs to. */
async function sections(read = readTaste): Promise<string> {
  const heads = await Promise.all(FILES.map((f) => read(tasteFile(f)).catch(() => undefined)))
  return FILES.map((f, i) => `- ${f}: ${heads[i]?.sections.map((s) => s.heading).join(", ") || "(none yet)"}`).join("\n")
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

/** The person's answer: accepted (in the Director's words or their own) writes the rule and its check, with the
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
