// Where a choice question's options come from, said on the question itself in the studio's Tiptap editor: "Options:
// Typed in", or synced from a source (sources.js), with how many, when they were fetched, Refresh, the first few, and
// what's wrong when the connection is missing or expired. A synced question keeps the list's first hundred names as
// its options too (what the API keeps of a synced choice, and what a client's form shows), and New project shows the
// whole list. A list inside something (a Trello board's lists) is picked with its board (sources.js pickSource).
// The editor redraws a question when its options change, so the bar is put back by watching the editor.
import { esc } from "/app.js"
import { toast } from "/ui.js"
import { describe, fromKey, keyOf as sourceKey, list, cached, pickSource } from "/sources.js"
import { since } from "/select.js"

const CHEV = `<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>`
const SYNC = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/></svg>`
/** a question's key, as the studio makes one from its label (site/studio/page.js keyOf) */
export const keyOfLabel = (l) => String(l ?? "").toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "field"
const MAX_OPTIONS = 100 // what the API keeps of a synced choice's options (brief.ts checkFields)

/** watches an input editor and puts the source bar on each choice question; sources ({ key: source key }) is changed
 *  in place, and onChange() is told */
export function watchSources(editor, root, sources, onChange) {
  const results = {} // key -> { items, at, error, fix, busy }
  const nodeOf = (blk) => {
    let hit = null
    editor.state.doc.forEach((n, pos) => { if (!hit && editor.view.nodeDOM(pos) === blk) hit = { n, pos } })
    return hit
  }
  const keyFor = (n) => n.attrs.key || keyOfLabel(n.attrs.label)
  const setAttrs = (pos, attrs) => {
    const n = editor.state.doc.nodeAt(pos)
    if (n) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...attrs }))
  }

  async function fetchFor(key, src, force) {
    results[key] = { ...(results[key] ?? {}), busy: true }
    redrawAll()
    const r = await list(src, { force })
    results[key] = { ...r, busy: false }
    return r
  }
  /** the list's names as the question's options, when there are two or more */
  function fill(key, items) {
    if ((items?.length ?? 0) < 2) return
    for (const blk of root.querySelectorAll(".blk.ask")) {
      const hit = nodeOf(blk)
      if (!hit || keyFor(hit.n) !== key) continue
      const names = items.map((x) => x.label).slice(0, MAX_OPTIONS)
      if (names.join("\n") !== hit.n.attrs.options.join("\n")) setAttrs(hit.pos, { options: names })
    }
  }

  function bar(blk) {
    const hit = nodeOf(blk)
    if (!hit) return
    const key = keyFor(hit.n)
    const src = sources[key] ? fromKey(sources[key]) : null
    const r = results[key] ?? (src ? (cached(src) ? { ...cached(src), items: cached(src).items } : null) : null)
    const d = describe(src)
    let el = blk.querySelector(":scope > .qs")
    if (!el) {
      el = document.createElement("div")
      el.className = "qs"
      el.contentEditable = "false"
      blk.querySelector(".opts")?.before(el)
    }
    const items = r?.items ?? []
    const html = `<span>Options</span><button type="button" class="qs-btn" aria-haspopup="listbox">${d.icon}<span>${esc(d.label)}</span>${CHEV}</button>${
      src ? `<span class="qs-meta">${[items.length ? `${items.length} item${items.length === 1 ? "" : "s"}` : "", r?.at ? `${items.length || !r.error ? "fetched" : "tried"} ${since(r.at)}` : ""].filter(Boolean).join(" · ")}<button type="button" class="qs-re${r?.busy ? " spin" : ""}" title="Fetch the list again">${SYNC}${r?.busy ? "Fetching…" : "Refresh"}</button></span>` : ""}${
      src && r?.error ? `<div class="qs-err"><span>${esc(r.error)}${items.length ? `: showing the list fetched ${since(r.at)}` : ". Its typed options stay until then."}</span>${r.fix?.href ? `<a href="${esc(r.fix.href)}">${esc(r.fix.label ?? "Fix it")}</a>` : ""}</div>` : ""}${
      src && items.length ? `<div class="qs-prev">${items.slice(0, 6).map((x) => `<span>${esc(x.label)}</span>`).join("")}${items.length > 6 ? `<span>+${items.length - 6} more</span>` : ""}</div>` : ""}`
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html }
    blk.classList.toggle("qs-synced", !!src && items.length >= 2)
    el.querySelector(".qs-btn").onclick = (e) => choose(e.currentTarget, blk)
    const re = el.querySelector(".qs-re")
    if (re) re.onclick = async () => { const r2 = await fetchFor(key, src, true); fill(key, r2.items); redrawAll() }
    // a synced question this browser has no list for yet: fetched once
    if (src && !results[key] && !cached(src)) fetchFor(key, src, false).then((r2) => { fill(key, r2.items); redrawAll() })
  }

  async function choose(btn, blk) {
    const hit = nodeOf(blk)
    if (!hit) return
    const was = sources[keyFor(hit.n)] ? fromKey(sources[keyFor(hit.n)]) : null
    const picked = await pickSource(btn, was)
    if (!picked) return
    const now = nodeOf(blk)
    if (!now) return
    if (picked === "typed") {
      delete sources[keyFor(now.n)]
      blk.classList.remove("qs-synced")
      onChange()
      return redrawAll()
    }
    if (!now.n.attrs.label.trim()) return toast("Write the question first, then where its options come from")
    // the key is fixed now, so renaming the question later keeps its source
    const key = keyFor(now.n)
    if (!now.n.attrs.key) setAttrs(now.pos, { key })
    sources[key] = sourceKey(picked)
    onChange()
    const r = await fetchFor(key, picked, true)
    fill(key, r.items)
    redrawAll()
  }

  let queued = false
  function redrawAll() {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      for (const blk of root.querySelectorAll(".blk.ask")) {
        if (blk.querySelector(".opts")) bar(blk)
        else { blk.querySelector(":scope > .qs")?.remove(); blk.classList.remove("qs-synced") }
      }
    })
  }
  // a question redrawn (the editor's own change) is decorated again; the bar's own changes are left alone
  const ours = (m) => m.target.closest?.(".qs") || (m.addedNodes.length && [...m.addedNodes].every((x) => x.classList?.contains("qs")))
  const mo = new MutationObserver((ms) => { if (ms.some((m) => !ours(m))) redrawAll() })
  mo.observe(root, { childList: true, subtree: true })
  redrawAll()
  return { stop: () => mo.disconnect(), redraw: redrawAll }
}
