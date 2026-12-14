// A goal (docs/goal.feature): one step of the work, `goal` on brief.ts, one or several in order (a workflow inline, or
// a workflow() module the brief imports). cut, shot, kit, scene, playable and rules are presets of it, each turning its kind's
// packs on; any goal carries `rules` (commands, files, and words nothing checks) and an `aim`; `packs` switches any of
// raea's by name and `checks` adds the project's own (raea/check `check()`s, imported into brief.ts). `name`, `step`
// and `after` place it in a workflow. Pure: brief.ts imports this, and `raea spec` reads brief.ts with no Node.
//
//   import { brief, cut, rules } from "raea/brief"
//   import clearOfButtons from "./checks/clear.ts"
//   export default brief({ title: "client D", goal: [
//     cut({ name: "cut", step: "edit", cut: {...}, packs: { place: false }, checks: [clearOfButtons] }),
//     rules({ name: "deliver", after: ["cut"], aim: "each size uploaded", rules: [{ id: "sizes", file: "out/acme_4x5.mp4" }] }),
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
  airgaps: "no dead air between words: tight in the hook's first 3 s, no quiet pause over 0.7 s after it, no hard audio jump at a join",
  reading: "every block of text that isn't a caption is up long enough to read (half a second, then 3 words a second), or is plainly texture",
  sound: "edit points in the pauses, every line within 6 dB of the others, every effect heard",
  frames: "no face cut by the frame or a split screen's seam, no text too small to read",
  place: "no text over a face, hands or what the shot is about where a clear place of its size exists",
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
  deliverables: "every deliverable exists",
  floor: "no clipped text, text in the app's buttons, low contrast, freeze, flash or loudness out of range",
  render: "nothing the render's own end checks found: a missing font, clipping, a part out of place or under its detail, light that jumps",
  playable: "each network's page under 5 MB, in the orientations asked for, exported since the game last changed",
  rebuilt: "a piece made from a game's kit is the game rebuilt from its scenes: most of each cut's frames drawn by raea, not store screenshots or screen captures, and no stock overlays",
} as const
export type PackName = keyof typeof PACKS

/** each kind's packs, on unless the brief switches them off. Only rules that catch a real fault in that kind of work,
 *  each run once on a deliverable after its render (12-04, Shane: "fix how every agent checks its work"; round 26's
 *  checks gave 183 findings on 10 cuts, about 10 of them real faults, and the agents spent their 20 minutes on the
 *  rest). The others stay a brief's to switch on (`packs: { voice: true }`),
 *  never an agent's loop: voice, reading, quotes. Nothing asks a model's opinion of the work. The montage pack is gone
 *  (12-06): a cut's beats are the agent's own plan, and a plan graded against itself catches no fault. The hook and
 *  airgaps packs hold every cut since 12-14 (Shane: a round of street-interview cuts passed with seconds of dead air
 *  left in, "just a rough cut"): take() makes a clip tight on its own, so what they find is a real pause left in. */
export const DEFAULTS: Record<GoalKind | "floor", PackName[]> = {
  // a word clipped or missing, a face cut by the frame, text over a face, a sign or the app's buttons, captions over
  // talking, the brief's must-say, never-say and CTA, the size, length and name, and what the render itself found
  // and, in a project holding a game's kit, the game rebuilt from its scenes rather than screenshots of it
  cut: ["words", "sound", "hook", "airgaps", "frames", "place", "captions", "floor", "render", "say", "never", "cta", "shape", "naming", "sizes", "count", "open", "rebuilt"],
  rules: ["deliverables", "render"],
  // a 3D scene, kit or shot: what its render found (clipping, a part out of place or under its detail, light that
  // jumps or boils: the render's own end checks, in its manifest)
  scene: ["deliverables", "render"],
  kit: ["deliverables", "render"],
  shot: ["deliverables", "render"],
  playable: ["deliverables", "playable", "render"],
  // a project with no `goal`: what any made video is held to
  floor: ["frames", "place", "captions", "floor", "render"],
}

/** the packs that hold a goal: its kind's, its rules' (any goal with rules is held to them), then its switches */
export function packsOf(c: Contract | null): PackName[] {
  const on = new Set<PackName>(DEFAULTS[c?.kind ?? "floor"])
  if (c?.rules?.some((r) => r.run)) on.add("run")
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
 *  every network unless it names them (integrations/playable/specs/playables.feature PA19) */
export const playable = (m: Kindless): Contract => ({ kind: "playable", ...m })
/** any other work, held only to its rules: `rules({ aim: "the person's words", rules: [...] })` */
export const rules = (m: Kindless): Contract => ({ kind: "rules", ...m })
/** a shared workflow: its steps in order, each a goal (`after` orders them past it) */
export const workflow = (w: Workflow): Workflow => w

/** brief.ts's `goal` (or a workflow's steps) as a list, in order */
export const goalsOf = (g: Goals | Workflow | (Contract | Workflow)[] | null | undefined): Contract[] =>
  !g ? [] : Array.isArray(g) ? g.flatMap((x) => goalsOf(x as Contract | Workflow)) : typeof g === "object" && "steps" in g && Array.isArray(g.steps) ? g.steps : typeof g === "object" ? [g as Contract] : []
/** a goal's name: its own, else its kind's */
export const nameOf = (c: Contract) => c.name ?? c.kind

/** the moments a check runs at: its own, else done alone */
export const momentsOf = (c: Check): Moment[] => c.at ?? ["done"]
