// The Projects page's boards list (11-23, Shane: "an expand/collapse icon to show/hide the boards list, hidden by
// default"; the icon left of the All projects dropdown, as he moved it later that day). Beside the board: All projects and each board with how many projects
// it holds; picking one is the dropdown's pick. Shown or not is kept per browser (localStorage projects.boards).
import { icon } from "/ui.js"
import { esc } from "/app.js"
import * as B from "/boards.js"
import { boardIconHtml } from "/views.js"

const KEY = "projects.boards"
export const shown = () => localStorage.getItem(KEY) === "1"

/** the toggle, for the page title beside the board picker */
export function toggleHtml() {
  const on = shown()
  return `<button type="button" class="bl-tog" id="bl-tog" aria-controls="bl" aria-expanded="${on}" title="${on ? "Hide" : "Show"} boards" aria-label="${on ? "Hide" : "Show"} boards">${icon("panel", 15)}</button>`
}

/** wires the toggle in the title to the page's wrapper (.pj) */
export function wireToggle(btn, wrap) {
  btn?.addEventListener("click", () => {
    const on = !shown()
    localStorage.setItem(KEY, on ? "1" : "0")
    wrap?.classList.toggle("bl-on", on)
    btn.setAttribute("aria-expanded", String(on))
    btn.title = `${on ? "Hide" : "Show"} boards`
    btn.setAttribute("aria-label", btn.title)
  })
}

/** the page's markup around its board */
export const wrapHtml = (boardHtml) => `<div class="pj${shown() ? " bl-on" : ""}"><nav class="bl" id="bl" aria-label="Boards"></nav>${boardHtml}</div>`

/** the list itself: All projects, then the boards (saved views, views.js); a workflow is how a board works, not a place
 *  in the list (Shane, 11-23); drawn on every
 *  render, written only when it changed */
export function drawList(nav, { views = [], boards, agents = [], current, countOf, onPick, onNew, onMore }) {
  if (!nav) return
  // a board's row has a ⋯ (and a right-click) for Edit and Delete (11-23, Shane: "I can't edit one after it was made")
  const row = (id, name, ic) => `<div class="bl-rw"><button type="button" class="bl-r" data-board="${esc(id)}"${(id === "all" ? !current : id === current) ? ' aria-current="true"' : ""}>
    <span class="bl-ic">${ic}</span><span class="bl-name">${esc(name)}</span><span class="bl-n">${countOf(id === "all" ? null : id) || ""}</span></button>${id === "all" ? "" : `<button type="button" class="bl-more" data-bl-more="${esc(id)}" title="Edit or delete ${esc(name)}" aria-label="More for ${esc(name)}">${icon("more", 14)}</button>`}</div>`
  const html = row("all", "All projects", B.boardIcon(null, 15)) +
    `<div class="bl-h">Boards<button type="button" class="bl-new" data-bl-new title="New board" aria-label="New board">${icon("plus", 13)}</button></div>` +
    (views.length ? views.map((v) => row(v.id, v.name, boardIconHtml(v, { boards, agents }, 15))).join("") : `<button type="button" class="bl-r bl-hint" data-bl-new><span class="bl-ic">${icon("plus", 14)}</span><span class="bl-name">New board</span></button>`)
  if (nav.dataset.html !== html) { nav.innerHTML = html; nav.dataset.html = html }
  nav.onclick = (e) => {
    if (e.target.closest("[data-bl-new]")) return onNew?.()
    const more = e.target.closest("[data-bl-more]")
    if (more) return onMore?.(more.dataset.blMore, { anchor: more, align: "end" })
    const r = e.target.closest(".bl-r")
    if (r) onPick(r.dataset.board)
  }
  nav.oncontextmenu = (e) => {
    const r = e.target.closest(".bl-rw")?.querySelector("[data-bl-more]")
    if (!r || !onMore) return
    e.preventDefault()
    e.stopPropagation() // the page's own right-click menu (app.js, on the body) would replace it
    onMore(r.dataset.blMore, { x: e.clientX, y: e.clientY })
  }
}

if (!document.getElementById("bl-css")) {
  const s = document.createElement("style")
  s.id = "bl-css"
  s.textContent = `
.pj { height: 100%; display: flex; min-height: 0; }
.pj > .board { flex: 1; min-width: 0; }
.bl { display: none; flex: none; width: 216px; padding: 2px 0 24px 24px; overflow-y: auto; flex-direction: column; gap: 2px; }
.pj.bl-on .bl { display: flex; }
.bl-r { display: flex; align-items: center; gap: 9px; width: 100%; border: 0; background: none; padding: 7px 10px; border-radius: 8px; font: inherit; font-size: 13.5px; color: var(--ink-2, var(--ink)); text-align: left; }
.bl-r:hover { background: rgba(20,20,22,.05); }
.bl-rw { position: relative; }
.bl-more { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 24px; height: 24px; border: 0; border-radius: 6px; background: none; color: var(--ink-3); display: grid; place-items: center; opacity: 0; transition: opacity .12s; }
.bl-rw:hover .bl-more, .bl-more:focus-visible, .bl-more[aria-expanded="true"] { opacity: 1; }
.bl-rw:hover .bl-n { visibility: hidden; }
.bl-more:hover { background: rgba(20,20,22,.08); color: var(--ink); }
.bl-ic img, .bl-ic .bv-emoji { display: block; }
.bl-r[aria-current="true"] { background: var(--card); box-shadow: var(--shadow); color: var(--ink); font-weight: 500; }
.bl-ic { display: inline-flex; color: var(--ink-3); flex: none; }
.bl-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bl-n { flex: none; font-size: 12px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.bl-h { display: flex; align-items: center; justify-content: space-between; margin: 14px 0 2px; padding: 0 6px 0 10px; height: 24px; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3); }
.bl-new { width: 22px; height: 22px; border: 0; border-radius: 6px; background: none; color: var(--ink-3); display: grid; place-items: center; }
.bl-new:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.bl-hint .bl-name { color: var(--ink-3); }
.bl-tog { display: inline-grid; place-items: center; width: 30px; height: 30px; margin: 0 2px 0 -8px; border: 0; border-radius: 8px; background: none; color: var(--ink-3); vertical-align: middle; }
.bl-tog:hover { background: rgba(20,20,22,.05); color: var(--ink); }
.bl-tog[aria-expanded="true"] { color: var(--ink); }
.bl-tog + .board-pick { margin-left: 0; }
/* a phone has the picker alone: the list would take half the screen */
@media (max-width: 760px) { .bl, .bl-tog { display: none !important; } }
`
  document.head.append(s)
}
