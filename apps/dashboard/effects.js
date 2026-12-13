// Libraries › Effects: raea's effects library, the same in every workspace, on the web and on the desktop (11-30, Shane:
// "ship in libraries an effects library that houses all the effects and transitions ... accessible to all users").
// The pieces ship with raea itself (sdk/raea/library/components, `raea make component add NAME`); this page shows them
// sorted by what they're for: a category, then its types, each piece with its clip (media.raea.io/effects/v1) and the
// line that adds it. How much an agent uses them is set on the agent (Agents › Rules › Effects; agentpage.js).
// effectscatalog.js is made from raea's catalog.json by effectscatalog.ts, for the build and the dev server alike.
import catalog from "/effectscatalog.js"
import { esc } from "/base.js"
import { icon, toast } from "/ui.js"

const NAME = { text: "Text", numbers: "Numbers", charts: "Charts", ui: "Screens", logo: "Logos", transitions: "Transitions", hud: "Game and sport", marks: "Marks", looks: "Looks", depth: "Depth", social: "Social", backgrounds: "Backgrounds", overlays: "Overlays", gallery: "Photos", captions: "Captions", audio: "Sound" }
const catName = (c) => NAME[c] ?? c[0].toUpperCase() + c.slice(1)
const typeName = (t) => t.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase())
const pieceName = (n) => n.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase())
const CATS = [...new Set(catalog.items.map((i) => i.c))].sort((a, b) => catalog.items.filter((i) => i.c === b).length - catalog.items.filter((i) => i.c === a).length)

let cat = "", type = "", q = ""

export const effectsCount = () => catalog.items.length
/** the row in Libraries' side list, above the workspace's own libraries' syncs */
export const effectsSide = (on) => `<div class="lx-rw"><button type="button" class="lx-r" data-fx-lib${on ? ' aria-current="true"' : ""} title="raea's effects library: in every workspace"><span class="lx-ic">${icon("sparkles", 15)}</span><span class="lx-name">Effects</span><span class="lx-n">${catalog.items.length}</span></button></div>`
/** the header's search, while Effects is open */
export const effectsSearch = (s) => { q = String(s ?? "").trim().toLowerCase() }

function shown() {
  const ws = q.split(/\s+/).filter(Boolean)
  return catalog.items.filter((i) => (!cat || i.c === cat) && (!type || i.t === type) && ws.every((w) => `${i.n} ${i.c} ${i.t} ${i.s}`.toLowerCase().includes(w)))
    .sort((a, b) => CATS.indexOf(a.c) - CATS.indexOf(b.c) || a.t.localeCompare(b.t) || a.n.localeCompare(b.n))
}

function card(i) {
  const m = `${catalog.media}/${encodeURIComponent(i.n)}`
  const src = catalog.sources[i.f]
  return `<div class="fx-card" data-fx="${esc(i.n)}">
    <div class="fx-prev"><img src="${m}.jpg" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><video muted loop playsinline preload="none" data-src="${m}.mp4"></video></div>
    <div class="fx-t"><b>${esc(pieceName(i.n))}</b><span class="fx-k">${esc(catName(i.c))} · ${esc(typeName(i.t))}</span></div>
    <p>${esc(i.s)}</p>
    <div class="fx-foot"><button type="button" class="fx-add" data-fx-copy="${esc(i.n)}" title="Copy: raea make component add ${esc(i.n)}">${icon("copy", 13)}<code>add ${esc(i.n)}</code></button>
      <span class="fx-from" title="${esc(src ? `${src.name}, ${src.licence}` : "")}">${esc(src?.name ?? i.f)}</span></div></div>`
}

