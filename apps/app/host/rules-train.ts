// How a rule trains the fingerprint (Shane 11-16: "see where/how they can be
// trained into the models"). A rule linked to an axis can teach that axis the moments it came from: each correction
// that made it, when it was a note pinned to a moment on a picture or a sound, is one `raea fingerprint teach` label,
// bad at that moment (and in the box the note's mark drew). A hand edit can't teach this way: it needs the before and
// after files (FP6b). A rule about something seen or heard that no axis names can become one: its words go into the
// fingerprint's fingerprint.ts, where raea scores them from the next run and learns from what's taught.
import { execFile } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { mediaFile } from "./media-file.ts"
import type { ProjectRef } from "./rules-asks.ts"
import type { Correction } from "./taste.ts"
import { osWords } from "../src/lib/machine.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const HOME = () => process.env.RAEA_FINGERPRINTS ?? path.join(homedir(), ".raea/fingerprints")

/** A note's moments as the feed writes them: "[0:30.1 · 59%, 71%]" (a time, and where the pin was) or "[0:30.1]". */
export function momentsOf(said: string): { at: number; pin?: [number, number] }[] {
  return [...said.matchAll(/\[(\d+):(\d\d(?:\.\d+)?)(?:\s*·\s*(\d+(?:\.\d+)?)%,\s*(\d+(?:\.\d+)?)%)?\]/g)].map((m) => ({
    at: Number(m[1]) * 60 + Number(m[2]),
    ...(m[3] ? { pin: [Number(m[3]) / 100, Number(m[4]) / 100] as [number, number] } : {}),
  }))
}

type Mark = { kind: string; points: [number, number][]; t?: number; on?: string }
/** a note or a comment, its marks on its pin (model/types.ts Pin) */
type ItemNote = { text?: string; marks?: Mark[]; pin?: { marks?: Mark[] } }
export interface ItemOnDisk {
  id: string
  type: string
  /** what it plays, by its path under the media folder (model/types.ts Media) */
  media?: { path: string }[]
  notes?: ItemNote[]
  comments?: ItemNote[]
}

const box = (m: Mark): string => {
  const xs = m.points.map((p) => p[0])
  const ys = m.points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => v.toFixed(3)).join(",")
}

export type TeachPlan = { args: string[] } | { skip: string }

/** The `raea fingerprint teach` runs one correction gives an axis: one per moment its note pinned, bad there, in the
 *  box its mark drew when it drew one; or why it can't teach. Pure: tested in rules-train.test.ts. */
export function teachPlan(c: Correction, item: ItemOnDisk | undefined, file: string | undefined, axis: string, words: string): TeachPlan[] {
  if (c.by === "edit") return [{ skip: "a hand edit: teaching it needs the before and after files" }]
  if (!item || !file) return [{ skip: osWords("its item or its media isn't on this Mac any more") }]
  if (!["watch", "listen", "look"].includes(item.type)) return [{ skip: `a ${item.type} item has no moment to teach` }]
  const moments = momentsOf(c.said)
  if (!moments.length) return [{ skip: "the note isn't pinned to a moment" }]
  const notes = [...(item.notes ?? []), ...(item.comments ?? [])]
  return moments.map(({ at }) => {
    // a box drawn on the frame at that moment (not one on the sound's spectrogram, whose points are time and pitch)
    const mark = notes.flatMap((n) => [...(n.marks ?? []), ...(n.pin?.marks ?? [])]).find((m) => m.on !== "sound" && m.t !== undefined && Math.abs(m.t - at) < 0.05 && m.points.length > 1)
    return { args: ["fingerprint", "teach", file, "--axis", axis, "--at", at.toFixed(2), "--bad", ...(mark ? ["--box", box(mark)] : []), "--words", words, "--project", c.project] }
  })
}

/** An item as its project's feed keeps it, and the media file it plays. */
export function itemOnDisk(p: ProjectRef | undefined, id: string): { item?: ItemOnDisk; file?: string } {
  if (!p) return {}
  const f = path.join(p.dir, ".raea/feed", `${id}.json`)
  if (!existsSync(f)) return {}
  try {
    const item = JSON.parse(readFileSync(f, "utf8")) as ItemOnDisk
    const at = Array.isArray(item.media) ? item.media[0]?.path : undefined
    let file: string | undefined
    try {
      file = at ? mediaFile(at) : undefined
    } catch {
      // its render was cleared away (the media folder keeps what the feed still shows)
    }
    return { item, file }
  } catch {
    return {}
  }
}

