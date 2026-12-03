// A goal (docs/goal.feature): one step of the work, `goal` on brief.ts, one or several in order (a workflow inline, or
// a workflow() module the brief imports). cut, shot, kit, scene, playable and rules are presets of it, each turning its kind's
// packs on; any goal carries `rules` (commands, files, words a critic judges) and an `aim`; `packs` switches any of
// raea's by name and `checks` adds the project's own (raea/check `check()`s, imported into brief.ts). `name`, `step`
// and `after` place it in a workflow. Pure: brief.ts imports this, and `raea spec` reads brief.ts with no Node.
//
//   import { brief, cut, rules } from "raea/brief"
//   import clearOfButtons from "./checks/clear.ts"
//   export default brief({ title: "Dutch", goal: [
//     cut({ name: "cut", step: "edit", cut: {...}, packs: { surprise: true }, checks: [clearOfButtons] }),
//     rules({ name: "deliver", after: ["cut"], aim: "each size uploaded", rules: [{ id: "sizes", file: "out/dutch_4x5.mp4" }] }),
//   ] })
import type { Check, Moment } from "raea/check"
import type { Goal as Data, GoalKind } from "raea/brief.gen"

export type { Moment }
/** a goal: one of brief.ts's `goal`, with its own checks as functions (Rust reads only their declarations) */
export type Contract = Omit<Data, "checks"> & { checks?: Check[] }
/** brief.ts's `goal`: one, or several in order */
export type Goals = Contract | Contract[]
/** a shared workflow: its steps, each a goal; a brief imports it as its `goal`, or as the goals one step of it holds */
export interface Workflow {
  name: string
  steps: Contract[]
}

/** raea's packs by name (packs/index.ts): what each holds a job to */
export const PACKS = {
  words: "every word a cut's lines say is heard whole in its export, none faded under a crossfade",
  captions: "every caption on screen says exactly what's heard there: nothing added or changed, no words dropped from a captioned line",
  voice: "the dialogue on top of the mix (10 dB over what's under it) and every line as loud as the others, measured on the export",
  hook: "the hook opens on words and picture together: no dead air before the first word",
  airgaps: "no air between words: gaps tightened in the hook's first 3 s, no long pause after (tighten() cuts between words only)",
  reading: "every block of text that isn't a caption is up long enough to read (half a second, then 3 words a second), or is plainly texture",
  sound: "edit points in the pauses, every line within 6 dB of the others, every effect heard",
  frames: "no face cut by the frame or a split screen's seam, no text too small to read",
  montage: "each cut's pace kept to its beats, and eye trace, screen direction and tone kept across its cuts",
  place: "no text over a face, hands or what the shot is about where a clear place of its size exists",
  seen: "its contact sheet and its frames at full size looked at since its last render, and what was seen, how it looks and what would change said",
  surprise: "one earned surprise, named with its moment in seconds",
  naming: "files named client_concept_variant_v#_size",
  sizes: "one size first: no other size before the first is approved",
  quotes: "every rule quotes the brief's own words",
  count: "as many cuts as the brief asks for, or a person's answer saying why not",
  open: "every open item answered by a person",
  say: "every phrase the brief says each cut says, heard or shown; one cut enough where it says so",
  never: "no banned phrase heard or shown",
  cta: "each cut ends on the CTA",
  shape: "each cut in its format and length",
  run: "each command rule exits 0",
  says: "each `says` rule found true by a fresh critic after the work's last change",
  deliverables: "every deliverable exists",
  critic: "the critic's rounds: a pass newer than the work, its blocking defects fixed or answered",
  record: "every composition the plan names rendered or checked clean since it last changed",
  notes: "NOTES.md, with what the skill got wrong",
  floor: "no clipped text, low contrast, freeze, flash or loudness out of range",
  stills: "a composition's stills as it's saved: no clipped or cramped text, nothing out of the safe areas",
  playable: "each network's page under 5 MB, in the orientations asked for, exported since the game last changed",
} as const
export type PackName = keyof typeof PACKS

/** each kind's packs, on unless the brief switches them off (surprise is on only where a brief turns it on) */
export const DEFAULTS: Record<GoalKind | "floor", PackName[]> = {
  cut: ["words", "captions", "voice", "reading", "hook", "airgaps", "sound", "frames", "montage", "place", "floor", "stills", "seen", "naming", "sizes", "quotes", "count", "open", "say", "never", "cta", "shape"],
  rules: ["deliverables", "stills"],
  scene: ["deliverables", "record", "critic", "notes", "stills"],
  kit: ["deliverables", "record", "critic", "notes", "stills"],
  shot: ["deliverables", "record", "critic", "notes", "stills"],
  playable: ["deliverables", "playable", "stills"],
  // a project with no `goal`: what any made video is held to, and any composition as it's saved
  floor: ["frames", "captions", "voice", "reading", "hook", "airgaps", "floor", "seen", "stills"],
}

