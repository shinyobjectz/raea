// Notes on the feed's host (docs/craft-system.md, H): a person's note on an item, mapped to the craft verb it asks for,
// and the item's agent answering it with the move's guide in hand, on the host's model (model.ts).
import { ask, context, run } from "./model.ts"

export const VERBS = {
  quieter: "less of something: glow, motion, colour, sound, busyness",
  bolder: "more conviction where a beat already exists; it's flat",
  distill: "fewer ideas, lines or parts; too long, too much",
  clarify: "the words: narration, captions, titles; unclear",
  retime: "pacing and hold lengths; drags or rushes",
  recut: "the order of scenes and how shots join",
  regrade: "colour and light; too warm, muddy, dark",
  remix: "the sound: voice, music, foley, the mix",
  harden: "a game's or tool's edge cases; it broke when",
  layout: "where things sit and how much room each gets; cramped, where do I look",
  typeset: "the type on screen: face, size, spacing; can't read it",
  animate: "motion added to what holds still; it's static",
  delight: "one small detail that rewards attention; forgettable",
  adapt: "another size, length or platform; 16:9, 4:5, a 6 s cut",
  optimize: "smaller files, faster renders, smooth play; slow, too big, lags",
  extract: "a brand kit read from finished work; use the same look",
  generate: "variants of one element to pick from; show me options",
  polish: "small finishing fixes across the piece",
  critique: "asks whether it's good, or for a review",
} as const

const CLASSIFY = `Map a person's note on a piece of work to the one move it asks for. The moves:
${Object.entries(VERBS)
  .map(([v, d]) => `- ${v}: ${d}`)
  .join("\n")}

Answer with JSON only: {"verb": "quieter", "part": "the part it's about, or null"}. Use the pinned part's name when the note gives one; otherwise name the part from the words, or null.`

export async function classify(words: string, part: string | undefined, item: string): Promise<{ verb: string; part?: string }> {
  const out = (await ask(CLASSIFY, "", `The item: ${item}.\nPinned to: ${part ?? "nothing"}.\nThe note: ${words}`, "note → verb")) as { verb?: string; part?: string | null }
  const verb = out.verb && out.verb in VERBS ? out.verb : "polish"
  return { verb, part: part ?? out.part ?? undefined }
}

export interface Control {
  id: string
  label: string
  min: number
  max: number
  default: number
}

const ANSWER = `You are an agent on this raea project, answering a note the person left on your work. The note comes with the move it asks for and that move's guide, below the project context. Follow the guide, the person's taste and the floor. The person's own words come first.

You can change the item only through its controls (listed with their ranges and current values). Answer with JSON only:
{"thought": "what the note is really about and what you'll change, two or three sentences", "values": {"controlId": number}, "title": "the item's title for the new version, a few words saying what changed", "reply": "one or two plain sentences to the person saying what you changed"}

Change only what the note needs. Leave a control out of "values" to keep it as it is.`

export async function answer(a: { project: string; brief: string; role: string; item: string; note: { verb: string; part?: string; words: string }; controls: Control[]; values: Record<string, number> }) {
  const [ctx, moveGuide] = await Promise.all([context(a.project, a.brief), run(process.env.RAEA_BIN ?? "raea", ["guide", a.note.verb])])
  const controls = a.controls.map((c) => `- ${c.id} (${c.label}): ${c.min} to ${c.max}, now ${a.values[c.id] ?? c.default}`).join("\n")
  const user = `Your role: ${a.role}.\nThe item: ${a.item}.\nIts controls:\n${controls}\n\nThe note (move: ${a.note.verb}${a.note.part ? `, on: ${a.note.part}` : ""}): ${a.note.words}\n\nThe ${a.note.verb} guide:\n${moveGuide}`
  return ask(ANSWER, ctx, user, `answer a ${a.note.verb} note`)
}
