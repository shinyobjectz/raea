// Ideate's background work and scratch notes (Shane 11-24: "create scratch notes as you go", "allow it to manage and
// have badges for background tasks").
//   const jobs = taskBadge(el, { list, cancel, landed })
//     A badge in the header while anything runs ("2 working"), a tap lists them with a stop on each. It asks list()
//     for the session's tasks while something runs, and calls landed(task) once for each one that finishes (done or
//     failed). jobs.track(task) starts following one; jobs.close(). onChange(all) hears every change (start, end).
//   const notes = scratchPad(el, { notes, onChange })
//     The agent's scratch notes beside the brief (and the person's own, typed in): notes.add(text), notes.remove(words),
//     notes.list(). On a wide screen they sit in the margin; on a narrow one under the brief.
import { esc } from "/app.js"
import { icon } from "/ui.js"

const ico = (n, s = 14) => {
  try {
    return icon(n, s) || ""
  } catch {
    return ""
  }
}
const WORD = { running: "working", done: "done", failed: "didn't work", canceled: "stopped" }

export function taskBadge(el, { list, cancel, landed, onChange, every = 2500, blocks = false }) {
  /** what's followed, by id: { id, kind, title, status } */
  const known = new Map()
  let timer = 0, hideT = 0, closed = false, open = false
  const running = () => [...known.values()].filter((t) => t.status === "running")

  function draw() {
    onChange?.([...known.values()])
    const all = [...known.values()].slice(-6).reverse()
    const n = running().length
    // in the page, each is a block that stays: what it is, how it's going, what came of it, and a stop while it runs
    if (blocks) {
      el.classList.toggle("on", all.length > 0)
      el.classList.toggle("busy", n > 0)
      el.innerHTML = all.map((t) => `
        <div class="vb-job" role="status" data-state="${t.status}"><span class="vb-tk-dot" aria-hidden="true"></span>
        <div class="vb-job-t"><b>${esc(t.title)}</b><small>${esc(t.status === "running" ? "Working in the background. You can keep going." : (t.said ?? ""))}</small></div>
        <i>${WORD[t.status] ?? t.status}</i>${t.status === "running" ? `<button type="button" class="vb-tk-x" data-id="${esc(t.id)}" aria-label="Stop ${esc(t.title)}">Stop</button>` : ""}</div>`).join("")
      return
    }
    clearTimeout(hideT)
    el.classList.toggle("busy", n > 0)
    if (all.length) el.classList.add("on")
    // nothing left running: it says so a moment, then steps away (unless its list is open)
    if (!n) hideT = setTimeout(() => { if (!open) el.classList.remove("on") }, 4000)
    el.innerHTML = `<button type="button" class="vb-tk-b" aria-expanded="${open}" aria-label="Background work">
        <span class="vb-tk-dot" aria-hidden="true"></span>${n ? `${n} working` : "Done"}</button>
      <div class="vb-tk-list" role="list"${open ? "" : " hidden"}>${all.map((t) => `
        <div class="vb-tk" role="listitem" data-state="${t.status}"><span class="vb-tk-t">${esc(t.title)}</span>
        <i>${WORD[t.status] ?? t.status}</i>${t.status === "running" ? `<button type="button" class="vb-tk-x" data-id="${esc(t.id)}" aria-label="Stop ${esc(t.title)}">${ico("close", 12)}</button>` : ""}</div>`).join("")}</div>`
  }
  el.addEventListener("click", async (e) => {
    const x = e.target.closest(".vb-tk-x")
    if (x) {
      const t = known.get(x.dataset.id)
      if (t?.status !== "running") return
      t.status = "canceled"
      draw()
      await Promise.resolve(cancel(t.id)).catch(() => {})
      return
    }
    if (e.target.closest(".vb-tk-b")) { open = !open; draw() }
  })

  async function poll() {
    timer = 0
    if (closed || !running().length) return
    let got = []
    try {
      got = (await list()) ?? []
    } catch {}
    if (closed) return
    for (const t of got) {
      const was = known.get(t.id)
      if (!was) continue
      if (was.status === "running" && t.status !== "running") {
        known.set(t.id, { ...was, ...t, end: Date.now() })
        if (t.status === "done" || t.status === "failed") landed({ ...was, ...t })
      }
    }
    draw()
    if (running().length) timer = setTimeout(poll, every)
  }

  return {
    track(t) {
      if (!t?.id || closed) return
      known.set(t.id, { id: t.id, kind: t.kind, title: t.title ?? "Working", status: "running", at: Date.now() })
      draw()
      if (!timer) timer = setTimeout(poll, Math.min(every, 1200))
    },
    get running() { return running().length },
    close() { closed = true; clearTimeout(timer); clearTimeout(hideT) },
  }
}

export function scratchPad(el, { notes = [], onChange = () => {} } = {}) {
  let items = notes.filter((n) => typeof n === "string" && n.trim()).slice(0, 40)
  let fresh = null
  function draw() {
    el.classList.toggle("on", items.length > 0)
    el.innerHTML = `<p class="vb-nt-h">Notes</p><ul>${items.map((n, i) => `<li${n === fresh ? ' class="new"' : ""}><span>${esc(n)}</span><button type="button" class="vb-nt-x" data-i="${i}" aria-label="Take off">${ico("close", 11)}</button></li>`).join("")}</ul>
      ${items.length ? `<input class="vb-nt-add" placeholder="Add a note" aria-label="Add a note" maxlength="200" autocomplete="off">` : ""}`
    fresh = null
  }
  el.addEventListener("click", (e) => {
    const x = e.target.closest(".vb-nt-x")
    if (!x) return
    items.splice(Number(x.dataset.i), 1)
    draw()
    onChange()
  })
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.matches(".vb-nt-add")) return
    e.preventDefault()
    const v = e.target.value.trim()
    if (!v) return
    add(v)
    el.querySelector(".vb-nt-add")?.focus()
  })
  function add(text) {
    const t = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 200)
    if (!t || items.includes(t)) return
    items = [...items, t].slice(-40)
    fresh = t
    draw()
    onChange()
  }
  draw()
  return {
    add,
    remove(words) {
      const w = String(words ?? "").toLowerCase().trim()
      if (!w) return
      const i = items.findIndex((n) => n.toLowerCase().includes(w))
      if (i < 0) return
      items.splice(i, 1)
      draw()
      onChange()
    },
    list: () => [...items],
  }
}
