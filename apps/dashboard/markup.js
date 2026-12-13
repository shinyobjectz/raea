// Markup on the picture (review.js): the layer laid exactly over the playing video, where a comment's pin sits and what
// was drawn for it shows. The tools, as the desktop app's review has them (docs/review.feature R1): Comment (C) pins a
// comment where you click; Pen (P), Arrow (A) and Box (B) draw on the frame, in one of three colours. What's drawn
// before the comment is written is its draft and goes with it. Points are kept as fractions of the picture (0 to 1),
// so they land in the same place at any size.
//   createMarkup(frame, video, { onPin(pt), onDraw(), onOpen(id) }) -> { tool, setTool(t), color, setColor(c), draft,
//     clearDraft(), undo(), show(list, t, playing, selected), snapshot(marks, pin) -> Promise<Blob|null>, destroy() }
//   list: [{ id, n, t, pin, marks, text }]   pin: [x, y]   a mark: { k: "pen"|"arrow"|"box", c, p: [[x, y], ...] }

export const COLORS = ["#ff4d2e", "#ffd23f", "#ffffff"]
const NS = "http://www.w3.org/2000/svg"
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

/** a mark as SVG in a 0..1 box (its strokes keep their width whatever the size) */
function markSvg(m, cls = "") {
  const P = m.p.map(([x, y]) => [x * 1000, y * 1000])
  const st = `stroke="${m.c}" fill="none" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"`
  if (m.k === "pen") return `<path class="${cls}" ${st} d="M${P.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join(" L")}"/>`
  const [a, b] = [P[0], P.at(-1)]
  if (m.k === "box") return `<rect class="${cls}" ${st} x="${Math.min(a[0], b[0])}" y="${Math.min(a[1], b[1])}" width="${Math.abs(b[0] - a[0])}" height="${Math.abs(b[1] - a[1])}" rx="6"/>`
  return `<g class="${cls}"><line ${st} x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/><path ${st} d="${head(a, b)}"/></g>`
}
/** an arrow's head at b, in the 1000-unit box (it's drawn with a non-uniform scale, so it's a little stretched: fine) */
function head(a, b) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 34
  const p = (d) => [b[0] - L * Math.cos(ang + d), b[1] - L * Math.sin(ang + d)].map((v) => v.toFixed(1)).join(" ")
  return `M${p(0.5)} L${b[0]} ${b[1]} L${p(-0.5)}`
}

