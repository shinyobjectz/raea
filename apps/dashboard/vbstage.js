// Ideate's stage (Shane, 12-02: "on the left side … turn that into essentially an artifacts list … views I might ask
// for … it should feel like this open canvas of possibility … an animated audio-visual experience, not a UI
// experience"). The session's views of the work are listed down the left (the brief, the deck, the storyboard, a mood
// board, a rough cut, a 3D scene: whatever has been asked for), and one is on the stage at a time, big. A view comes
// on with a camera's move (the last one recedes, the next rises out of its place in the list); a view being made shows
// it, and so does work running in the background, in the list under the views ("Working").
//
//   const st = stage(rail, screen, { onFocus })
//   st.put(kind, { title, sub, state })  a view listed (made if new); state "making" | "ready" | "failed"
//   st.slot(kind)                        its element on the stage, to draw into
//   st.focus(kind, { by })               on the stage; by "them" holds the agent's own moves back for a while
//   st.focused()  st.kinds()  st.listed()  st.empty()   put(kind, { hidden: true }) keeps a view unlisted
//   st.work(id, { label, sub, state, onStop })   a row under Working; state "running" | "done" | "failed"; null removes
//   st.working(n)   other work going (tasks, the workspace agent), so Working shows; its heading calls onWorking
import { esc } from "/app.js"

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
/** the order views are listed in: the way work goes, from words to pictures to the place itself */
export const ORDER = ["brief", "deck", "board", "storyboard", "cut", "scene", "agent", "work"]
export const NAMES = { brief: "Brief", deck: "Deck", board: "Mood board", storyboard: "Storyboard", work: "Working", cut: "Rough cut", scene: "3D scene", agent: "Workspace agent" }
const G = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
export const GLYPHS = {
  brief: G(`<path d="M7 3.5h7l4.5 4.5v11A1.5 1.5 0 0117 20.5H7A1.5 1.5 0 015.5 19V5A1.5 1.5 0 017 3.5z"/><path d="M8.5 12.5h7M8.5 16h5"/>`),
  deck: G(`<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8.5 20.5h7M12 17v3.5"/>`),
  board: G(`<rect x="3.5" y="3.5" width="7" height="9" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.2"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.2"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.2"/>`),
  storyboard: G(`<rect x="3" y="5.5" width="8" height="5.5" rx="1"/><rect x="13" y="5.5" width="8" height="5.5" rx="1"/><rect x="3" y="13.5" width="8" height="5.5" rx="1"/><rect x="13" y="13.5" width="8" height="5.5" rx="1"/>`),
  cut: G(`<rect x="3" y="5" width="18" height="11" rx="1.5"/><path d="M10.5 8.5v4l3.5-2z"/><path d="M3 19.5h18"/><path d="M8 18v3"/>`),
  scene: G(`<path d="M12 3.5l8 4.5v8l-8 4.5-8-4.5V8z"/><path d="M4 8l8 4.5L20 8M12 12.5V20.5"/>`),
  work: G(`<path d="M4 6.5h9M4 12h6M4 17.5h11"/><circle cx="18" cy="6.5" r="2"/><circle cx="14" cy="12" r="2"/>`),
  agent: G(`<circle cx="12" cy="12" r="8.5"/><path d="M8.5 13.5c.9 1.3 2 2 3.5 2s2.6-.7 3.5-2"/><path d="M9 9.5h.01M15 9.5h.01"/>`),
}
const STOP = `<svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`

