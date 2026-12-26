// A person's note on an agent's item, as the feed relays it. The feed maps the words to the craft
// verb they ask for (on its host: the zoo's note.classify, on the person's OpenRouter key) and hands the agent
// `{verb, part, moment, words}` over ACP; the agent answers with the verb's guide in hand and posts the next version,
// which answers the note. The person never sees the verb.
import { askAgent } from "@/chat/ask"
import { critiqueItem, polish, polishPlay } from "@/agent/critique"
import { correct, type TasteDeps } from "@/agent/taste"
import { world } from "@/model/data"
import { marksLines, pinLabel } from "@/model/pin"
import { planNotesLine, taskLines } from "@/model/tasks"
import { framesFor, frameRefs, type Framed } from "./noteFrames"
import type { Comment, Item, Note } from "@/model/types"

export interface NoteDeps extends TasteDeps {
  item: () => Item | undefined
}

async function host<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/host/note", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(await res.text())
  return (await res.json()) as T
}

/** The turn an outside AI gets for a note: which item, where on it, the words, and how to answer (`raea show`, replacing
 *  it); a note that sends edit comments lists them as tasks to mark (model/tasks.ts). `refs`: where each note's picture
 *  is, by comment id or the note's own (noteFrames.ts frameRefs). */
export function notePrompt(item: Pick<Item, "id" | "title" | "type" | "comments">, note: Pick<Note, "text" | "pin" | "comments"> & { id?: string }, refs: Record<string, string> = {}): string {
  const at = note.pin ? ` at ${pinLabel(note.pin, item)}` : ""
  const tasks = taskLines(item, note.comments, note.text, refs)
  const own = !note.comments?.length && note.id && refs[note.id] ? `${refs[note.id][0].toUpperCase()}${refs[note.id].slice(1)}` : ""
  const marks = [...marksLines(note.pin), ...(own ? [own] : [])]
  return `A note on "${item.title}" (item ${item.id})${at}:\n${note.text}${marks.length ? `\n${marks.join("\n")}` : ""}\n\nMake the next version for this note with raea, keeping what works, then show it: raea show FILE --replaces ${item.id}.${tasks ? `\n\n${tasks}` : ""}`
}

/** What's sent on an item posted from outside raea, to the inbox its poster follows (docs/agents.feature A3b): one
 *  line per send, the comments it carries each with its place and moment. Throws when the host refuses. */
export async function toPoster(item: Item, text: string, comments: Comment[] = [], pin?: Note["pin"], kept?: (frames: Record<string, Framed>) => void) {
  const inbox = item.by?.inbox
  if (!inbox) throw new Error(`${item.by?.name ?? "its poster"} has no inbox to send to`)
  // each comment's picture, with what was drawn on it (noteFrames.ts), by path
  const pics = await framesFor(item, comments.map((c) => ({ id: c.id, pin: c.pin })))
  if (Object.keys(pics).length) kept?.(pics)
  const line = {
    item: item.id,
    project: item.project,
    title: item.title,
    kind: comments.length ? "edits" : "note",
    text,
    ...(pin ? { pin } : {}),
    ...(marksLines(pin).length ? { marks: marksLines(pin) } : {}),
    ...(comments.length ? { comments: comments.map((c) => ({ id: c.id, text: c.text, kind: c.kind ?? "note", ...(c.pin ? { pin: c.pin, at: pinLabel(c.pin, item) } : {}), ...(marksLines(c.pin).length ? { marks: marksLines(c.pin) } : {}), ...(pics[c.id] ? { picture: pics[c.id].path } : {}) })) } : {}),
    // the work they ask for goes in the plan first, in its own words, each task FROM the notes it answers
    ...(comments.length ? { plan: planNotesLine(item.id) } : {}),
    // each edit is a task the person watches: how its poster marks them (docs/review.feature R3)
    ...(comments.length ? { tasks: `raea show --on ${item.id} --working ID as you start one; --done ID [--note LINE] when it's settled, or raea show FILE --replaces ${item.id} --done ID... with the version that settles them` } : {}),
  }
  await sendLine(inbox, line)
}

/** Anything else the person sends on an outside session's item (`raea show`): a question's answers, an artifact's
 *  result. One line in its inbox, as a note's is: {item, project, title, kind, text, ...more}. */
export async function toInbox(item: Item, line: ({ kind: "answer" | "result" | "correction"; text: string } | { kind: "sign" }) & Record<string, unknown>) {
  const inbox = item.by?.inbox
  if (!inbox) throw new Error(`${item.by?.name ?? "its poster"} has no inbox to send to`)
  await sendLine(inbox, { item: item.id, project: item.project, title: item.title, ...line })
}