export function createMarkup(frame, video, on = {}) {
  const layer = document.createElement("div")
  layer.className = "mk"
  layer.innerHTML = `<svg class="mk-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" xmlns="${NS}"><g class="mk-shown"></g><g class="mk-draft"></g><g class="mk-live"></g></svg><div class="mk-pins"></div>`
  frame.append(layer)
  const $ = (s) => layer.querySelector(s)
  let tool = "comment", color = COLORS[0], draft = [], pin = null, live = null

  // the layer sits on the video's own box (it's laid out with object-fit: contain and its own aspect, so its box is the picture)
  const place = () => {
    const f = frame.getBoundingClientRect(), v = video.getBoundingClientRect()
    if (!v.width) return
    Object.assign(layer.style, { left: `${v.left - f.left}px`, top: `${v.top - f.top}px`, width: `${v.width}px`, height: `${v.height}px` })
  }
  const ro = new ResizeObserver(place)
  ro.observe(frame)
  ro.observe(video)
  video.addEventListener("loadedmetadata", place)

  const at = (e) => {
    const r = layer.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const drawDraft = () => {
    $(".mk-draft").innerHTML = draft.map((m) => markSvg(m)).join("")
    drawPins()
  }
  layer.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".mk-pin")) return
    e.preventDefault()
    const p = at(e)
    if (tool === "comment") { pin = p; drawDraft(); on.onPin?.(p); return }
    layer.setPointerCapture(e.pointerId)
    live = { k: tool, c: color, p: [p] }
  })
  layer.addEventListener("pointermove", (e) => {
    if (!live) return
    const p = at(e)
    if (live.k === "pen") live.p.push(p)
    else live.p = [live.p[0], p]
    $(".mk-live").innerHTML = markSvg(live)
  })
  const end = () => {
    if (!live) return
    const m = live
    live = null
    $(".mk-live").innerHTML = ""
    // a tap isn't a drawing
    const [a, b] = [m.p[0], m.p.at(-1)]
    if (m.p.length < 2 || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) return
    if (m.k === "pen" && m.p.length > 3) m.p = m.p.filter((_, i) => i % 2 === 0 || i === m.p.length - 1)
    draft.push(m)
    drawDraft()
    on.onDraw?.()
  }
  layer.addEventListener("pointerup", end)
  layer.addEventListener("pointercancel", end)

  // the comments at this moment: their pins and what was drawn for them
  let list = [], selected = null
  function drawPins() {
    const pins = list.filter((x) => x.pin).map((x) => `<button class="mk-pin${x.id === selected ? " on" : ""}${x.pin[0] > 0.5 ? " l" : ""}" data-id="${esc(x.id)}" style="left:${x.pin[0] * 100}%;top:${x.pin[1] * 100}%" aria-label="Comment ${x.n}">${x.n}<span class="mk-tip">${esc(x.text)}</span></button>`)
    if (pin) pins.push(`<span class="mk-pin draft" style="left:${pin[0] * 100}%;top:${pin[1] * 100}%" aria-hidden="true"></span>`)
    $(".mk-pins").innerHTML = pins.join("")
  }
  $(".mk-pins").addEventListener("click", (e) => { const b = e.target.closest(".mk-pin[data-id]"); if (b) on.onOpen?.(b.dataset.id) })

  const api = {
    get tool() { return tool },
    setTool(t) { tool = t; layer.dataset.tool = t },
    get color() { return color },
    setColor(c) { color = c },
    get draft() { return { marks: draft.slice(), pin } },
    clearDraft() { draft = []; pin = null; drawDraft() },
    undo() { if (draft.length) draft.pop(); else pin = null; drawDraft(); on.onDraw?.() },
    /** the comments shown on the picture now: a pin shows from its moment for 1.5 s while playing, within 0.4 s when
     *  paused, and always when it's the one picked */
    show(all, t, playing, sel) {
      selected = sel
      list = all.filter((x) => x.t == null ? x.id === sel : x.id === sel || (playing ? t >= x.t && t < x.t + 1.5 : Math.abs(t - x.t) < 0.4))
      $(".mk-shown").innerHTML = list.flatMap((x) => (x.marks || []).map((m) => markSvg(m, x.id === sel ? "on" : ""))).join("")
      drawPins()
    },
    /** this frame with these marks drawn on it, as a JPEG the agent can look at (null when the video can't be read) */
    async snapshot(marks, p) {
      const w0 = video.videoWidth, h0 = video.videoHeight
      if (!w0) return null
      const s = Math.min(1, 1280 / Math.max(w0, h0)), W = Math.round(w0 * s), H = Math.round(h0 * s)
      const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d")
      try { g.drawImage(video, 0, 0, W, H); g.getImageData(0, 0, 1, 1) } catch { return null } // a video from another origin taints the canvas
      g.lineCap = g.lineJoin = "round"
      g.lineWidth = Math.max(3, W * 0.006)
      for (const m of marks) {
        g.strokeStyle = m.c
        const P = m.p.map(([x, y]) => [x * W, y * H]), [a, b] = [P[0], P.at(-1)]
        g.beginPath()
        if (m.k === "pen") P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        else if (m.k === "box") g.rect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))
        else {
          const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = Math.max(14, W * 0.03)
          g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1])
          g.moveTo(b[0] - L * Math.cos(ang + 0.5), b[1] - L * Math.sin(ang + 0.5)); g.lineTo(b[0], b[1]); g.lineTo(b[0] - L * Math.cos(ang - 0.5), b[1] - L * Math.sin(ang - 0.5))
        }
        g.stroke()
      }
      if (p) {
        g.fillStyle = COLORS[0]; g.strokeStyle = "#fff"; g.lineWidth = Math.max(2, W * 0.004)
        g.beginPath(); g.arc(p[0] * W, p[1] * H, Math.max(9, W * 0.016), 0, Math.PI * 2); g.fill(); g.stroke()
      }
      return await new Promise((r) => c.toBlob(r, "image/jpeg", 0.86))
    },
    destroy() { ro.disconnect(); layer.remove() },
  }
  api.setTool("comment")
  requestAnimationFrame(place)
  return api
}