export function stage(rail, screen, { onFocus, onWorking } = {}) {
  rail.innerHTML = `<ol class="vs-list" aria-label="Views of the work"></ol><section class="vs-work" hidden aria-label="Working"><button type="button" class="vs-wh" title="Everything that's working, as it goes">Working</button><ol class="vs-jobs" aria-live="polite"></ol></section>`
  const list = rail.querySelector(".vs-list"), jobs = rail.querySelector(".vs-jobs")
  rail.querySelector(".vs-wh").onclick = () => onWorking?.()
  const views = new Map()
  let on = null, heldUntil = 0
  function row(kind) {
    const v = views.get(kind)
    const li = document.createElement("li")
    li.dataset.kind = kind
    li.innerHTML = `<button type="button" class="vs-item"><span class="vs-g">${GLYPHS[kind] ?? ""}</span><span class="vs-t"><b></b><small></small></span><i class="vs-dot" aria-hidden="true"></i></button>`
    li.querySelector("button").onclick = () => focus(kind, { by: "them" })
    // in the order the work goes, wherever it was asked for
    const after = [...list.children].find((x) => ORDER.indexOf(x.dataset.kind) > ORDER.indexOf(kind))
    list.insertBefore(li, after ?? null)
    if (!still()) li.animate([{ opacity: 0, transform: "translateX(-14px)", filter: "blur(4px)" }, { opacity: 1, transform: "none", filter: "none" }], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" })
    v.li = li
  }
  function draw(kind) {
    const v = views.get(kind)
    if (!v.li) row(kind)
    v.li.querySelector("b").textContent = v.title || NAMES[kind] || kind
    v.li.querySelector("small").textContent = v.state === "making" ? "Making…" : v.state === "failed" ? "Didn't work" : v.sub || NAMES[kind] || ""
    v.li.dataset.state = v.state
    v.li.hidden = !!v.hidden
    v.li.querySelector("button").setAttribute("aria-current", String(on === kind))
    v.li.querySelector("button").setAttribute("aria-label", `${v.title || NAMES[kind]}: ${NAMES[kind] ?? kind}${v.state === "making" ? ", being made" : ""}`)
  }
  function put(kind, o = {}) {
    let v = views.get(kind)
    if (!v) {
      const el = document.createElement("div")
      el.className = "vs-slot"
      el.dataset.kind = kind
      el.hidden = true
      screen.append(el)
      v = { kind, el, title: "", sub: "", state: "ready", hidden: false }
      views.set(kind, v)
    }
    Object.assign(v, Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined)))
    draw(kind)
    bare()
    // a view taken off the list while it's up: the next one listed comes on
    if (v.hidden && on === kind) { on = null; v.el.hidden = true; const next = listed()[0]; if (next) focus(next.kind) }
    return v
  }
  /** on the stage: the last view recedes as the next one rises from its row in the list */
  function focus(kind, { by = "agent" } = {}) {
    // an unlisted view comes up only when they ask for it (what's working, from its heading)
    if (!views.has(kind) || (views.get(kind).hidden && by !== "them")) return false
    // what they picked stays up a while: the agent's own moves wait
    if (by === "them") heldUntil = Date.now() + 9000
    else if (Date.now() < heldUntil && on && on !== kind) { views.get(kind).li?.classList.add("vs-new"); setTimeout(() => views.get(kind)?.li?.classList.remove("vs-new"), 2400); return false }
    // the one that's up, picked again: still theirs to look at (what's risen over it makes way)
    if (on === kind) { if (by === "them") onFocus?.(kind, by); return true }
    const was = on ? views.get(on) : null, next = views.get(kind)
    on = kind
    for (const k of views.keys()) draw(k)
    next.el.hidden = false
    if (!still()) {
      const r = next.li?.getBoundingClientRect(), s = screen.getBoundingClientRect()
      const from = r ? `translate(${r.left + r.width / 2 - (s.left + s.width / 2)}px, ${r.top + r.height / 2 - (s.top + s.height / 2)}px) scale(.12)` : "scale(.94)"
      next.el.animate([{ opacity: 0, transform: from, filter: "blur(10px)", borderRadius: "40px" }, { opacity: 1, transform: "none", filter: "none", borderRadius: "0px" }], { duration: 620, easing: "cubic-bezier(.16,1,.3,1)" })
      if (was) was.el.animate([{ opacity: 1, transform: "none", filter: "none" }, { opacity: 0, transform: "scale(.96)", filter: "blur(6px)" }], { duration: 360, easing: "ease-in", fill: "none" }).finished.then(() => { if (on !== was.kind) was.el.hidden = true }, () => {})
      else for (const v of views.values()) if (v !== next) v.el.hidden = true
    } else for (const v of views.values()) v.el.hidden = v !== next
    screen.dataset.on = kind
    bare()
    onFocus?.(kind, by)
    return true
  }
  /** the views in the list, in its order (a view kept unlisted, like an empty brief, isn't one) */
  const listed = () => [...list.children].map((li) => views.get(li.dataset.kind)).filter((v) => v && !v.hidden)
  /** nothing listed and nothing opened: the stage is bare, and the voice has the room (an unlisted view they opened,
   *  What's working, shows even with nothing listed) */
  const bare = () => screen.closest(".vb")?.classList.toggle("bare", !listed().length && !(on && views.has(on)))
  function remove(kind) {
    const v = views.get(kind)
    if (!v) return
    v.li?.remove()
    v.el.remove()
    views.delete(kind)
    if (on === kind) { on = null; const k = listed()[0]?.kind; if (k) focus(k) }
    bare()
  }
  const rows = new Map()
  let others = 0
  function work(id, o) {
    let r = rows.get(id)
    if (o === null) {
      if (r) { r.li.classList.add("out"); setTimeout(() => r.li.remove(), still() ? 0 : 320); rows.delete(id) }
      rail.querySelector(".vs-work").hidden = !rows.size && !others
      return
    }
    if (!r) {
      const li = document.createElement("li")
      li.className = "vs-job"
      li.innerHTML = `<i class="vs-pulse" aria-hidden="true"></i><span class="vs-t"><b></b><small></small></span><button type="button" class="vs-stop" hidden aria-label="Stop" title="Stop">${STOP}</button><span class="vs-bar" aria-hidden="true"></span>`
      jobs.append(li)
      r = { li }
      rows.set(id, r)
    }
    Object.assign(r, o)
    r.li.dataset.state = r.state ?? "running"
    r.li.querySelector("b").textContent = r.label ?? ""
    r.li.querySelector("small").textContent = r.sub ?? ""
    const stop = r.li.querySelector(".vs-stop")
    stop.hidden = !r.onStop || r.state !== "running"
    stop.onclick = () => r.onStop?.()
    r.li.style.setProperty("--p", String(r.progress ?? 0))
    rail.querySelector(".vs-work").hidden = false
    // what's done goes after a moment; what failed stays until it's looked at
    if (r.state === "done") setTimeout(() => { if (rows.get(id) === r && r.state === "done") work(id, null) }, 4000)
  }
  return {
    put, focus, remove, work,
    slot: (kind) => views.get(kind)?.el ?? null,
    focused: () => on,
    kinds: () => [...views.keys()],
    listed,
    has: (kind) => views.has(kind),
    /** work the stage doesn't list itself (background tasks, the workspace agent): its heading shows while there is */
    working(n) { others = n; rail.querySelector(".vs-work").hidden = !rows.size && !others },
    empty: () => !listed().length,
  }
}

