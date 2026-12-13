// One picture on its own canvas (canvas.js's open picture, for a still: a storyboard, a contact sheet, an image ad).
// 12-01, Shane: "images, storyboards etc should be in their own canvas so i can move, scroll and comment. i need a
// toolbar to leave comments if i want. i dont want just a big 'marks' panel: it should be like a video ... with a
// comments panel". So: the picture lies on a canvas that pans (drag, the wheel, Space and drag) and zooms (pinch, ⌘ or
// Ctrl and the wheel, + and −, Fit); a tool bar under it picks Move (V), Comment (C: a click is a point) or Region (B:
// a drag is a box); a comment is written beside its mark; and the side is Comments, as a video's is: each with its
// number, a click finds its mark, and one about the whole picture is written at the bottom.
//   pictureView(body, { src, notes() -> [...], add(mark, text, tags), remove(id), sendHtml() -> html, guide?(stage, img) -> off })
//     -> { show(), busy() -> bool, key(e) -> bool, destroy() }
//   mark: { pin: {x, y} } | { box: {x, y, w, h} } | {} (the whole picture); fractions of the picture, from its top left
import { esc } from "/base.js"
import { glyph } from "/glyphs.js"
import { tagsOf } from "/canvasnote.js"

const MIN = 0.05, MAX = 8
// where a mark lies, exactly (canvasnote.js's pct is whole percents, for words: 12 px out on a zoomed storyboard)
const pct = (v) => `${+(v * 100).toFixed(3)}%`
const TOOLS = [["move", "Move", "V", "pointer"], ["comment", "Comment", "C", "comment"], ["box", "Region", "B", "box"]]

