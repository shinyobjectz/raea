// Notes on the feed's host (docs/craft-system.md, H): a person's note on an item, mapped to the craft verb it asks for,
// and the item's agent answering it with the move's guide in hand: the zoo's note.classify (whose prompt lists the
// moves) and note.answer (model.ts).
import { noteAnswerFn, type NoteAnswerIn, noteClassifyFn, type NoteClassifyIn } from "../../../zoo/fns.ts"
import { ask, context, run } from "./model.ts"

export const classifyInput = (words: string, part: string | undefined, item: string): NoteClassifyIn => ({ item, pinned: part ?? "", words })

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
