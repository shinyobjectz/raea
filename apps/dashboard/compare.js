// Two versions of a cut against each other, over the review's picture (review.js: the Compare button under it): side
// by side, or one over the other with a wipe to drag across. One transport drives both, so they stay on the same frame:
// play and pause together, one scrubber, frame steps; the second follows the first. Which version to compare with is a
// menu of the ad's other versions and the stop's earlier rounds.
//   openCompare(host, { a: { src, label }, options: [{ src, label }], at, onClose(t) }) -> { close(), key(e) -> handled }
import { dropdown } from "/ui.js"
import { glyph } from "/glyphs.js"
import { fmt } from "/player.js"

const FPS = 30
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const MODE_KEY = "raea.review.compare"

export function openCompare(host, o) {
  let mode = (() => { try { return localStorage.getItem(MODE_KEY) === "wipe" ? "wipe" : "side" } catch { return "side" } })()
  let b = o.options[0]
  let wipe = 50
  const el = document.createElement("div")
  el.className = "cmp"
  el.setAttribute("role", "dialog")
  el.setAttribute("aria-label", "Compare two versions")
  el.innerHTML = `
    <div class="cmp-bar">
      <span class="cmp-a">${esc(o.a.label)}</span><span class="cmp-vs">with</span>
      <button type="button" class="cmp-pick" aria-haspopup="menu"><span></span>${glyph("chevron", 13)}</button>
      <div class="cmp-seg" role="group" aria-label="How to compare">
        <button type="button" data-mode="side">Side by side</button><button type="button" data-mode="wipe">Wipe</button>
      </div>
      <span class="cmp-grow"></span>
      <button type="button" class="cmp-done">Done</button>
    </div>
    <div class="cmp-stage">
      <figure class="cmp-pane a"><video playsinline preload="auto" muted></video><figcaption></figcaption></figure>
      <figure class="cmp-pane b"><video playsinline preload="auto" muted></video><figcaption></figcaption></figure>
      <div class="cmp-handle" role="slider" tabindex="0" aria-label="Wipe between the two" aria-valuemin="0" aria-valuemax="100"><span>${glyph("left", 12)}${glyph("right", 12)}</span></div>
    </div>
    <div class="cmp-transport">
      <button type="button" class="pl-btn cmp-play" aria-label="Play (Space)">${glyph("playFill", 18)}</button>
      <span class="pl-time cmp-time"><b>0:00.0</b><span></span></span>
      <input class="cmp-scrub" type="range" min="0" max="1000" value="0" aria-label="Time">
      <button type="button" class="pl-btn cmp-mute" aria-label="Sound (M)">${glyph("muted", 18)}</button>
    </div>`
  host.append(el)
  const $ = (s) => el.querySelector(s)
  const va = $(".cmp-pane.a video"), vb = $(".cmp-pane.b video"), scrub = $(".cmp-scrub"), stage = $(".cmp-stage")
  const cors = (v, src) => { if (/\/f\/[\w-]+\/file-/.test(src)) v.crossOrigin = "anonymous"; else v.removeAttribute("crossorigin") }
  cors(va, o.a.src)
  va.src = o.a.src
  $(".cmp-pane.a figcaption").textContent = o.a.label
  const loadB = () => {
    const t = va.currentTime
    cors(vb, b.src)
    vb.src = b.src
    vb.addEventListener("loadedmetadata", () => { vb.currentTime = Math.min(t, vb.duration || t) }, { once: true })
    $(".cmp-pane.b figcaption").textContent = b.label
    $(".cmp-pick span").textContent = b.label
  }
  loadB()
  va.addEventListener("loadedmetadata", () => { if (o.at) va.currentTime = Math.min(o.at, va.duration || o.at) }, { once: true })

  const drawMode = () => {
    el.dataset.mode = mode
    el.querySelectorAll("[data-mode]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.mode === mode)))
    drawWipe()
  }
  const drawWipe = () => {
    $(".cmp-pane.b").style.clipPath = mode === "wipe" ? `inset(0 0 0 ${wipe}%)` : ""
    $(".cmp-handle").style.left = `${wipe}%`
    $(".cmp-handle").setAttribute("aria-valuenow", String(Math.round(wipe)))
  }
  drawMode()
  el.querySelectorAll("[data-mode]").forEach((x) => (x.onclick = () => { mode = x.dataset.mode; try { localStorage.setItem(MODE_KEY, mode) } catch {} drawMode() }))
  dropdown($(".cmp-pick"), () => o.options.map((x) => ({ label: x.label, checked: x === b, onSelect: () => { b = x; loadB() } })))

  // the wipe: drag anywhere on the picture, or the handle's arrow keys
  const wipeAt = (e) => { const r = stage.getBoundingClientRect(); wipe = Math.max(0, Math.min(100, (100 * (e.clientX - r.left)) / r.width)); drawWipe() }
  let dragging = false
  stage.addEventListener("pointerdown", (e) => { if (mode !== "wipe") return; dragging = true; stage.setPointerCapture(e.pointerId); wipeAt(e) })
  stage.addEventListener("pointermove", (e) => { if (dragging) wipeAt(e) })
  stage.addEventListener("pointerup", () => (dragging = false))
  $(".cmp-handle").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    e.preventDefault()
    e.stopPropagation()
    wipe = Math.max(0, Math.min(100, wipe + (e.key === "ArrowLeft" ? -5 : 5)))
    drawWipe()
  })

  // one transport: the second video follows the first
  let raf = 0
  const dur = () => (Number.isFinite(va.duration) ? va.duration : 0)
  const follow = () => { if (vb.readyState >= 1 && Math.abs(vb.currentTime - va.currentTime) > 1 / FPS) vb.currentTime = Math.min(va.currentTime, vb.duration || va.currentTime) }
  const draw = () => {
    $(".cmp-time b").textContent = fmt(va.currentTime)
    $(".cmp-time span").textContent = ` / ${fmt(dur())}`
    if (!scrubbing) scrub.value = String(dur() ? Math.round((va.currentTime / dur()) * 1000) : 0)
  }
  const tick = () => { draw(); if (!va.paused) { if (Math.abs(vb.currentTime - va.currentTime) > 0.12) follow(); raf = requestAnimationFrame(tick) } }
  const drawPlay = () => { $(".cmp-play").innerHTML = glyph(va.paused ? "playFill" : "pauseFill", 18) }
  va.addEventListener("play", () => { vb.play().catch(() => {}); drawPlay(); cancelAnimationFrame(raf); tick() })
  va.addEventListener("pause", () => { vb.pause(); follow(); drawPlay(); draw() })
  va.addEventListener("seeked", () => { follow(); draw() })
  va.addEventListener("loadedmetadata", draw)
  va.addEventListener("ended", () => { vb.pause() })
  let scrubbing = false
  scrub.addEventListener("input", () => { scrubbing = true; va.currentTime = (Number(scrub.value) / 1000) * dur() })
  scrub.addEventListener("change", () => (scrubbing = false))
  const api = {
    toggle() { va.paused ? va.play().catch(() => {}) : va.pause() },
    step(n) { va.pause(); va.currentTime = Math.max(0, Math.round(va.currentTime * FPS + n) / FPS) },
    seekBy(dt) { va.currentTime = Math.max(0, Math.min(dur(), va.currentTime + dt)) },
    mute() { va.muted = !va.muted; $(".cmp-mute").innerHTML = glyph(va.muted ? "muted" : "volume", 18) },
  }
  $(".cmp-play").onclick = () => api.toggle()
  $(".cmp-mute").onclick = () => api.mute()

  const close = () => {
    cancelAnimationFrame(raf)
    const t = va.currentTime
    for (const v of [va, vb]) { v.pause(); v.removeAttribute("src"); v.load() }
    el.remove()
    o.onClose?.(t)
  }
  $(".cmp-done").onclick = close
  return {
    close,
    /** the review's keys while comparing: Space, J/L, the arrows, M; Escape closes */
    key(e) {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      const run = { " ": api.toggle, k: api.toggle, j: () => api.seekBy(-2), l: () => api.seekBy(2), ArrowLeft: () => api.step(-1), ArrowRight: () => api.step(1), m: api.mute, Escape: close }[k]
      if (!run) return false
      run()
      return true
    },
  }
}
