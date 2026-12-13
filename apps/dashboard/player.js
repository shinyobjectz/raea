// The review's player: one video at a time, quiet custom controls under it, and a scrubber that carries the review's
// notes as markers. The review page owns the keyboard and calls in; the player only draws and plays. Frame guides lie
// over the picture when asked for (the bar's guides menu, kept in this browser): an aspect's frame (16:9, 9:16, 4:5,
// 1:1) with what falls outside it dimmed, title and action safe, and each network's safe zone (safezones.js: TikTok,
// Reels, Stories, Shorts...: the frame it shows and what its buttons and captions cover, under its own mark).
//   createPlayer(el, { full, onFrame, onMarker, onTime, onLoad }) -> { load(src), toggle(), play(), pause(), seek(t), frame,
//     seekBy(dt), step(frames), mute(), full(), marks(list), time, duration, video, destroy() }
import { dropdown } from "/ui.js"
import { glyph } from "/glyphs.js"
import { ASPECTS, readGuides, keepGuides, guidesOn, guidesSvg, guideItems } from "/safezones.js"
import { logo } from "/ui.js"

const FPS = 30 // the agents' ads are 30 fps; a frame step is one of them
const RATES = [0.5, 1, 1.5, 2]
const reduce = matchMedia("(prefers-reduced-motion: reduce)")

/** a time as m:ss.t, never rounded up past the frame it's on */
export function fmt(t) {
  const x = Math.max(0, Math.floor((t || 0) * 10) / 10)
  const m = Math.floor(x / 60)
  return `${m}:${(x - m * 60).toFixed(1).padStart(4, "0")}`
}

/** sound, as the person last left it: on unless they turned it off (11-26, Shane: "make sure audio output on the app is
 *  enabled sometimes i dont hear any sound": every cut used to open muted) */
const SOUND = "pl-sound"
const soundOn = () => { try { return localStorage.getItem(SOUND) !== "off" } catch { return true } }

