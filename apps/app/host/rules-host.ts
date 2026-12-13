// POST /host/rules (server.ts): Fingerprint › Rules on the host. `list` is every rules file on this computer (rules.ts) with
// what waits on the person (rules-asks.ts); the rest change one rule, a correction, or the fingerprint (rules-train.ts),
// each naming the rule by its file, section and words, so a file changed on disk since the page read it refuses
// rather than changing the wrong rule. `context` is the section agents read (rules-context.ts) and `uses` what agents
// have done with the fingerprint so far (fingerprint-uses.ts).
import path from "node:path"
import { fingerprint, type Judge } from "./fingerprint.ts"
import { uses } from "./fingerprint-uses.ts"
import { existingProjectDir } from "./projects.ts"
import { addOwn, type Own } from "./rules-add.ts"
import { dismiss, openAsks, projectIndex, promote, type Promote, watched } from "./rules-asks.ts"
import { rulesContext } from "./rules-context.ts"
import { dropRule, editRule, putRule, type RuleChange } from "./rules-file.ts"
import { applying, change, type Place, places, readRules, rulesOf, YOURS, yoursFile } from "./rules.ts"
import { axesOf, makeAxis, teach } from "./rules-train.ts"
import { checkOf, ledger, validCheck } from "./taste.ts"
import { root, slug } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"

export interface RulesAsk {
  op: string
  file?: string
  section?: string
  text?: string
  /** a change: its words, section, when, script, axis or kept; a check as the page writes it ("text-hold 1.5"), or
   *  null to take it off; or, for a move, the file it goes to */
  to?: Omit<RuleChange, "check"> & { check?: string | null; file?: string }
  axis?: string | null
  correction?: string
  back?: boolean
  workspace?: string
  project?: string
  fp?: string
  name?: string
  words?: string
  modality?: "picture" | "sound" | "change"
}

/** The place a page names by its file: one this computer's tree lists, or one of the person's kind files not made yet. */
async function placeOf(file: string | undefined): Promise<Place> {
  if (!file) throw new Error("Which rules file?")
  const known = (await places()).find((p) => path.resolve(p.file) === path.resolve(file))
  if (known) return known
  const kind = YOURS.find((k) => path.resolve(yoursFile(k)) === path.resolve(file))
  if (kind) return { level: "yours", file: yoursFile(kind), kind, place: "Yours" }
  throw new Error("That isn't one of your rules files.")
}

const need = (b: RulesAsk) => {
  if (!b.section || !b.text) throw new Error("Which rule: its section and words.")
  return { section: b.section, text: b.text }
}

async function context(b: RulesAsk): Promise<string> {
  const ws = b.workspace && slug(b.workspace) ? path.join(await root(), slug(b.workspace)) : null
  const dir = b.project && !b.project.startsWith("ws-") ? await existingProjectDir(b.workspace, b.project) : null
  const files = await Promise.all((await applying(ws, dir, b.workspace, b.project)).map((p) => rulesOf(p)))
  const judge = (await fingerprint({ op: "which", workspace: b.workspace, project: b.project }).catch(() => null)) as Judge | null
  return rulesContext(files, judge)
}

export async function rulesHost(b: RulesAsk): Promise<unknown> {
  switch (b.op) {
    case "list": {
      const [files, index] = await Promise.all([places().then((ps) => Promise.all(ps.map((p) => rulesOf(p)))), projectIndex()])
      const w = watched(index)
      return { files, asks: openAsks(index), open: w.open, oneOffs: w.oneOffs }
    }
    case "edit": {
      const r = need(b)
      const p = await placeOf(b.file)
      const { check, file: _, ...rest } = b.to ?? {}
      const measured = check ? checkOf(validCheck(check)) : undefined
      if (check && !measured) throw new Error(`raea can't measure “${check}”.`)
      const to: RuleChange = { ...rest, ...(check !== undefined ? { check: measured ?? null } : {}) }
      await change(p, (spec, about) => editRule(spec, about, r.section, r.text, to), `rule changed: ${to.text ?? r.text}`)
      return { ok: true }
    }
    case "keep": {
      const r = need(b)
      await change(await placeOf(b.file), (spec, about) => editRule(spec, about, r.section, r.text, { kept: true }), `rule kept: ${r.text}`)
      return { ok: true }
    }
    case "link": {
      const r = need(b)
      await change(await placeOf(b.file), (spec, about) => editRule(spec, about, r.section, r.text, { axis: b.axis ?? null }), `rule ${b.axis ? `held by the fingerprint's ${b.axis}` : "unlinked"}: ${r.text}`)
      return { ok: true }
    }
    case "drop": {
      const r = need(b)
      await change(await placeOf(b.file), (spec, about) => dropRule(spec, about, r.section, r.text), `rule dropped: ${r.text}`)
      return { ok: true }
    }
    case "move": {
      const r = need(b)
      const from = await placeOf(b.file)
      const to = await placeOf(b.to?.file)
      if (path.resolve(from.file) === path.resolve(to.file)) throw new Error("It's already there.")
      const had = await readRules(from.file)
      if (!had) throw new Error("That file isn't there any more.")
      const out = dropRule(had.spec, had.about, r.section, r.text)
      const section = b.to?.section?.trim() || r.section
      // written where it goes first, so a refusal there leaves it where it was
      await change(to, (spec, about) => {
        if (spec.sections.some((s) => s.rules.some((x) => x.text === r.text))) throw new Error(`There's already a rule “${r.text}” there.`)
        return { spec: putRule(spec, section, out.rule), about: { ...about, [r.text]: { ...out.kept, kept: true } } }
      }, `rule moved in: ${r.text}`)
      await change(from, () => ({ spec: out.spec, about: out.about }), `rule moved to ${to.place}: ${r.text}`)
      return { ok: true }
    }
    case "add":
      return addOwn(b as unknown as Own)
    case "promote":
      return promote(b as unknown as Promote)
    case "dismiss":
      if (!b.correction) throw new Error("Which note?")
      return dismiss(b.correction, b.back)
    case "teach": {
      const r = need(b)
      const p = await placeOf(b.file)
      const had = await readRules(p.file)
      const a = had?.about[r.text]
      if (!a?.axis) throw new Error("Link it to an axis first.")
      const from = new Set(a.from ?? [])
      const corrections = ledger().filter((c) => from.has(c.id))
      if (!corrections.length) throw new Error(osWords("It wasn't made from notes on this Mac, so there are no moments to teach."))
      return teach(corrections, await projectIndex(), a.axis, r.text)
    }
    case "axis": {
      const r = need(b)
      if (!b.fp || !b.name || !b.words || !b.modality) throw new Error("An axis needs its fingerprint, a name, its words and what it judges.")
      const made = makeAxis({ fp: b.fp, name: b.name, words: b.words, modality: b.modality })
      await change(await placeOf(b.file), (spec, about) => editRule(spec, about, r.section, r.text, { axis: made.axis }), `rule held by the fingerprint's new ${made.axis}`)
      return made
    }
    case "axes":
      return b.fp ? axesOf(b.fp) : []
    case "context":
      return context(b)
    case "uses":
      return uses()
  }
  throw new Error(`no rules op ${b.op}`)
}