export const STAGE_CSS = `
.vs-rail { position: absolute; left: 18px; top: 72px; bottom: 150px; width: 212px; z-index: 3; display: flex; flex-direction: column; gap: 22px; overflow: auto; scrollbar-width: none; }
.vb.bare .vs-rail { opacity: 0; pointer-events: none; }
.vs-list, .vs-jobs { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.vs-item { width: 100%; display: flex; align-items: center; gap: 11px; padding: 9px 10px; border: 0; border-radius: 12px; background: none; color: var(--ink-3); text-align: left; cursor: pointer; position: relative; transition: background .2s, color .2s; }
.vs-item:hover, .vs-item:focus-visible { color: var(--ink); background: color-mix(in srgb, var(--ink) 5%, transparent); outline: none; }
.vs-item[aria-current="true"] { color: var(--ink); background: color-mix(in srgb, var(--ink) 8%, transparent); }
.vs-item[aria-current="true"]::before { content: ""; position: absolute; left: -10px; top: 12px; bottom: 12px; width: 2px; border-radius: 2px; background: var(--ink); }
.vs-g { flex: none; width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: color-mix(in srgb, var(--ink) 6%, transparent); }
.vs-item[aria-current="true"] .vs-g { background: var(--ink); color: var(--page); }
.vs-t { min-width: 0; flex: 1; display: grid; gap: 1px; }
.vs-t b { font: 550 13.5px/1.3 var(--sans); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vs-t small { font-size: 11.5px; color: var(--ink-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vs-dot { width: 6px; height: 6px; border-radius: 99px; flex: none; }
li[data-state="making"] .vs-dot { background: var(--vb-hue, var(--brand, #141416)); animation: vs-beat 1.2s ease-in-out infinite; }
li[data-state="making"] .vs-g { animation: vs-glow 2.4s ease-in-out infinite; }
li[data-state="failed"] small { color: var(--bad, #b42318); }
li.vs-new .vs-item { animation: vs-knock 1.2s ease 2; }
@keyframes vs-beat { 50% { opacity: .25; transform: scale(.6); } }
@keyframes vs-glow { 50% { box-shadow: 0 0 0 1px color-mix(in srgb, var(--vb-hue, var(--brand, #141416)) 60%, transparent), 0 0 22px color-mix(in srgb, var(--vb-hue, var(--brand, #141416)) 40%, transparent); } }
@keyframes vs-knock { 30% { background: color-mix(in srgb, var(--vb-hue, var(--brand, #141416)) 18%, transparent); } }
.vs-work[hidden] { display: none; }
.vs-wh { display: block; border: 0; background: none; cursor: pointer; padding: 0 10px 6px; font: 600 10.5px var(--sans); letter-spacing: .09em; text-transform: uppercase; color: var(--ink-4); }
.vs-wh::after { content: " · see all"; letter-spacing: 0; text-transform: none; font-weight: 500; opacity: 0; transition: opacity .2s; }
.vs-wh:hover, .vs-wh:focus-visible { color: var(--ink-2); outline: none; }
.vs-wh:hover::after, .vs-wh:focus-visible::after { opacity: 1; }
.vs-job { position: relative; display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; overflow: hidden; transition: opacity .3s, transform .3s; }
.vs-job.out { opacity: 0; transform: translateX(-8px); }
.vs-pulse { flex: none; width: 8px; height: 8px; margin: 0 4px 0 13px; border-radius: 99px; background: var(--ink-4); }
.vs-job[data-state="running"] .vs-pulse { background: var(--vb-hue, var(--brand, #141416)); box-shadow: 0 0 12px var(--vb-hue, var(--brand, #141416)); animation: vs-beat 1.4s ease-in-out infinite; }
.vs-job[data-state="done"] .vs-pulse { background: var(--ok, #16784a); }
.vs-job[data-state="failed"] .vs-pulse { background: var(--bad, #b42318); }
.vs-job .vs-t b { font-weight: 500; font-size: 12.5px; color: var(--ink-2); }
.vs-stop { flex: none; width: 22px; height: 22px; border: 0; border-radius: 99px; background: none; color: var(--ink-4); display: grid; place-items: center; cursor: pointer; }
.vs-stop:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink); }
.vs-stop[hidden] { display: none; }
.vs-bar { position: absolute; left: 10px; right: 10px; bottom: 2px; height: 1.5px; border-radius: 2px; background: linear-gradient(90deg, transparent, var(--vb-hue, var(--brand, #141416)), transparent); background-size: 40% 100%; background-repeat: no-repeat; opacity: 0; }
.vs-job[data-state="running"] .vs-bar { opacity: .8; animation: vs-sweep 1.6s linear infinite; }
@keyframes vs-sweep { from { background-position: -40% 0; } to { background-position: 140% 0; } }
.vs-slot { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; }
.vs-slot[hidden] { display: none; }
@media (prefers-reduced-motion: reduce) { .vs-dot, .vs-g, .vs-pulse, .vs-bar, .vs-item { animation: none !important; } }
`