export function createPlayer(root, opts = {}) {
  root.classList.add("pl")
  root.innerHTML = `
    <div class="pl-frame">
      <video playsinline preload="auto" loop></video>
      <button class="pl-big" tabindex="-1" aria-hidden="true">${glyph("playFill", 30)}</button>
      <div class="pl-wait" hidden><i></i></div>
      <div class="pl-err" hidden><p>This file didn't play here.</p><a target="_blank" rel="noopener">Open it in a new tab</a></div>
      <svg class="pl-guides" aria-hidden="true"></svg>
    </div>
    <div class="pl-bar">
      <button class="pl-btn pl-play" aria-label="Play (Space)" title="Play (Space)">${glyph("playFill", 18)}</button>
      <span class="pl-time"><b>0:00.0</b><span> / 0:00.0</span></span>
      <div class="pl-scrub" role="slider" tabindex="0" aria-label="Time" aria-valuemin="0" aria-valuenow="0">
        <div class="pl-track"><i class="pl-buf"></i><i class="pl-fill"></i></div>
        <div class="pl-marks"></div>
        <i class="pl-head"></i>
        <span class="pl-tip" hidden></span>
      </div>
      <button class="pl-btn pl-guide" aria-label="Frame guides" title="Frame guides" aria-pressed="false">${glyph("guides", 17)}</button>
      <button class="pl-btn pl-rate" aria-label="Speed" title="Speed">1×</button>
      <button class="pl-btn pl-mute" aria-label="Sound (M)" title="Sound (M)">${glyph(soundOn() ? "volume" : "muted", 18)}</button>
      <button class="pl-btn pl-fs" aria-label="Full screen (F)" title="Full screen (F)">${glyph("maximize", 17)}</button>
    </div>`
  const $ = (s) => root.querySelector(s)
  const v = $("video"), frame = $(".pl-frame"), scrub = $(".pl-scrub"), tip = $(".pl-tip")
  let rate = 1, marks = [], raf = 0, dragging = false, wasPlaying = false, alive = true

  /* ---------- drawing ---------- */

  const dur = () => (Number.isFinite(v.duration) ? v.duration : 0)
  function draw() {
    const d = dur(), t = v.currentTime, f = d ? t / d : 0
    $(".pl-fill").style.transform = `scaleX(${f})`
    $(".pl-head").style.left = `${f * 100}%`
    $(".pl-time b").textContent = fmt(t)
    scrub.setAttribute("aria-valuenow", t.toFixed(1))
    scrub.setAttribute("aria-valuetext", fmt(t))
    if (v.buffered.length && d) $(".pl-buf").style.transform = `scaleX(${v.buffered.end(v.buffered.length - 1) / d})`
    opts.onTime?.(t)
  }
  function loop() { draw(); if (!v.paused && alive) raf = requestAnimationFrame(loop) }
  function drawPlay() {
    const on = !v.paused
    $(".pl-play").innerHTML = glyph(on ? "pauseFill" : "playFill", 18)
    $(".pl-play").setAttribute("aria-label", on ? "Pause (Space)" : "Play (Space)")
    root.classList.toggle("playing", on)
  }
  function drawMarks() {
    const d = dur()
    $(".pl-marks").innerHTML = d ? marks.map((m) => `<button class="pl-mark${m.on ? " on" : ""}" data-id="${m.id}" style="left:${(Math.min(m.t, d) / d) * 100}%" aria-label="Note at ${fmt(m.t)}"></button>`).join("") : ""
  }

  /* ---------- the video ---------- */

  v.addEventListener("play", () => { drawPlay(); cancelAnimationFrame(raf); loop() })
  v.addEventListener("pause", () => { drawPlay(); draw() })
  v.addEventListener("seeked", draw)
  v.addEventListener("timeupdate", () => v.paused && draw())
  v.addEventListener("progress", draw)
  v.addEventListener("loadedmetadata", () => { $(".pl-time span").textContent = ` / ${fmt(dur())}`; scrub.setAttribute("aria-valuemax", dur().toFixed(1)); drawMarks(); draw(); opts.onLoad?.(dur()) })
  v.addEventListener("loadeddata", () => frame.classList.remove("swap"))
  v.addEventListener("waiting", () => ($(".pl-wait").hidden = false))
  v.addEventListener("playing", () => ($(".pl-wait").hidden = true))
  v.addEventListener("canplay", () => ($(".pl-wait").hidden = true))
  // a file that didn't play is asked for once more before it says so (11-26, Shane: "fix why videos dont play here
  // sometimes": the same link played at once when asked again, in WebKit and AVFoundation alike). The same link, never
  // one with a query added: a file link's signature covers its query. What failed is logged and said.
  const WHY = { 1: "it stopped loading", 2: "the network failed", 3: "it couldn't be decoded here", 4: "this player can't read it" }
  let retried = ""
  v.addEventListener("error", () => {
    const src = v.getAttribute("src") || ""
    const code = v.error?.code ?? 0
    console.warn(`raea player: ${src.replace(/sig=[^&]+/, "sig=…")} didn't play (MediaError ${code}${v.error?.message ? `: ${v.error.message}` : ""})${retried === src ? "" : "; asking again"}`)
    if (src && retried !== src && alive) {
      retried = src
      const at = v.currentTime, wasOn = !v.paused
      setTimeout(() => {
        if (!alive || v.getAttribute("src") !== src) return
        v.load()
        if (at) v.currentTime = at
        if (wasOn) v.play().catch(() => {})
      }, 700)
      return
    }
    $(".pl-wait").hidden = true
    $(".pl-err p").textContent = `This file didn't play here${WHY[code] ? `: ${WHY[code]}` : ""}.`
    $(".pl-err").hidden = false
    frame.classList.remove("swap")
  })
  v.addEventListener("loadeddata", () => { retried = "" })

  /* ---------- controls ---------- */

  $(".pl-play").onclick = () => api.toggle()
  $(".pl-big").onclick = (e) => { e.stopPropagation(); api.play() }
  $(".pl-mute").onclick = () => api.mute()
  $(".pl-fs").onclick = () => api.full()
  v.addEventListener("click", () => (opts.onFrame ? opts.onFrame() : api.toggle()))
  v.addEventListener("dblclick", () => api.full())
  dropdown($(".pl-rate"), () => RATES.map((r) => ({ label: `${r}×${r === 1 ? " (normal)" : ""}`, icon: "gauge", checked: r === rate, onSelect: () => setRate(r) })), { align: "end" })
  function setRate(r) { rate = r; v.playbackRate = r; $(".pl-rate").textContent = `${r}×` }

  // the frame guides: over the picture's own box (object-fit: contain), drawn again when it changes size
  let guides = readGuides()
  function drawGuides() {
    const g = $(".pl-guides")
    $(".pl-guide").setAttribute("aria-pressed", String(guidesOn(guides)))
    const f = frame.getBoundingClientRect(), r = v.getBoundingClientRect()
    if (!guidesOn(guides) || !r.width || !v.videoWidth) { g.innerHTML = ""; return }
    // the picture inside the video element's box, as object-fit: contain lays it out
    const ar = v.videoWidth / v.videoHeight
    let w = r.width, h = r.width / ar
    if (h > r.height) { h = r.height; w = h * ar }
    const x0 = r.left - f.left + (r.width - w) / 2, y0 = r.top - f.top + (r.height - h) / 2
    Object.assign(g.style, { left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` })
    g.setAttribute("viewBox", `0 0 ${w} ${h}`)
    g.innerHTML = guidesSvg(guides, w, h)
  }
  const saveGuides = () => { keepGuides(guides); drawGuides() }
  dropdown($(".pl-guide"), () => guideItems(guides, (ch) => { guides = { ...guides, ...ch }; saveGuides() }, { frame: glyph("guides", 15), box: glyph("box", 15), logo: (n) => logo(n, 15) }), { align: "end" })
  const guideRo = new ResizeObserver(drawGuides)
  guideRo.observe(frame)
  v.addEventListener("loadedmetadata", drawGuides)

  // the scrubber: press anywhere to seek, drag to scrub, hover to read a time (or a note's words over its marker)
  const at = (x) => { const r = scrub.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * dur() }
  function showTip(x, text) {
    const r = scrub.getBoundingClientRect()
    tip.hidden = false
    tip.textContent = text
    tip.style.left = `${Math.max(0, Math.min(r.width, x - r.left))}px`
  }
  scrub.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".pl-mark")) return
    dragging = true
    wasPlaying = !v.paused
    v.pause()
    scrub.setPointerCapture(e.pointerId)
    root.classList.add("scrubbing")
    v.currentTime = at(e.clientX)
    draw()
  })
  scrub.addEventListener("pointermove", (e) => {
    const m = e.target.closest(".pl-mark")
    if (m && !dragging) { const n = marks.find((x) => x.id === m.dataset.id); return showTip(e.clientX, `${fmt(n.t)}  ${n.text}`) }
    showTip(e.clientX, fmt(at(e.clientX)))
    if (dragging) { v.currentTime = at(e.clientX); draw() }
  })
  const endDrag = () => { if (!dragging) return; dragging = false; root.classList.remove("scrubbing"); if (wasPlaying) v.play() }
  scrub.addEventListener("pointerup", endDrag)
  scrub.addEventListener("pointercancel", endDrag)
  scrub.addEventListener("pointerleave", () => { if (!dragging) tip.hidden = true })
  $(".pl-marks").addEventListener("click", (e) => { const m = e.target.closest(".pl-mark"); if (m) opts.onMarker?.(m.dataset.id) })

  // full screen: the whole stage when the browser can (so the controls and notes come along), else the video itself
  const fsEl = () => document.fullscreenElement ?? document.webkitFullscreenElement
  function onFs() { const on = !!fsEl(); $(".pl-fs").innerHTML = glyph(on ? "minimize" : "maximize", 17); (opts.full ?? root).classList.toggle("is-full", on) }
  document.addEventListener("fullscreenchange", onFs)
  document.addEventListener("webkitfullscreenchange", onFs)

  /* ---------- what the review calls ---------- */

  const api = {
    video: v,
    frame,
    get time() { return v.currentTime },
    get duration() { return dur() },
    get paused() { return v.paused },
    /** a new file: the frame fades out, the new one fades in where it loads; sound and speed carry over */
    load(src) {
      $(".pl-err").hidden = true
      $(".pl-err a").href = src
      retried = ""
      if (!reduce.matches && v.currentSrc) frame.classList.add("swap")
      marks = []
      drawMarks()
      // raea's file links answer CORS, so the frame can be read into a canvas (a review's markup snapshot); other hosts
      // may not, and a video asked for with CORS from one that doesn't won't play at all
      if (/\/f\/[\w-]+\/file-/.test(src)) v.crossOrigin = "anonymous"
      else v.removeAttribute("crossorigin")
      v.src = src
      v.playbackRate = rate
      start()
    },
    toggle() { v.paused ? api.play() : api.pause() },
    play() { v.play().catch(() => {}) },
    pause() { v.pause() },
    seek(t) { v.currentTime = Math.max(0, Math.min(dur() || t, t)); draw() },
    seekBy(dt) { api.seek(v.currentTime + dt) },
    step(n) { v.pause(); api.seek(Math.round(v.currentTime * FPS + n) / FPS) },
    mute() { v.muted = !v.muted; waiting = false; try { localStorage.setItem(SOUND, v.muted ? "off" : "on") } catch {}; drawSound() },
    full() {
      if (fsEl()) return (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)
      const el = opts.full ?? root
      const go = el.requestFullscreen ?? el.webkitRequestFullscreen
      if (go) go.call(el)
      else v.webkitEnterFullscreen?.()
    },
    /** the next frame guide (none, 16:9, 9:16, 4:5, 1:1, none…), as a key steps through them; its name */
    nextGuide() { const all = ["", ...ASPECTS]; guides = { ...guides, zone: "", aspect: all[(all.indexOf(guides.aspect) + 1) % all.length] }; saveGuides(); return guides.aspect },
    /** the notes on this file, as markers: [{ id, t, text, on }] */
    marks(list) { marks = list; drawMarks() },
    destroy() {
      alive = false
      removeEventListener("pointerdown", unmuteOnTouch, true)
      removeEventListener("keydown", unmuteOnTouch, true)
      cancelAnimationFrame(raf)
      document.removeEventListener("fullscreenchange", onFs)
      document.removeEventListener("webkitfullscreenchange", onFs)
      guideRo.disconnect()
      v.pause()
      v.removeAttribute("src")
      v.load()
    },
  }
  // playing with sound where it's allowed; where a browser holds sound back until the person does something on the
  // page, it plays muted and the sound comes on at their first touch or key (unless they turned it off themselves)
  const drawSound = () => { $(".pl-mute").innerHTML = glyph(v.muted ? "muted" : "volume", 18) }
  let waiting = false
  function unmuteOnTouch() {
    if (!waiting || !alive) return
    waiting = false
    v.muted = false
    drawSound()
    if (!v.paused) v.play().catch(() => {})
  }
  addEventListener("pointerdown", unmuteOnTouch, true)
  addEventListener("keydown", unmuteOnTouch, true)
  function start() {
    v.muted = !soundOn()
    drawSound()
    v.play().catch((e) => {
      if (e?.name !== "NotAllowedError" || v.muted) return drawPlay()
      v.muted = true
      waiting = true
      drawSound()
      v.play().catch(() => drawPlay())
    })
  }
  return api
}