/** the page inside Libraries' frame */
export function effectsPage() {
  css()
  const list = shown()
  const types = cat ? [...new Set(catalog.items.filter((i) => i.c === cat).map((i) => i.t))].sort() : []
  const chip = (attr, v, label, on) => `<button class="lt${on ? " on" : ""}" ${attr}="${esc(v)}">${esc(label)}</button>`
  return `<div class="page fx">
    <section><div class="sec-head">Effects <small>${list.length}</small></div>
      <p class="fx-about">Text reveals, transitions, counters, charts, logo stings, overlays and HUDs, in every workspace. Agents use them as each one's <b>Rules › Effects</b> says (off, low, medium or high); in a project, <code>raea make component add NAME</code> copies one in to restyle.</p>
      <div class="lt-row">${chip("data-fx-cat", "", "All", !cat)}${CATS.map((c) => chip("data-fx-cat", c, catName(c), cat === c)).join("")}</div>
      ${types.length > 1 ? `<div class="lt-row fx-types">${chip("data-fx-type", "", `All ${catName(cat).toLowerCase()}`, !type)}${types.map((t) => chip("data-fx-type", t, typeName(t), type === t)).join("")}</div>` : ""}
      ${list.length ? `<div class="fx-grid">${list.map(card).join("")}</div>` : `<div class="empty">Nothing in the effects library for "${esc(q)}"</div>`}
      <p class="fx-credit">From open libraries, credited in each file: ${Object.values(catalog.sources).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a> (${esc(s.licence)})`).join(", ")}.</p>
    </section></div>`
}

/** its clicks: category and type chips, the copy line, a clip that plays while it's pointed at */
export function wireEffects(root, redraw) {
  root.querySelectorAll("[data-fx-cat]").forEach((b) => (b.onclick = () => { cat = b.dataset.fxCat; type = ""; redraw() }))
  root.querySelectorAll("[data-fx-type]").forEach((b) => (b.onclick = () => { type = b.dataset.fxType; redraw() }))
  root.querySelectorAll("[data-fx-copy]").forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(`raea make component add ${b.dataset.fxCopy}`); toast("Copied") } catch { toast("Couldn't copy") }
  }))
  root.querySelectorAll(".fx-prev").forEach((p) => {
    const v = p.querySelector("video")
    p.onmouseenter = () => { if (!v.src) v.src = v.dataset.src; p.classList.add("fx-play"); v.play().catch(() => {}) }
    p.onmouseleave = () => { p.classList.remove("fx-play"); v.pause() }
  })
}

function css() {
  if (document.getElementById("fx-css")) return
  document.head.insertAdjacentHTML("beforeend", `<style id="fx-css">
.fx-about { margin: 2px 0 14px; max-width: 760px; font-size: 13px; line-height: 1.5; color: var(--ink-3); }
.fx-about code, .fx-add code { font: 12px/1 var(--mono, ui-monospace, monospace); }
.fx .lt-row { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }
.fx-types { margin-top: -4px; }
.fx-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; margin-top: 8px; }
.fx-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.fx-prev { position: relative; aspect-ratio: 1; border-radius: 12px; overflow: hidden; background: var(--col, #eee); box-shadow: 0 0 0 1px var(--line); }
.fx-prev img, .fx-prev video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.fx-prev video { opacity: 0; }
.fx-play video { opacity: 1; }
.fx-t { display: flex; flex-direction: column; gap: 1px; }
.fx-t b { font-size: 13.5px; font-weight: 600; }
.fx-k { font-size: 11.5px; color: var(--ink-3); }
.fx-card p { margin: 0; font-size: 12.5px; line-height: 1.4; color: var(--ink-2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.fx-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; }
.fx-add { display: inline-flex; align-items: center; gap: 6px; min-width: 0; padding: 4px 8px; border: 0; border-radius: 7px; background: rgba(20,20,22,.05); color: var(--ink-2); cursor: pointer; }
.fx-add code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fx-add:hover { background: rgba(20,20,22,.09); color: var(--ink); }
.fx-from { flex: none; font-size: 11px; color: var(--ink-4, var(--ink-3)); }
.fx-credit { margin: 24px 0 0; font-size: 12px; color: var(--ink-3); }
.fx-credit a { color: inherit; text-decoration: underline; }
</style>`)
}
