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

/* ---------- an empty board: two projects looping across its real columns (11-23, Shane: "a couple cards moving across
   the kanban, simple but makes it clear"). Laid over the board, measured from its columns, and gone with the first
   real project. ---------- */
let ghostFit = null
export function ghosts(root, on) {
  const layer = root?.querySelector(".kb-ghosts")
  if (!on) { layer?.remove(); ghostFit?.disconnect(); ghostFit = null; return }
  if (!layer) {
    root.insertAdjacentHTML("beforeend", `<div class="kb-ghosts" aria-hidden="true">${["a", "b"].map((k) => `<span class="kb-ghost ${k}"><b></b><i></i><i></i><em></em></span>`).join("")}</div>`)
    ghostFit = new ResizeObserver(() => fitGhosts(root))
    ghostFit.observe(root)
  }
  fitGhosts(root)
}
function fitGhosts(root) {
  const layer = root?.querySelector(".kb-ghosts")
  const cols = root?.querySelectorAll(".pj-col")
  if (!layer || cols?.length < 2) return
  const box = root.getBoundingClientRect(), a = cols[0].getBoundingClientRect(), b = cols[1].getBoundingClientRect()
  const made = cols[0].querySelector(".new-card")?.getBoundingClientRect()
  layer.style.setProperty("--x", `${a.left - box.left + root.scrollLeft + 8}px`)
  layer.style.setProperty("--w", `${a.width - 16}px`)
  layer.style.setProperty("--step", `${b.left - a.left}px`)
  layer.style.setProperty("--y", `${(made ? made.bottom : a.top + 90) - box.top + 10}px`)
}
