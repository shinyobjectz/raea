// What waits on the person in Fingerprint › Rules (Shane 11-16: "where i can review all the styles or notes that raea
// asks for to say should i make this a note for later"): the Director's "A standing rule?" cards no one has answered,
// in every project's feed (<project>/.raea/feed/i-taste-*.json), and the corrections it is still watching for a
// repeat (~/.raea/taste/corrections.jsonl, host/taste.ts), each of which the person can make a rule now or let go.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { show, titleOf } from "./projects.ts"
import { applying, change, type Level, type Place, type Reader, raeaReader, today, yoursFile } from "./rules.ts"
import { putRule } from "./rules-file.ts"
import { checkOf, type Correction, fileFor, ledger, settleIds, validCheck } from "./taste.ts"
import { root } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"

export interface ProjectRef {
  workspace: string
  ws: string
  dir: string
  title: string
}

/** Every project on this computer by its id: its workspace, folders and title. */
export async function projectIndex(): Promise<Map<string, ProjectRef>> {
  const base = await root()
  const out = new Map<string, ProjectRef>()
  if (!existsSync(base)) return out
  for (const w of readdirSync(base).sort()) {
    const ws = path.join(base, w)
    if (!existsSync(path.join(ws, ".raea/workspace"))) continue
    const s = await show(ws).catch(() => null)
    for (const p of s?.projects ?? []) if (!out.has(p.name)) out.set(p.name, { workspace: s!.name, ws, dir: path.join(ws, p.path), title: titleOf(path.join(ws, p.path)) ?? p.name })
  }
  return out
}

export interface OpenAsk {
  item: string
  project: string
  title: string
  /** the Director's words to the person */
  ask: string
  line: string
  file: string
  when: string
}

/** The "A standing rule?" cards still unanswered in every project's feed, newest first. */
export function openAsks(index: Map<string, ProjectRef>): OpenAsk[] {
  const out: OpenAsk[] = []
  for (const [id, p] of index) {
    const feed = path.join(p.dir, ".raea/feed")
    if (!existsSync(feed)) continue
    for (const f of readdirSync(feed).filter((f) => f.startsWith("i-taste-") && f.endsWith(".json"))) {
      try {
        const it = JSON.parse(readFileSync(path.join(feed, f), "utf8")) as { id: string; status?: string; when?: string; notes?: { text?: string }[]; taste?: { line: string; file: string } }
        if (it.status === "done" || !it.taste) continue
        out.push({ item: it.id, project: id, title: p.title, ask: it.notes?.[0]?.text ?? "", line: it.taste.line, file: it.taste.file, when: it.when ?? "" })
      } catch {
        // a card mid-write is read next time
      }
    }
  }
  return out.sort((a, b) => b.when.localeCompare(a.when))
}

export interface Watched extends Correction {
  /** the project's title, when this computer has it */
  title?: string
}

/** The corrections no rule covers yet, newest first, and the ones the person let go as one-offs. */
export function watched(index: Map<string, ProjectRef>): { open: Watched[]; oneOffs: Watched[] } {
  const all = ledger()
    .map((c) => ({ ...c, title: index.get(c.project)?.title }))
    .sort((a, b) => b.when.localeCompare(a.when))
  return { open: all.filter((c) => !c.settled), oneOffs: all.filter((c) => c.settled === "declined") }
}

export interface Promote {
  correction: string
  text: string
  level: Level
  /** yours: the kind file (taste, motion, games, sound, ui); by the correction's kind of work when left out */
  kind?: string
  section?: string
  when?: string
  check?: string
}

/** A correction made a rule now, in the person's words, where they put it; the correction settles into it. */
export async function promote(b: Promote, reader: Reader = raeaReader): Promise<{ file: string; place: string }> {
  const c = ledger().find((x) => x.id === b.correction)
  if (!c) throw new Error("That note isn't in the log any more.")
  const text = b.text?.trim()
  if (!text) throw new Error("Say the rule in a sentence.")
  if (b.check && !validCheck(b.check)) throw new Error(`raea can't measure “${b.check}”.`)
  const index = await projectIndex()
  const p = index.get(c.project)
  let place: Place
  if (b.level === "yours") place = { level: "yours", file: yoursFile(b.kind ?? fileFor(undefined, c.kind)), kind: b.kind ?? fileFor(undefined, c.kind), place: "Yours" }
  else {
    if (!p) throw new Error(osWords(`The project ${c.project} isn't on this Mac.`))
    const [near] = (await applying(p.ws, b.level === "project" ? p.dir : null, p.workspace, c.project)).filter((x) => x.level === b.level)
    place = near
  }
  const section = b.section?.trim() || "Always"
  const check = checkOf(validCheck(b.check))
  await change(
    place,
    (spec, about) => {
      if (spec.sections.some((s) => s.rules.some((r) => r.text === text))) throw new Error(`There's already a rule “${text}” there.`)
      return { spec: putRule(spec, section, { text, check }), about: { ...about, [text]: { from: [c.id], added: today(), kept: true, ...(b.when?.trim() ? { when: b.when.trim() } : {}) } } }
    },
    `rule: ${text}`,
    reader,
  )
  settleIds([c.id], "accepted")
  return { file: place.file, place: place.place }
}

/** A correction let go as a one-off (it won't be proposed again), or watched again. */
export function dismiss(correction: string, back = false): { ok: true } {
  if (!ledger().some((x) => x.id === correction)) throw new Error("That note isn't in the log any more.")
  settleIds([correction], back ? undefined : "declined")
  return { ok: true }
}
