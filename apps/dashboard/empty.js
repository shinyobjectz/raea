// Empty states (Shane, 11-23: "clean animated and designed empty state components that visually and with some text
// quickly explain what this is for ... done minimalistically yet nuanced"). Each is a small drawing that shows the idea
// happening once and then rests on its last frame, a title of a few words, one line, and the page's "new" card.
// Monochrome; colour only on real logos and on the one mark that matters (a check, a cross). A page that redraws while
// one plays picks the motion up where it was (--t), so a refresh never restarts it; reduced motion shows the last frame.
//   empty({ art, title, line, action: { label, attr } })   art: sync, fingerprint, flow, board, trigger, inbox, drop
import { icon, logo } from "/ui.js"

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const started = new Map()

/** an empty state's HTML */
export function empty({ art, title, line = "", action = null, size = "" }) {
  style()
  // still on screen (a redraw): carry its motion on; else it plays from the start
  if (!document.querySelector(`.es[data-art="${art}"]`)) started.set(art, performance.now())
  const t = Math.round(performance.now() - (started.get(art) ?? performance.now()))
  return `<div class="es${size ? ` ${size}` : ""}" data-art="${art}" style="--t:-${t}ms">
    <div class="es-art" aria-hidden="true">${(ARTS[art] ?? ARTS.drop)()}</div>
    ${title ? `<h3>${esc(title)}</h3>` : ""}${line ? `<p>${esc(line)}</p>` : ""}
    ${action ? `<button type="button" class="es-new" ${action.attr ?? "data-new"}>${icon(action.icon ?? "plus", 15)}${esc(action.label)}</button>` : ""}
  </div>`
}

/** a dashed "new" card for a page's own grid or list (Shane: new is a card in line with the rest) */
export const newCard = (label, attr = "data-new", hint = "") => (style(), `<button type="button" class="new-card" ${attr}><i class="nc-plus">${icon("plus", 15)}</i><span class="nc-k"><b>${esc(label)}</b>${hint ? `<span>${esc(hint)}</span>` : ""}</span></button>`)

/* ---------- the drawings (320 x 160) ---------- */

const d = (ms) => `animation-delay:calc(var(--t) + ${ms}ms)`

/** files from the places a team keeps them, along edges into one library */
function sync() {
  const apps = [["drive", 34], ["dropbox", 80], ["frameio", 126]]
  const path = (y) => `M66 ${y} C150 ${y} 170 80 246 80`
  return `<svg viewBox="0 0 320 160">${apps.map(([, y], i) => `<path class="es-edge" pathLength="1" d="${path(y)}" style="${d(150 + i * 120)}"/>`).join("")}</svg>
    ${apps.map(([a, y], i) => `<span class="es-node app" style="left:30px;top:${y - 18}px;${d(i * 120)}">${logo(a, 20)}</span>`).join("")}
    ${apps.flatMap(([, y], i) => [0, 1].map((k) => `<span class="es-file" style="offset-path:path('${path(y)}');${d(700 + i * 160 + k * 420)}"></span>`)).join("")}
    <span class="es-node lib" style="left:246px;top:58px;${d(400)}">${icon("folder", 22)}<i class="es-count" style="${d(1900)}"></i></span>`
}