export function pictureView(body, { src, notes, add, remove, sendHtml, guide }) {
  body.innerHTML = `<div class="pcv-stage" tabindex="0" data-tool="move" aria-label="The picture, on a canvas">
      <div class="pcv-world"><img src="${esc(src)}" alt="" draggable="false"><div class="cv-marks"></div></div>
      <div class="pcv-bar" role="toolbar" aria-label="Tools">
        ${TOOLS.map(([t, name, k, g]) => `<button type="button" data-tool="${t}" aria-pressed="${t === "move"}" title="${name} (${k})" aria-label="${name}">${glyph(g, 16)}</button>`).join("")}
        <i></i>
        <button type="button" data-z="-" title="Zoom out (−)" aria-label="Zoom out">−</button>
        <button type="button" data-z="1" class="pcv-pct" title="Actual size (1)">100%</button>
        <button type="button" data-z="+" title="Zoom in (+)" aria-label="Zoom in">+</button>
        <button type="button" data-z="fit" title="Fit the picture (F)">Fit</button>
      </div>
    </div>
    <section class="pcv-side" aria-label="Comments">
      <header><b>Comments</b><span class="pcv-n"></span></header>
      <ol class="pcv-list"></ol>
      <footer>
        <form class="pcv-all"><textarea rows="2" placeholder="Comment on the whole picture" aria-label="A comment on the whole picture"></textarea><button type="submit" disabled title="Add it (Enter)" aria-label="Add the comment">${glyph("arrowUpRight", 15)}</button></form>
        <div class="pcv-send"></div>
      </footer>
    </section>`
  const stage = body.querySelector(".pcv-stage"), world = body.querySelector(".pcv-world"), img = world.querySelector("img")
  const marks = world.querySelector(".cv-marks"), list = body.querySelector(".pcv-list"), bar = body.querySelector(".pcv-bar")
  let k = 1, x = 0, y = 0, tool = "move", touched = false, sel = null, say = null
  const size = () => ({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 })
  const unguide = guide?.(stage, img)

  const place = () => {
    world.style.transform = `translate(${x}px,${y}px) scale(${k})`
    world.style.setProperty("--k", k)
    bar.querySelector(".pcv-pct").textContent = `${Math.round(k * 100)}%`
    // the frame guides are laid over the picture's place on screen: said again as it moves
    if (unguide) img.dispatchEvent(new Event("load"))
    if (say) seat()
  }
  const fit = () => {
    const r = stage.getBoundingClientRect(), { w, h } = size()
    if (r.width < 40 || r.height < 40) return
    // room for the tool bar under it; never blown past its own size
    k = Math.max(MIN, Math.min(1, (r.width - 64) / w, (r.height - 120) / h))
    x = (r.width - w * k) / 2
    y = Math.max(24, (r.height - 56 - h * k) / 2)
    place()
  }
  const zoom = (to, cx, cy) => {
    const r = stage.getBoundingClientRect()
    const px = cx ?? r.width / 2, py = cy ?? r.height / 2, k2 = Math.max(MIN, Math.min(MAX, to))
    x = px - ((px - x) / k) * k2
    y = py - ((py - y) / k) * k2
    k = k2
    touched = true
    place()
  }
  const setTool = (t) => {
    tool = t
    stage.dataset.tool = t
    bar.querySelectorAll("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === t)))
  }
  /** where a pointer is on the picture, as fractions of it (null off it) */
  const at = (e, clamp = false) => {
    const r = stage.getBoundingClientRect(), { w, h } = size()
    const fx = (e.clientX - r.left - x) / k / w, fy = (e.clientY - r.top - y) / k / h
    if (!clamp && (fx < 0 || fx > 1 || fy < 0 || fy > 1)) return null
    return { x: Math.min(1, Math.max(0, fx)), y: Math.min(1, Math.max(0, fy)) }
  }

  const show = () => {
    const ns = notes(), { w, h } = size()
    Object.assign(world.style, { width: `${w}px`, height: `${h}px` })
    marks.innerHTML = ns.map((n, j) => n.box
      ? `<i class="cv-box${n.id === sel ? " on" : ""}" style="left:${pct(n.box.x)};top:${pct(n.box.y)};width:${pct(n.box.w)};height:${pct(n.box.h)}"><em>${j + 1}</em></i>`
      : n.pin ? `<i class="cv-pin${n.id === sel ? " on" : ""}" style="left:${pct(n.pin.x)};top:${pct(n.pin.y)}"><em>${j + 1}</em></i>` : "").join("")
    body.querySelector(".pcv-n").textContent = ns.length ? String(ns.length) : ""
    list.innerHTML = ns.length
      ? ns.map((n, j) => `<li class="${n.id === sel ? "on" : ""}" data-id="${esc(n.id)}"><button type="button" class="pcv-go" title="${n.box || n.pin ? "Show it on the picture" : "About the whole picture"}"><span class="cv-num">${j + 1}</span><div><small>${n.box ? "A region" : n.pin ? "A point" : "The whole picture"}</small><p>${esc(n.text)}</p>${n.tags?.length ? `<p class="cv-tags">${n.tags.map((t) => `<span>#${esc(t)}</span>`).join("")}</p>` : ""}</div></button><button type="button" class="pcv-rm" data-rm="${esc(n.id)}" aria-label="Remove comment ${j + 1}" title="Remove">${glyph("x", 13)}</button></li>`).join("")
      : `<li class="pcv-none"><b>No comments yet</b><span>Pick ${glyph("comment", 13)} Comment (C) and click the picture, ${glyph("box", 13)} Region (B) and drag over a part of it, or write about the whole picture below.</span></li>`
    body.querySelector(".pcv-send").innerHTML = sendHtml()
  }

  // a comment is written beside its mark, and follows it as the canvas moves
  const seat = () => {
    const { w, h } = size(), m = say.mark, r = stage.getBoundingClientRect(), f = say.form
    const px = x + (m.box ? m.box.x + m.box.w : m.pin.x) * w * k + 14, py = y + (m.box ? m.box.y : m.pin.y) * h * k - 8
    const left = px + f.offsetWidth > r.width - 12 ? x + (m.box ? m.box.x : m.pin.x) * w * k - f.offsetWidth - 14 : px
    Object.assign(f.style, { left: `${Math.max(12, Math.min(r.width - f.offsetWidth - 12, left))}px`, top: `${Math.max(12, Math.min(r.height - f.offsetHeight - 68, py))}px` })
  }
  const endSay = () => { say?.form.remove(); say?.ghost?.remove(); say = null }
  function write(mark, ghost) {
    endSay()
    const form = document.createElement("form")
    form.className = "pcv-say"
    form.innerHTML = `<textarea name="text" rows="3" placeholder="${mark.box ? "What about this part?" : "What about this spot?"}" aria-label="Your comment" required></textarea>
      <input name="tags" placeholder="Tags, if it has a name: #logo #hand" aria-label="Tags" autocomplete="off">
      <div><button type="button" data-cancel>Cancel</button><button type="submit" class="cv-send">Comment</button></div>`
    stage.append(form)
    say = { form, mark, ghost }
    seat()
    form.querySelector("textarea").focus()
    const done = () => {
      const text = form.querySelector("textarea").value.trim()
      if (!text) return
      const n = add(mark, text, tagsOf(form.querySelector("input").value))
      sel = n?.id ?? null
      endSay()
      show()
    }
    form.onsubmit = (e) => { e.preventDefault(); done() }
    form.querySelector("[data-cancel]").onclick = () => { endSay(); stage.focus() }
    form.addEventListener("keydown", (e) => {
      e.stopPropagation()
      if (e.key === "Escape") { endSay(); stage.focus() }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); done() }
    })
    form.addEventListener("pointerdown", (e) => e.stopPropagation())
  }

  // the pointer: Move pans; Comment drops a point; Region drags a box; Space and a drag pans whatever the tool
  let drag = null, space = false
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".pcv-bar, .pcv-say")) return
    stage.focus()
    const pan = tool === "move" || space
    const p = pan ? null : at(e)
    if (!pan && !p) return
    endSay()
    stage.setPointerCapture(e.pointerId)
    drag = pan ? { pan: true, sx: e.clientX, sy: e.clientY, x, y } : { p, moved: false }
    if (pan) stage.classList.add("panning")
    else if (tool === "box") { drag.ghost = document.createElement("i"); drag.ghost.className = "cv-box ghost"; marks.append(drag.ghost) }
  })
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return
    if (drag.pan) { x = drag.x + e.clientX - drag.sx; y = drag.y + e.clientY - drag.sy; touched = true; return place() }
    if (!drag.ghost) return
    const q = at(e, true), s = drag.p
    Object.assign(drag.ghost.style, { left: pct(Math.min(s.x, q.x)), top: pct(Math.min(s.y, q.y)), width: pct(Math.abs(q.x - s.x)), height: pct(Math.abs(q.y - s.y)) })
  })
  // the point being written about, shown till its comment is added or let go
  const draftPin = (pt) => { const g = document.createElement("i"); g.className = "cv-pin ghost"; Object.assign(g.style, { left: pct(pt.x), top: pct(pt.y) }); g.innerHTML = "<em></em>"; marks.append(g); return g }
  const up = (e) => {
    const d = drag
    drag = null
    stage.classList.remove("panning")
    if (!d || d.pan) return
    if (!d.ghost) return write({ pin: d.p }, draftPin(d.p))
    const q = at(e, true), s = d.p, w = Math.abs(q.x - s.x), h = Math.abs(q.y - s.y)
    // a drag too small to be a part of it is a point
    if (w < 0.015 || h < 0.015) { d.ghost.remove(); return write({ pin: s }, draftPin(s)) }
    write({ box: { x: Math.min(s.x, q.x), y: Math.min(s.y, q.y), w, h } }, d.ghost)
  }
  stage.addEventListener("pointerup", up)
  stage.addEventListener("pointercancel", () => { drag?.ghost?.remove(); drag = null; stage.classList.remove("panning") })
  stage.addEventListener("wheel", (e) => {
    if (e.target.closest(".pcv-say")) return
    e.preventDefault()
    const r = stage.getBoundingClientRect()
    // a pinch arrives as Ctrl and the wheel
    if (e.ctrlKey || e.metaKey) return zoom(k * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
    x -= e.deltaX; y -= e.deltaY; touched = true
    place()
  }, { passive: false })
  bar.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tool]")?.dataset.tool, z = e.target.closest("[data-z]")?.dataset.z
    if (t) setTool(t)
    else if (z === "fit") { touched = false; fit() }
    else if (z === "1") zoom(1)
    else if (z) zoom(k * (z === "+" ? 1.25 : 0.8))
    stage.focus()
  })

  // the side: a click finds a comment's mark, brought into view when it's off the canvas
  list.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]"), li = e.target.closest("li[data-id]")
    if (rm) { remove(rm.dataset.rm); if (sel === rm.dataset.rm) sel = null; return show() }
    if (!li) return
    sel = sel === li.dataset.id ? null : li.dataset.id
    const n = notes().find((m) => m.id === sel), m = n?.box ? { x: n.box.x + n.box.w / 2, y: n.box.y + n.box.h / 2 } : n?.pin
    if (m) {
      const r = stage.getBoundingClientRect(), { w, h } = size(), sx = x + m.x * w * k, sy = y + m.y * h * k
      if (sx < 40 || sx > r.width - 40 || sy < 40 || sy > r.height - 96) { x += r.width / 2 - sx; y += (r.height - 56) / 2 - sy; touched = true; place() }
    }
    show()
  })
  const all = body.querySelector(".pcv-all"), text = all.querySelector("textarea")
  text.oninput = () => { all.querySelector("button").disabled = !text.value.trim() }
  const addAll = () => { const t = text.value.trim(); if (!t) return; const n = add({}, t, []); sel = n?.id ?? null; text.value = ""; text.oninput(); show(); stage.focus({ preventScroll: true }) }
  all.onsubmit = (e) => { e.preventDefault(); addAll() }
  text.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); addAll() } })

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (!touched) fit(); else place() }) : null
  ro?.observe(stage)
  img.addEventListener("load", () => { if (!world.style.width || world.style.width === "1px") { show(); if (!touched) fit() } })
  const keyup = (e) => { if (e.key === " ") { space = false; stage.classList.remove("space") } }
  addEventListener("keyup", keyup)
  show()
  if (img.complete && img.naturalWidth) fit()
  requestAnimationFrame(() => stage.focus({ preventScroll: true }))

  return {
    show,
    /** a comment is being written: its keys are its own */
    busy: () => !!say,
    /** a key for the canvas (the tools, the zoom, Space to pan); true when it took it */
    key(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return false
      const kk = e.key.toLowerCase()
      if (e.key === " ") { space = true; stage.classList.add("space"); return true }
      if (e.key === "Escape" && tool !== "move") { setTool("move"); return true }
      const t = { v: "move", c: "comment", b: "box" }[kk]
      if (t) { setTool(t); return true }
      if (e.key === "+" || e.key === "=") { zoom(k * 1.25); return true }
      if (e.key === "-") { zoom(k * 0.8); return true }
      if (kk === "f" || e.key === "0") { touched = false; fit(); return true }
      if (e.key === "1") { zoom(1); return true }
      return false
    },
    destroy() { ro?.disconnect(); unguide?.(); removeEventListener("keyup", keyup) },
  }
}