const raea = (args: string[]): Promise<string> =>
  new Promise((ok, no) =>
    execFile(RAEA(), args, { timeout: 180_000, maxBuffer: 4 << 20 }, (e, out, err) => {
      if (!e) return ok(String(out).trim().split("\n").pop() ?? "")
      const said = `${out}\n${err}`.split("\n").map((l) => l.trim()).find((l) => /^(REFUSED|error|raea fingerprint)/.test(l))
      no(new Error((said ?? (e as Error).message).replace(/^REFUSED\s+/, "")))
    }),
  )

export interface Taught {
  taught: number
  skipped: { correction: string; why: string }[]
  /** raea's last line from each label */
  said: string[]
}

/** Teaches an axis every moment a rule's corrections pinned (the person confirmed them by keeping the rule, so this
 *  is the person's label, not a reading of their notes: FP5b's check is for readings). */
export async function teach(corrections: Correction[], index: Map<string, ProjectRef>, axis: string, words: string, run = raea): Promise<Taught> {
  const out: Taught = { taught: 0, skipped: [], said: [] }
  for (const c of corrections) {
    const { item, file } = itemOnDisk(index.get(c.project), c.item)
    for (const p of teachPlan(c, item, file, axis, words)) {
      if ("skip" in p) {
        out.skipped.push({ correction: c.id, why: p.skip })
        continue
      }
      try {
        out.said.push(await run(p.args))
        out.taught++
      } catch (e) {
        out.skipped.push({ correction: c.id, why: (e as Error).message })
      }
    }
  }
  return out
}

export interface NewAxis {
  /** the fingerprint it joins */
  fp: string
  name: string
  /** what the defect looks or sounds like, in words: "a caption covering the action" */
  words: string
  modality: "picture" | "sound" | "change"
}

const AXIS_NAME = /^[a-z][a-z0-9 -]{1,30}$/

/** A fingerprint.ts with one more axis, judged from its words: its own group, "your rules", so it reads apart from
 *  raea's. Refuses a name already there, and a file that isn't the plain data raea writes. */
export function withAxis(src: string, a: NewAxis): string {
  const m = /export default fingerprint\(([\s\S]*)\);?\s*$/.exec(src)
  if (!m) throw new Error("fingerprint.ts isn't the plain data raea writes: add the axis there by hand, or ask an agent to.")
  let fp: { axes?: { name: string }[] }
  try {
    fp = JSON.parse(m[1]) as typeof fp
  } catch {
    throw new Error("fingerprint.ts isn't the plain data raea writes: add the axis there by hand, or ask an agent to.")
  }
  const name = a.name.trim().toLowerCase()
  if (!AXIS_NAME.test(name)) throw new Error("An axis's name is a word or two in lowercase, like “caption cover”.")
  if (fp.axes?.some((x) => x.name === name)) throw new Error(`The fingerprint already has an axis ${name}.`)
  const words = a.words.trim()
  if (words.length < 6) throw new Error("Say what it looks or sounds like when it's wrong, in a few words.")
  const axis = { name, words: [words], modality: a.modality, scope: "moment", polarity: "bad", word_head: true, group: "your rules" }
  const next = { ...fp, axes: [...(fp.axes ?? []), axis] }
  return `${src.slice(0, m.index)}export default fingerprint(${JSON.stringify(next, null, 2)});\n`
}

/** Writes a new axis into one of the person's fingerprints. */
export function makeAxis(a: NewAxis): { fp: string; axis: string } {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(a.fp)) throw new Error(`No fingerprint called ${a.fp}.`)
  const file = path.join(HOME(), a.fp, "fingerprint.ts")
  if (!existsSync(file)) throw new Error(`No fingerprint called ${a.fp}.`)
  writeFileSync(file, withAxis(readFileSync(file, "utf8"), a))
  return { fp: a.fp, axis: a.name.trim().toLowerCase() }
}

/** The axes a fingerprint names in its fingerprint.ts (with any not yet embedded) and its report. */
export function axesOf(fp: string): string[] {
  const names = new Set<string>()
  for (const f of ["fingerprint.json", "fingerprint.ts"]) {
    try {
      const src = readFileSync(path.join(HOME(), fp, f), "utf8")
      for (const m of src.matchAll(/"name":\s*"([^"]+)"/g)) names.add(m[1])
    } catch {}
  }
  names.delete(fp)
  return [...names]
}
