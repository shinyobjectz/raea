// The taste loop (docs/craft-system.md, J): every correction the person makes, a note on an agent's work or a hand
// edit on the strip, goes to the feed's host, where the Director reads it against the earlier ones. When the same kind of
// correction comes twice, the Director posts an ask card proposing a standing rule; accepting it adds the line to the
// person's taste brief and, where the rule is mechanical, a check `raea check` holds every export to.
import type { CritiqueDeps } from "@/agent/critique"
import type { HandEdit } from "@/agent/edit"
import { openSession } from "@/model/agents"
import type { Agent, AskItem, Item, TasteProposal } from "@/model/types"

export interface TasteDeps extends CritiqueDeps {
  director: (project: string) => Agent
  reviewer: (project: string) => Agent
}

async function host<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/host/taste", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error((await res.text()) || `the host answered ${res.status}`)
  return (await res.json()) as T
}

export const NOT_A_RULE = "Not a standing rule"

/** A hand edit in words, as the Director reads it next to notes: what was cut, moved and retuned. */
export function editSaid(e: HandEdit, fps = 30): string {
  const parts: string[] = []
  if (e.segments?.length) parts.push(`cut the piece to ${e.segments.length} span${e.segments.length > 1 ? "s" : ""} (${e.segments.map(([a, b]) => `${(a / fps).toFixed(1)}–${(b / fps).toFixed(1)} s`).join(", ")})`)
  for (const n of e.nudges ?? []) {
    const by = [n.x && `${Math.abs(n.x)} px ${n.x < 0 ? "left" : "right"}`, n.y && `${Math.abs(n.y)} px ${n.y < 0 ? "up" : "down"}`].filter(Boolean).join(" and ") || "in place"
    // where it sat and where it went, in the frame's terms, so a rule can take its number from them
    const pct = (v: number) => `${Math.round(v * 100)}%`
    const h = n.at && e.height ? n.y / e.height : 0
    const where = n.at ? ` (its bottom edge from ${pct(n.at[1] + n.at[3])} to ${pct(n.at[1] + n.at[3] + h)} of the frame's height, its top from ${pct(n.at[1])} to ${pct(n.at[1] + h)})` : ""
    parts.push(`moved the text "${n.text}" ${by}${where}`)
  }
  for (const n of e.notes ?? []) {
    const part = n.key.split(":")[1]
    const s = (v: number) => `${v.toFixed(2)} s`
    if (!n.to) {
      parts.push(`removed a ${part} note at ${s(n.from.start)}`)
      continue
    }
    const what = [
      n.to.pitch !== n.from.pitch && `pitch ${n.from.pitch} to ${n.to.pitch}`,
      n.to.start !== n.from.start && `moved to ${s(n.to.start)}`,
      n.to.length !== n.from.length && `length ${s(n.from.length)} to ${s(n.to.length)}`,
      n.to.velocity !== n.from.velocity && `velocity ${n.from.velocity} to ${n.to.velocity}`,
    ]
    parts.push(`changed a ${part} note at ${s(n.from.start)} (${what.filter(Boolean).join(", ")})`)
  }
  for (const c of e.clips ?? []) {
    const what = [
      c.to.start !== c.from.start && `moved from ${c.from.start.toFixed(2)} s to ${c.to.start.toFixed(2)} s`,
      c.to.end - c.to.start !== c.from.end - c.from.start && `${(c.to.end - c.to.start).toFixed(2)} s long (was ${(c.from.end - c.from.start).toFixed(2)} s)`,
      c.to.gainDb !== c.from.gainDb && `gain ${c.from.gainDb} dB to ${c.to.gainDb} dB`,
      c.prompt2 !== undefined && c.prompt2 !== c.prompt && `re-made from "${c.prompt2}"`,
    ]
    parts.push(`changed the sound "${c.prompt ?? c.src.split("/").pop()}" (${what.filter(Boolean).join(", ")})`)
  }
  for (const m of e.midi ?? []) parts.push(`replaced the ${m.part} part's notes with a MIDI file`)
  for (const l of e.lines ?? []) parts.push(`reworded the line "${l.from}" to "${l.to}"`)
  for (const [bus, db] of Object.entries(e.buses ?? {})) parts.push(`set the ${bus} bus to ${db} dB`)
  for (const [k, v] of Object.entries(e.tune ?? {})) parts.push(`retuned ${k} to ${v}${e.from !== undefined ? ` from frame ${e.from}` : ""}`)
  return `By hand: ${parts.join("; ") || "no change"}.`
}

/** Records one correction; when it repeats an earlier one, the Director asks whether to make it a rule. */
export async function correct(d: TasteDeps, item: Item, c: { by: "note" | "edit"; said: string; verb?: string; part?: string }) {
  const out = await host<{ proposal?: Omit<TasteProposal, "item"> }>({ op: "record", correction: { project: item.project, item: item.id, kind: item.type, ...c } })
  if (!out.proposal) return undefined
  const p = { ...out.proposal, item: item.id }
  const dir = d.director(item.project)
  const connection = openSession(dir.id, item.project).id
  const ask: AskItem = {
    id: `i-taste-${Date.now().toString(36)}`,
    type: "ask",
    title: "A standing rule?",
    project: item.project,
    status: "posted",
    about: [],
    when: new Date().toISOString(),
    notes: [{ id: `n-taste-${Date.now()}`, text: p.ask, author: { kind: "agent", agent: dir.id }, when: new Date().toISOString() }],
    media: [],
    component: { template: "default" },
    connection,
    round: 0,
    questions: [{ key: "rule", ask: `Add this to your ${p.file === "taste" ? "taste" : `${p.file} taste`}?${p.check ? ` Every export is checked for it (${p.check}).` : ""}`, options: [p.line, NOT_A_RULE], guess: p.line }],
    taste: p,
  }
  d.addItem(ask)
  return ask
}

/** The person's answer to a proposal: the line as proposed or in their own words is written; "not a rule" lets the
 *  corrections go. */
export async function answerTaste(d: TasteDeps, ask: AskItem, answer: string) {
  const p = ask.taste!
  const accept = answer.trim() !== NOT_A_RULE
  const out = await host<{ file?: string; check?: string }>({ op: "settle", proposal: p, accept, line: answer.trim() })
  const dir = d.director(ask.project)
  const said = accept
    ? `Added to ${out.file?.split("/").pop() ?? "your taste"}: “${answer.trim().replace(/\.$/, "")}”${out.check ? `. raea check now holds every export to it (${out.check}).` : "."}`
    : "Left it as a one-off; I won't propose it again from these."
  d.updateItem(ask.id, (i) => ({ ...i, status: "done", answers: { rule: answer.trim() }, notes: [...i.notes, { id: `n-taste-${Date.now()}`, text: said, author: { kind: "agent", agent: dir.id }, when: new Date().toISOString() }] }) as Item)
  return out
}