/** a `says` rule: what a fresh critic must find true of the work (`raea goal judge`) */
export type Said = { id: string; says: string }

/** every `says` rule a goal is held to: its own, then a cut goal's beats (MK48), each judged on its cut as a viewer sees
 *  it, shots in sequence: what a shot means comes from its neighbours (Kuleshov), so a beat is read in the cut, never
 *  shot by shot. Murch puts emotion (51%) and story (23%) above all a cut's other reasons; no measure finds them */
export function saysOf(g: Contract | null): Said[] {
  const own = (g?.rules ?? []).flatMap((r) => (r.says ? [{ id: r.id, says: r.says }] : []))
  const c = g?.kind === "cut" ? g.cut : undefined
  const beats = (c?.cuts ?? []).flatMap((p) => {
    const formats = p.formats?.length ? p.formats : (c?.formats ?? [])
    const file = formats.length ? `out/cuts/${p.id}_${formats[0].replace(":", "x")}.mp4` : `cut ${p.id}`
    const bs = p.beats ?? []
    return bs.map((b, i) => {
      const until = bs[i + 1] ? `${bs[i + 1].at} s` : "its end"
      return { id: `beat_${p.id}_${i + 1}`, says: `In ${file}, from ${b.at} s to ${until}, watched in sequence as cut (a shot reads by its neighbours), the viewer feels ${b.feel}${b.story ? `, and by its end understands ${b.story}` : ""}` }
    })
  })
  return [...own, ...beats]
}

/** the packs that hold a goal: its kind's, its rules' (any goal with rules is held to them), then its switches */
export function packsOf(c: Contract | null): PackName[] {
  const on = new Set<PackName>(DEFAULTS[c?.kind ?? "floor"])
  if (c?.rules?.some((r) => r.run)) on.add("run")
  if (saysOf(c).length) on.add("says")
  for (const [k, v] of Object.entries(c?.packs ?? {})) {
    if (!(k in PACKS)) continue
    if (v) on.add(k as PackName)
    else on.delete(k as PackName)
  }
  return [...on]
}

/** what the packs that need it can't run without, said by doctor: a name `packs` gives that raea hasn't */
export function unknownPacks(c: Contract): string[] {
  return Object.keys(c.packs ?? {}).filter((k) => !(k in PACKS))
}

type Kindless = Omit<Contract, "kind">
/** a goal as written */
export const goal = (m: Contract): Contract => m
/** a scene: a dressed, lit place from references or a brief */
export const scene = (m: Kindless): Contract => ({ kind: "scene", ...m })
/** a kit: a set of props that belong together, from style references */
export const kit = (m: Kindless): Contract => ({ kind: "kit", ...m })
/** shots: stills or camera moves of a built scene */
export const shot = (m: Kindless): Contract => ({ kind: "shot", ...m })
/** cuts of footage from a client's brief: the brief as rules (`cut: {...}`) */
export const cut = (m: Kindless): Contract => ({ kind: "cut", ...m })
/** a game exported as a playable ad: `playable({ aim, playable: { game: "playable.tsx" } })`, both orientations and
 *  every network unless it names them (docs/playables.feature PA19) */
export const playable = (m: Kindless): Contract => ({ kind: "playable", ...m })
/** any other work, held only to its rules: `rules({ aim: "the person's words", rules: [...] })` */
export const rules = (m: Kindless): Contract => ({ kind: "rules", ...m })
/** a shared workflow: its steps in order, each a goal (`after` orders them past it) */
export const workflow = (w: Workflow): Workflow => w

/** brief.ts's `goal` (or a workflow's steps) as a list, in order */
export const goalsOf = (g: Goals | Workflow | null | undefined): Contract[] => (!g ? [] : Array.isArray(g) ? g : "steps" in g ? g.steps : [g])
/** a goal's name: its own, else its kind's */
export const nameOf = (c: Contract) => c.name ?? c.kind

/** the moments a check runs at: its own, else done alone */
export const momentsOf = (c: Check): Moment[] => c.at ?? ["done"]
