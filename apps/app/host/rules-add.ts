// A rule the person sets by hand in Fingerprint › Rules (Shane 11-16: "we should be able to set some kind of unique
// type of styles here"): in their words, with when it applies (the "if this") and a check when raea can measure it, in
// their own taste (all their work, or one kind of it), the workspace's house rules, or one project's own. It's theirs,
// so it holds at once and waits on no one. Tested in rules-add.test.ts.
import { existsSync } from "node:fs"
import path from "node:path"
import { existingProjectDir } from "./projects.ts"
import { applying, change, type Level, type Place, raeaReader, type Reader, today, YOURS, yoursFile } from "./rules.ts"
import { putRule } from "./rules-file.ts"
import { checkOf, validCheck } from "./taste.ts"
import { root, slug } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"

export interface Own {
  text?: string
  when?: string
  /** a check raea measures, as FORM VALUE ("text-hold 1.5") */
  check?: string
  section?: string
  level?: Level
  /** yours: the file (taste for all their work, or motion, games, sound, ui) */
  kind?: string
  workspace?: string
  project?: string
}

/** Where a rule of the person's goes: one of their own files, or a workspace's or project's (made when it isn't there). */
export async function ownPlace(b: Own): Promise<Place> {
  if (b.level === "yours" || !b.level) {
    const kind = (YOURS as readonly string[]).includes(b.kind ?? "") ? b.kind! : "taste"
    return { level: "yours", file: yoursFile(kind), kind, place: "Yours" }
  }
  const at = b.workspace && slug(b.workspace) ? path.join(await root(), slug(b.workspace)) : null
  const ws = at && existsSync(path.join(at, ".raea/workspace")) ? at : null
  if (!ws) throw new Error(osWords("That workspace isn't on this Mac."))
  const dir = b.level === "project" && b.project && !b.project.startsWith("ws-") ? await existingProjectDir(b.workspace, b.project) : null
  if (b.level === "project" && !dir) throw new Error(osWords("That project isn't on this Mac."))
  const [p] = (await applying(ws, dir, b.workspace, b.project)).filter((x) => x.level === b.level)
  if (!p) throw new Error("There's no rules file for that here.")
  return p
}

/** The rule written where the person put it. */
export async function addOwn(b: Own, reader: Reader = raeaReader): Promise<{ file: string; place: string }> {
  const text = b.text?.trim().replace(/\s+/g, " ")
  if (!text) throw new Error("Say the rule in a sentence.")
  if (text.length > 300) throw new Error("A rule is one sentence; this is over 300 characters.")
  const said = b.check?.trim()
  const check = said ? validCheck(said) : undefined
  if (said && !check) throw new Error(`raea can't measure “${said}”. Leave Measured empty, or use a form like text-hold 1.5.`)
  const place = await ownPlace(b)
  const section = b.section?.trim() || "Always"
  const when = b.when?.trim()
  await change(
    place,
    (spec, about) => {
      if (spec.sections.some((s) => s.rules.some((r) => r.text === text))) throw new Error(`There's already a rule “${text}” there.`)
      return { spec: putRule(spec, section, { text, check: checkOf(check) }), about: { ...about, [text]: { added: today(), kept: true, ...(when ? { when } : {}) } } }
    },
    `rule: ${text}`,
    reader,
  )
  return { file: place.file, place: place.place }
}