async function sendLine(inbox: string, line: Record<string, unknown>) {
  const r = await fetch("/host/inbox", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inbox, line }) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
}

export async function routeNote(d: NoteDeps, note: Note) {
  const item = d.item()
  // posted from outside raea: the note goes to its poster's inbox, never to a connection it borrowed (A3b)
  // (one whose poster's session has gone goes to a new chat, below)
  if (item?.by?.inbox && !item.by.gone) return void (note.author.kind === "person" ? await toPoster(item, note.text, [], note.pin) : undefined)
  const conn = item && world.connections.find((c) => c.id === item.connection)
  const agent = conn && world.agents.find((a) => a.id === conn.agent)
  if (!item || note.author.kind !== "person") return
  const part = note.pin?.kind === "place" ? note.pin.part : undefined
  // the picture each comment was written on, with what was drawn on it (noteFrames.ts): its path goes with the note,
  // and the comment keeps it so settling the comment removes it (store.tsx)
  const ids = note.comments?.length ? note.comments : [note.id]
  const pics = await framesFor(item, ids.map((id) => ({ id, pin: id === note.id ? note.pin : item.comments?.find((c) => c.id === id)?.pin })))
  const kept = Object.keys(pics).filter((id) => id !== note.id)
  if (kept.length) d.updateItem(item.id, (i) => ({ ...i, comments: (i.comments ?? []).map((c) => (pics[c.id] ? { ...c, frame: pics[c.id].path } : c)) }))
  const refs = frameRefs(pics)
  // only the sample world's agents answer here (below); any other item's note opens a chat with it, before any
  // classifying, so it isn't lost when the host can't classify
  const sample = agent && !agent.launch && !agent.provider ? agent : undefined
  if (!sample) askAgent(notePrompt(item, note, refs))
  const said = await host<{ verb: string; part?: string }>({ op: "classify", words: note.text, part, item: `${item.title} (${item.type})` })
  d.updateItem(item.id, (i) => ({ ...i, notes: i.notes.map((n) => (n.id === note.id ? { ...n, verb: said.verb } : n)) }))
  // a note is a correction unless it only asks for a review: the taste loop reads it against the earlier ones
  if (said.verb !== "critique") void correct(d, item, { by: "note", said: note.text, verb: said.verb, part: said.part }).catch((e: Error) => console.warn("the taste loop didn't run:", e.message))
  if (!sample) return

  // a render an agent made answers "is it good?" with a critique, and "polish it" from the latest one
  if ((item.type === "watch" || item.type === "play") && said.verb === "critique") return void (await critiqueItem(d, item))
  if (item.type === "watch" && said.verb === "polish" && item.source) return void (await polish(d, item))
  if (item.type === "play" && said.verb === "polish" && item.source) return void (await polishPlay(d, item))

  // the agent answers through the item's controls: the next version is rendered with its new values
  const controls = (item.component.controls ?? []).flatMap((c) => (c.kind === "toggle" ? [] : [{ id: c.id, label: c.label, min: c.range.min, max: c.range.max, default: c.range.default }]))
  if (!controls.length) return
  // the session the note went to is the one working, not every session of its agent
  const busy = item.connection || sample.id
  d.setWorking(busy, `Answering a note on ${item.title}`)
  try {
    const values = Object.fromEntries(Object.entries(item.component.values ?? {}).filter((e): e is [string, number] => typeof e[1] === "number"))
    const out = await host<{ thought?: string; values?: Record<string, number>; title?: string; reply?: string }>({
      op: "answer",
      project: item.project,
      brief: d.brief(),
      role: sample.role,
      item: `${item.title} (${item.type})`,
      note: { verb: said.verb, part: said.part, words: note.text },
      controls,
      values,
    })
    const clamp = (id: string, v: number) => {
      const c = controls.find((x) => x.id === id)
      return c ? Math.min(c.max, Math.max(c.min, v)) : undefined
    }
    const next: Record<string, number | boolean> = { ...item.component.values }
    for (const [id, v] of Object.entries(out.values ?? {})) {
      const x = typeof v === "number" ? clamp(id, v) : undefined
      if (x !== undefined) next[id] = x
    }
    const id = `${item.id.replace(/-v\d+$/, "")}-v${Date.now().toString(36)}`
    const version: Item = { ...item, id, title: out.title || item.title, status: "posted", replaces: item.id, when: new Date().toISOString(), notes: [], component: { ...item.component, values: next } }
    d.addItem(version)
    d.updateItem(item.id, (i) => ({ ...i, notes: i.notes.map((n) => (n.id === note.id ? { ...n, answeredBy: id } : n)) }))
  } finally {
    d.setWorking(busy)
  }
}
