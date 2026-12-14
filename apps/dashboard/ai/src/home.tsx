// What the homepage and its sheets take from the dashboard's AI kit (apps/dashboard/docs/home.feature HM3, HM7), bundled on its own
// (build-home.ts -> vendor/ai-home/home.js) and loaded only when first needed, so the Inbox itself draws without
// React. Styled by vendor/ai/ai.css under .ai-root, as everywhere else.
//   pickParty(anchor, o)   who signs off or who joins the loop: a picker of each person and agent with what they're
//                          doing now (an agent on a project, and for how long). Resolves the party's line ("email:…",
//                          "agent:…", "mcp:…"), "" for o.none, or null when closed
//   checklist(el, o)       a new workspace's few steps, each ticked by the workspace itself
//   unmount(el)
import { useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { PartyPicker, type Party as Listed } from "@/kit/picker"
import { SetupChecklist, type SetupStep } from "@/kit/setup"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export interface Party { line: string; name: string; kind: "person" | "agent"; detail?: string; avatar?: string; status?: "working" | "idle"; task?: string; since?: number | string }

const toListed = (p: Party): Listed => ({
  actor: { id: p.line || "none", name: p.name, kind: p.kind, ...(p.avatar ? { avatar: p.avatar } : {}) },
  ...(p.detail ? { detail: p.detail } : {}),
  ...(p.status ? { status: p.status } : {}),
  ...(p.task ? { task: p.task } : {}),
  ...(p.since ? { since: p.since } : {}),
})

export function pickParty(anchor: Element, o: { parties: Party[]; value?: string | null; placeholder?: string; none?: string | null; byEmail?: boolean }): Promise<string | null> {
  return new Promise((done) => {
    // over the anchor, in the dialog it's in when a sheet is open (the rest of the page is inert then); a dialog that's
    // transformed holds fixed boxes to itself
    const r = anchor.getBoundingClientRect()
    const box = anchor.closest("dialog[open]") ?? document.body
    const held = box !== document.body && getComputedStyle(box).transform !== "none" ? box.getBoundingClientRect() : { left: 0, top: 0 }
    const host = document.createElement("div")
    host.style.cssText = `position:fixed;left:${r.left - held.left}px;top:${r.top - held.top}px;width:${r.width}px;height:${r.height}px;z-index:2147483000`
    box.append(host)
    const root = createRoot(host)
    let settled = false
    const finish = (v: string | null) => {
      if (settled) return
      settled = true
      setTimeout(() => { root.unmount(); host.remove(); (anchor as HTMLElement).focus?.() }, 0)
      done(v)
    }
    const listed: Party[] = [...(o.none ? [{ line: "", name: o.none, kind: "person" as const, detail: "No one named" }] : []), ...o.parties]
    function Picker() {
      const [q, setQ] = useState("")
      const typed = q.trim().toLowerCase()
      // someone not in the lists, by their email (whopick.js's "Someone by email")
      const extra: Party[] = o.byEmail !== false && EMAIL.test(typed) && !listed.some((p) => p.line === `email:${typed}`) ? [{ line: `email:${typed}`, name: typed, kind: "person", detail: "Someone by email" }] : []
      const all = [...listed, ...extra].map(toListed)
      const value = all.find((a) => a.actor.id === (o.value || (o.none ? "none" : "")))?.actor.id ?? null
      return (
        <div className="ai-root">
          {/* a busy agent is picked at once: naming who signs off doesn't interrupt what it's doing */}
          <PartyPicker parties={all} value={value} query={q} onQuery={setQ} placeholder={o.placeholder ?? "Find a person or an agent"}
            onClose={() => finish(null)} onPick={(p) => finish(p.actor.id === "none" ? "" : p.actor.id)}
            anchor={<button type="button" tabIndex={-1} aria-hidden="true" style={{ width: "100%", height: "100%", opacity: 0, border: 0, padding: 0, background: "none" }} />} />
        </div>
      )
    }
    root.render(<Picker />)
  })
}

const roots = new WeakMap<Element, Root>()
function draw(el: Element, node: React.ReactNode) {
  let r = roots.get(el)
  if (!r) { r = createRoot(el); roots.set(el, r) }
  r.render(<div className="ai-root">{node}</div>)
}
export function checklist(el: Element, o: { steps: SetupStep[]; title?: string; onAction?: (s: SetupStep) => void | Promise<void>; onDismiss?: () => void }) {
  draw(el, <SetupChecklist steps={o.steps} title={o.title ?? "Get set up"} completeTitle="You're set up" onAction={o.onAction} onDismiss={o.onDismiss} />)
}
export function unmount(el: Element) {
  roots.get(el)?.unmount()
  roots.delete(el)
}