/** work marked good and bad, drawn together into one taste */
function fingerprint() {
  const cx = 160, cy = 80
  const ridges = Array.from({ length: 7 }, (_, i) => {
    const rx = 7 + i * 7.2, ry = 9 + i * 8.4, gap = 0.62 - i * 0.05
    const a0 = Math.PI / 2 + gap, a1 = Math.PI / 2 + 2 * Math.PI - gap * 0.55
    const pts = Array.from({ length: 49 }, (_, k) => {
      const a = a0 + ((a1 - a0) * k) / 48
      return `${(cx + rx * Math.cos(a) * (1 + 0.05 * Math.sin(3 * a + i))).toFixed(1)} ${(cy + ry * Math.sin(a)).toFixed(1)}`
    })
    return `<path class="es-ridge" pathLength="1" d="M${pts.join(" L")}" style="${d(500 + i * 110)}"/>`
  }).join("")
  const tile = (x, y, good, i, from) => `<g class="es-tile ${from}" style="${d(i * 110)}"><rect x="${x}" y="${y}" width="26" height="32" rx="6"/><circle cx="${x + 26}" cy="${y}" r="6.5" class="${good ? "ok" : "no"}"/><path class="mk" d="${good ? `M${x + 23} ${y} l2 2 l4 -4` : `M${x + 23.5} ${y - 2.5} l5 5 M${x + 28.5} ${y - 2.5} l-5 5`}"/></g>`
  const link = (x1, y1, i) => `<path class="es-edge thin" pathLength="1" d="M${x1} ${y1} Q${(x1 + cx) / 2} ${y1} ${x1 < cx ? cx - 58 : cx + 58} ${cy}" style="${d(1250 + i * 80)}"/>`
  return `<svg viewBox="0 0 320 160">${link(54, 52, 0)}${link(54, 108, 1)}${link(266, 52, 2)}${link(266, 108, 3)}${ridges}
    ${tile(24, 36, true, 0, "l")}${tile(24, 92, true, 1, "l")}${tile(270, 36, false, 2, "r")}${tile(270, 92, false, 3, "r")}</svg>`
}

/** how one kind of work goes: a piece of work carried from what starts it, through the agent making it and you
    signing it off, to delivered */
function flow() {
  const nodes = [["plug", "Starts"], ["bot", "Agent"], ["hand", "You"], ["check", "Delivered"]]
  const x = (i) => 34 + i * 72
  return `<svg viewBox="0 0 320 160"><path class="es-edge" pathLength="1" d="M52 70 H268" style="${d(250)}"/>
      <circle class="es-spin" pathLength="1" cx="124" cy="70" r="22" style="${d(1450)}"/></svg>
    ${nodes.map(([ic, say], i) => `<span class="es-node step${i === 3 ? " end" : ""}" style="left:${x(i)}px;top:52px;${d(i * 100)}">${icon(ic, 16)}</span><span class="es-say" style="left:${x(i) - 14}px;top:98px;${d(i * 100)}">${say}</span>`).join("")}
    <span class="es-doc" style="offset-path:path('M52 30 H268');${d(1100)}"><i style="${d(1500)}"></i><i style="${d(1700)}"></i><i style="${d(1900)}"></i></span>
    <span class="es-ok" style="left:${x(2) + 24}px;top:46px;${d(2550)}">${icon("check", 10)}</span>
    <span class="es-lit end" style="left:${x(3)}px;top:52px;${d(3200)}"></span>
    <span class="es-count" style="left:${x(3) + 29}px;top:47px;right:auto;${d(3300)}"></span>`
}

/** a project's card moving across the board to delivered */
function board() {
  const cols = [0, 1, 2]
  return `<svg viewBox="0 0 320 160">${cols.map((c) => `<g class="es-col" style="${d(c * 90)}"><rect x="${34 + c * 88}" y="22" width="76" height="116" rx="10"/><rect class="hd" x="${44 + c * 88}" y="32" width="${26 + c * 6}" height="6" rx="3"/></g>`).join("")}</svg>
    <span class="es-card" style="${d(450)}"><i></i><i></i><b class="es-done" style="${d(2100)}">${icon("check", 11)}</b></span>`
}

/** what starts a project: a form, a webhook, a schedule or a change in a tool */
function trigger() {
  const from = [["form", 26, "i"], ["plug", 68, "i"], ["clock", 110, "i"], ["trello", 26, "a"], ["slack", 110, "a"]]
  const pts = [[44, 26], [44, 68], [44, 110], [104, 14], [104, 122]]
  const path = ([x, y]) => `M${x + 16} ${y + 16} C${x + 90} ${y + 16} 190 80 238 80`
  return `<svg viewBox="0 0 320 160">${pts.map((p, i) => `<path class="es-edge thin" pathLength="1" d="${path(p)}" style="${d(200 + i * 90)}"/>`).join("")}</svg>
    ${from.map(([n, , k], i) => `<span class="es-node small" style="left:${pts[i][0]}px;top:${pts[i][1]}px;${d(i * 90)}">${k === "a" ? logo(n, 16) : icon(n, 15)}</span>`).join("")}
    <span class="es-pulse" style="offset-path:path('${path(pts[1])}');${d(1000)}"></span>
    <span class="es-proj" style="${d(1500)}">${icon("folder", 15)}<i></i></span>`
}