const css = document.createElement("style")
css.textContent = `
.pcv-stage { flex: 1; min-width: 0; position: relative; overflow: hidden; outline: none; touch-action: none; user-select: none; cursor: grab; background: color-mix(in srgb, var(--ink) 4%, var(--page)); background-image: radial-gradient(color-mix(in srgb, var(--ink) 11%, transparent) 1px, transparent 1px); background-size: 22px 22px; }
.pcv-stage.panning, .pcv-stage.space.panning { cursor: grabbing; }
.pcv-stage[data-tool="comment"], .pcv-stage[data-tool="box"] { cursor: default; }
.pcv-stage[data-tool="comment"] .cv-marks, .pcv-stage[data-tool="box"] .cv-marks { cursor: crosshair; }
.pcv-stage.space, .pcv-stage.space .cv-marks { cursor: grab; }
.pcv-world { position: absolute; left: 0; top: 0; width: 1px; height: 1px; transform-origin: 0 0; box-shadow: 0 1px 2px rgba(0,0,0,.18), 0 12px 40px rgba(0,0,0,.22); }
.pcv-world img { display: block; width: 100%; height: 100%; pointer-events: none; }
.pcv-world .cv-marks { position: absolute; inset: 0; }
/* a mark keeps its size on screen however far the picture is zoomed */
.pcv-world .cv-box { border-width: calc(2px / var(--k, 1)); border-radius: calc(3px / var(--k, 1)); }
.pcv-world .cv-pin em, .pcv-world .cv-box em { transform: scale(calc(1 / var(--k, 1))); transform-origin: 50% 50%; }
.pcv-world .cv-box em { transform-origin: 0 100%; left: 0; top: auto; bottom: calc(100% + 2px / var(--k, 1)); }
.pcv-world .on em { box-shadow: 0 0 0 3px #fff, 0 0 0 5px #ffcc00; }
.pcv-world .cv-box.on { background: rgba(255,204,0,.22); }
.pcv-bar { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 2px; padding: 4px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 6px 22px rgba(0,0,0,.18); cursor: default; }
.pcv-bar button { min-width: 32px; height: 30px; padding: 0 7px; display: inline-grid; place-items: center; border: 0; border-radius: 8px; background: none; color: var(--ink-2); font: 500 13px var(--sans, system-ui); font-variant-numeric: tabular-nums; }
.pcv-bar button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink); }
.pcv-bar button[aria-pressed="true"] { background: var(--ink); color: var(--page); }
.pcv-bar button:focus-visible, .pcv-side button:focus-visible { outline: 2px solid var(--accent, #f0612e); outline-offset: 1px; }
.pcv-bar .pcv-pct { min-width: 50px; }
.pcv-bar i { width: 1px; height: 18px; margin: 0 4px; background: var(--line); }
.pcv-say { position: absolute; width: 300px; display: grid; gap: 8px; padding: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 10px 32px rgba(0,0,0,.24); font: 13.5px var(--sans, system-ui); cursor: default; z-index: 2; }
.pcv-say textarea, .pcv-say input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--page); color: var(--ink); font: inherit; resize: none; }
.pcv-say input { font-size: 12.5px; }
.pcv-say div { display: flex; justify-content: flex-end; gap: 8px; } .pcv-say [data-cancel] { border: 0; background: none; color: var(--ink-2); font: inherit; }
.pcv-side { width: 320px; flex: none; display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--line); background: var(--page); font: 13.5px/1.45 var(--sans, system-ui); }
.pcv-side header { display: flex; align-items: baseline; gap: 8px; padding: 14px 16px 10px; } .pcv-side header b { font-size: 14px; } .pcv-n { color: var(--ink-3); font-variant-numeric: tabular-nums; }
.pcv-list { flex: 1; min-height: 0; overflow: auto; margin: 0; padding: 0 8px 8px; list-style: none; display: grid; align-content: start; gap: 2px; }
.pcv-list li { display: flex; align-items: start; border-radius: 10px; }
.pcv-list li:hover, .pcv-list li.on { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.pcv-go { flex: 1; min-width: 0; display: flex; gap: 10px; align-items: start; padding: 9px 4px 9px 8px; border: 0; background: none; color: var(--ink); font: inherit; text-align: left; border-radius: 10px; }
.pcv-go > div { flex: 1; min-width: 0; } .pcv-go p { margin: 0; overflow-wrap: anywhere; } .pcv-go small { display: block; color: var(--ink-3); font-size: 12px; }
.pcv-go .cv-tags { margin-top: 3px; color: var(--ink-2); font-size: 12.5px; display: flex; flex-wrap: wrap; gap: 6px; }
.pcv-rm { flex: none; width: 26px; height: 26px; margin: 7px 4px 0 0; display: inline-grid; place-items: center; border: 0; border-radius: 7px; background: none; color: var(--ink-3); opacity: 0; }
.pcv-list li:hover .pcv-rm, .pcv-rm:focus-visible { opacity: 1; } .pcv-rm:hover { background: color-mix(in srgb, var(--ink) 10%, transparent); color: var(--ink); }
.pcv-none { display: grid !important; gap: 4px; padding: 18px 8px; color: var(--ink-3); } .pcv-none:hover { background: none !important; }
.pcv-none b { color: var(--ink-2); font-weight: 600; } .pcv-none .ui-ico { vertical-align: -2px; color: var(--ink-2); }
.pcv-side footer { display: grid; gap: 10px; padding: 10px 12px 14px; border-top: 1px solid var(--line); }
.pcv-all { display: flex; align-items: end; gap: 6px; padding: 8px 8px 8px 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
.pcv-all:focus-within { border-color: color-mix(in srgb, var(--ink) 40%, var(--line)); }
.pcv-all textarea { flex: 1; min-width: 0; border: 0; outline: none; resize: none; background: none; color: var(--ink); font: inherit; padding: 2px 0; }
.pcv-all button { flex: none; width: 30px; height: 30px; display: inline-grid; place-items: center; border: 0; border-radius: 9px; background: var(--ink); color: var(--page); }
.pcv-all button:disabled { opacity: .3; }
.pcv-send:empty { display: none; } .pcv-send .cv-send { width: 100%; height: 34px; }
@media (max-width: 760px) { .pcv-side { width: 100%; max-height: 42%; border-left: 0; border-top: 1px solid var(--line); } }
@media (prefers-reduced-motion: no-preference) { .pcv-bar button { transition: background-color .12s, color .12s; } }
`
document.head.append(css)
