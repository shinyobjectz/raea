// Notes on the feed's host (docs/craft-system.md, H): a person's note on an item, mapped to the craft verb it asks for,
// and the item's agent answering it with the move's guide in hand: the zoo's note.classify and note.answer (model.ts).
import { noteAnswerFn, type NoteAnswerIn, noteClassifyFn, type NoteClassifyIn } from "../../../zoo/fns.ts"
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

export const classifyInput = (words: string, part: string | undefined, item: string): NoteClassifyIn => ({ moves: VERBS, item, pinned: part ?? "", words })

export async function classify(words: string, part: string | undefined, item: string): Promise<{ verb: string; part?: string }> {
  const { out } = await ask(noteClassifyFn, classifyInput(words, part, item), { what: "Reading a note as the move it asks for" })
  return { verb: out.verb, part: part ?? (out.part || undefined) }
}

export interface Control {
  id: string
  label: string
  min: number
  max: number
  default: number
}

export type NoteAsk = { project: string; brief: string; role: string; item: string; note: { verb: string; part?: string; words: string }; controls: Control[]; values: Record<string, number> }

export const answerInput = (a: NoteAsk, context: string, guide: string): NoteAnswerIn => ({
  context,
  role: a.role,
  item: a.item,
  controls: a.controls.map((c) => ({ id: c.id, label: c.label, min: c.min, max: c.max, now: a.values[c.id] ?? c.default })),
  verb: a.note.verb,
  part: a.note.part ?? "",
  words: a.note.words,
  guide,
})

/** The item's agent answering a note through its controls: the values it changes, by control id. */
export async function answer(a: NoteAsk) {
  const [ctx, guide] = await Promise.all([context(a.project, a.brief), run(process.env.RAEA_BIN ?? "raea", ["guide", a.note.verb])])
  const { out } = await ask(noteAnswerFn, answerInput(a, ctx, guide), { what: "Answering a note" })
  return { thought: out.thought, values: Object.fromEntries(out.values.map((v) => [v.id, v.value])), title: out.title, reply: out.reply }
}