/** everything waiting for you, handled */
function inbox() {
  return `<span class="es-stack">${[0, 1, 2].map((i) => `<span class="es-row" style="top:${30 + i * 26}px;${d(300 + i * 260)}"><i></i><i></i></span>`).join("")}</span>
    <svg viewBox="0 0 320 160"><circle class="es-ring" pathLength="1" cx="160" cy="80" r="26" style="${d(1300)}"/><path class="es-tick" pathLength="1" d="M148 81 l8 8 l17 -18" style="${d(1650)}"/></svg>`
}

/** files dropped in */
function drop() {
  return `<svg viewBox="0 0 320 160"><rect class="es-zone" x="96" y="26" width="128" height="108" rx="14"/></svg>
    ${[-1, 0, 1].map((k, i) => `<span class="es-drop" style="left:${142 + k * 42}px;top:${56 + Math.abs(k) * 6}px;--r:${k * 6}deg;${d(200 + i * 160)}"></span>`).join("")}`
}

const ARTS = { sync, fingerprint, flow, board, trigger, inbox, drop }

/* ---------- styles ---------- */

let styled = false
function style() {
  if (styled || document.getElementById("es-css")) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="es-css">
.es { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 6vh 20px 40px; gap: 6px; }
.es.small { padding: 18px 10px; } .es.small .es-art { transform: scale(.72); margin: -22px 0 -26px; }
.es-art { position: relative; width: 320px; height: 160px; margin-bottom: 10px; }
.es-art > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.es h3 { margin: 0; font: 600 16px var(--sans); color: var(--ink); }
.es p { margin: 0; max-width: 380px; color: var(--ink-3); font-size: 13.5px; line-height: 1.5; }
.es-new { margin-top: 14px; display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 12px; border: 1.5px dashed var(--line); background: none; font: 600 13.5px var(--sans); color: var(--ink-2); cursor: pointer; transition: border-color .15s, color .15s, background .15s; }
.es-new:hover { border-color: var(--ink-3); color: var(--ink); background: var(--card); }
.es [style*="animation-delay"] { animation-duration: .6s; animation-timing-function: cubic-bezier(.16,1,.3,1); animation-fill-mode: both; }
.es-edge { fill: none; stroke: var(--line-2); stroke-width: 1.5; stroke-dasharray: 1; animation-name: es-draw; animation-duration: .9s !important; }
.es-edge.thin { stroke-width: 1.1; stroke: var(--line); }
@keyframes es-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
.es-node { position: absolute; width: 36px; height: 36px; border-radius: 11px; background: var(--card); box-shadow: 0 0 0 1px var(--line), 0 6px 14px -10px rgba(0,0,0,.4); display: grid; place-items: center; color: var(--ink-2); animation-name: es-pop; }
.es-node.small { width: 32px; height: 32px; border-radius: 10px; }
.es-node.lib { width: 44px; height: 44px; border-radius: 13px; color: var(--ink); }
.es-node.step { border-radius: 50%; } .es-node.end { color: var(--ink); }
@keyframes es-pop { from { opacity: 0; transform: scale(.6); } to { opacity: 1; transform: none; } }
.es-file { position: absolute; left: 0; top: 0; width: 9px; height: 11px; border-radius: 2px; background: var(--card); box-shadow: 0 0 0 1.2px var(--ink-3); offset-rotate: 0deg; animation-name: es-travel; animation-duration: 1.1s !important; animation-timing-function: cubic-bezier(.5,0,.3,1) !important; }
@keyframes es-travel { 0% { offset-distance: 0%; opacity: 0; } 12% { opacity: 1; } 88% { opacity: 1; } 100% { offset-distance: 100%; opacity: 0; } }
.es-count { position: absolute; right: -5px; top: -5px; width: 10px; height: 10px; border-radius: 50%; background: var(--ink-2); box-shadow: 0 0 0 2px var(--card); animation-name: es-pop; }
.es-ridge { fill: none; stroke: var(--ink-2); stroke-width: 1.6; stroke-linecap: round; stroke-dasharray: 1; animation-name: es-draw; animation-duration: 1.1s !important; }
.es-tile rect { fill: var(--card); stroke: var(--line-2); stroke-width: 1.2; } .es-tile circle.ok { fill: var(--ink-2); } .es-tile circle.no { fill: var(--ink-4); }
.es-tile .mk { fill: none; stroke: #fff; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.es-tile { transform-box: fill-box; animation-name: es-in-l; } .es-tile.r { animation-name: es-in-r; }
@keyframes es-in-l { from { opacity: 0; transform: translateX(-16px); } to { opacity: 1; transform: none; } }
@keyframes es-in-r { from { opacity: 0; transform: translateX(16px); } to { opacity: 1; transform: none; } }
.es-say { position: absolute; width: 64px; text-align: center; font-size: 11px; color: var(--ink-3); animation-name: es-fade; }
@keyframes es-fade { from { opacity: 0; } to { opacity: 1; } }
.es-pulse { position: absolute; left: 0; top: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--ink); offset-rotate: 0deg; animation-name: es-travel; animation-duration: 1.4s !important; animation-timing-function: linear !important; }
.es-lit { position: absolute; width: 36px; height: 36px; border-radius: 50%; box-shadow: 0 0 0 1.6px var(--ink); animation-name: es-lit; animation-duration: .7s !important; }
.es-lit.end { box-shadow: 0 0 0 1.6px var(--ink-2); }
@keyframes es-lit { from { opacity: 0; transform: scale(1.25); } 50% { opacity: 1; } to { opacity: 0; transform: scale(1); } }
.es-lit.end { animation-name: es-lit-stay; } @keyframes es-lit-stay { from { opacity: 0; transform: scale(1.25); } to { opacity: 1; transform: none; } }
.es-col rect { fill: var(--col); } .es-col .hd { fill: var(--line); } .es-col { animation-name: es-fade; }
.es-card { position: absolute; left: 42px; top: 50px; width: 60px; height: 40px; border-radius: 8px; background: var(--card); box-shadow: 0 0 0 1px var(--line), 0 8px 16px -12px rgba(0,0,0,.5); display: flex; flex-direction: column; gap: 5px; padding: 8px; box-sizing: border-box; animation-name: es-across; animation-duration: 1.9s !important; animation-timing-function: cubic-bezier(.65,0,.35,1) !important; }
.es-card i { display: block; height: 5px; border-radius: 3px; background: var(--line); } .es-card i + i { width: 60%; }
@keyframes es-across { 0% { opacity: 0; transform: translateY(8px); } 15% { opacity: 1; transform: none; } 45% { transform: translateX(88px); } 60% { transform: translateX(88px); } 100% { transform: translateX(176px); } }
.es-done { position: absolute; right: -6px; top: -6px; width: 16px; height: 16px; border-radius: 50%; background: var(--ink-2); color: #fff; display: grid; place-items: center; animation-name: es-pop; }
.es-proj { position: absolute; left: 236px; top: 58px; width: 56px; height: 44px; border-radius: 11px; background: var(--card); box-shadow: 0 0 0 1px var(--line), 0 8px 18px -12px rgba(0,0,0,.5); display: grid; place-items: center; color: var(--ink); animation-name: es-pop; }
.es-proj i { position: absolute; right: -4px; top: -4px; width: 9px; height: 9px; border-radius: 50%; background: var(--ink-2); box-shadow: 0 0 0 2px var(--card); }
.es-row { position: absolute; left: 100px; width: 120px; height: 20px; border-radius: 7px; background: var(--card); box-shadow: 0 0 0 1px var(--line); display: flex; align-items: center; gap: 6px; padding: 0 8px; box-sizing: border-box; animation-name: es-away; animation-duration: .7s !important; animation-timing-function: cubic-bezier(.7,0,.84,0) !important; }
.es-row i { height: 5px; border-radius: 3px; background: var(--line); flex: 1; } .es-row i + i { flex: .5; }
@keyframes es-away { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateX(46px); } }
.es-ring { fill: none; stroke: var(--ink-2); stroke-width: 1.8; stroke-dasharray: 1; animation-name: es-draw; transform: rotate(-90deg); transform-origin: 160px 80px; }
.es-tick { fill: none; stroke: var(--ink-2); stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; animation-name: es-draw; animation-duration: .45s !important; }
.es-zone { fill: none; stroke: var(--line-2); stroke-width: 1.4; stroke-dasharray: 5 5; }
.es-drop { position: absolute; width: 36px; height: 46px; border-radius: 7px; background: var(--card); box-shadow: 0 0 0 1px var(--line), 0 8px 16px -12px rgba(0,0,0,.45); transform: rotate(var(--r)); animation-name: es-fall; }
@keyframes es-fall { from { opacity: 0; transform: translateY(-26px) rotate(0deg); } to { opacity: 1; transform: rotate(var(--r)); } }
.es-doc { position: absolute; left: 0; top: 0; width: 24px; height: 30px; border-radius: 5px; background: var(--card); box-shadow: 0 0 0 1px var(--line-2), 0 6px 12px -8px rgba(0,0,0,.45); display: flex; flex-direction: column; justify-content: center; gap: 3px; padding: 0 5px; box-sizing: border-box; offset-rotate: 0deg; animation-name: es-carry; animation-duration: 2.8s !important; animation-timing-function: cubic-bezier(.65,0,.35,1) !important; }
.es-doc i { display: block; height: 2.5px; border-radius: 2px; background: var(--ink-2); transform-origin: left; animation-name: es-grow; animation-duration: .35s !important; } .es-doc i:nth-child(2) { width: 75%; } .es-doc i:nth-child(3) { width: 50%; }
@keyframes es-carry { 0% { offset-distance: 0%; opacity: 0; } 5% { opacity: 1; } 13% { offset-distance: 33.33%; } 38% { offset-distance: 33.33%; } 51% { offset-distance: 66.66%; } 63% { offset-distance: 66.66%; } 76%, 100% { offset-distance: 100%; opacity: 1; } }
@keyframes es-grow { from { transform: scaleX(0); } to { transform: none; } }
.es-spin { fill: none; stroke: var(--ink); stroke-width: 1.6; stroke-linecap: round; stroke-dasharray: .22 .78; transform-origin: 124px 70px; animation-name: es-spin; animation-duration: .75s !important; animation-iteration-count: 1; }
@keyframes es-spin { 0% { opacity: 0; transform: rotate(0); } 10% { opacity: 1; } 90% { opacity: 1; } 100% { opacity: 0; transform: rotate(720deg); } }
.es .es-spin { animation-duration: .7s !important; animation-timing-function: linear !important; }
.es-ok { position: absolute; width: 16px; height: 16px; border-radius: 50%; background: var(--ink); color: #fff; display: grid; place-items: center; box-shadow: 0 0 0 2px var(--card); animation-name: es-pop; }
@media (prefers-reduced-motion: reduce) { .es-spin { display: none; } }
@media (prefers-reduced-motion: reduce) { .es *, .es *::before { animation: none !important; } .es-file, .es-pulse, .es-row, .es-lit:not(.end) { display: none; } }
.new-card { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); font: inherit; color: var(--ink); text-align: left; cursor: pointer; box-shadow: 0 1px 0 rgba(20,20,22,.03); transition: box-shadow .18s, transform .18s, border-color .18s; }
.new-card .nc-plus { flex: none; width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--brand-fill, #141416); color: var(--on-brand, #fff); transition: transform .18s; }
.new-card .nc-k { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.new-card b { font-size: 14px; font-weight: 600; } .new-card .nc-k span { font-size: 12.5px; color: var(--ink-3); line-height: 1.35; }
.new-card:hover { border-color: var(--line-2); box-shadow: 0 8px 20px -14px rgba(20,20,22,.45); transform: translateY(-1px); } .new-card:hover .nc-plus { transform: rotate(90deg); }
.new-card:focus-visible { outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand, #141416) 22%, transparent); }
.new-card:active { transform: none; }
</style>`)
}
