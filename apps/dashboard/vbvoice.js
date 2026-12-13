// The voice, drawn as one thread of light (12-02, Shane: "voice first, no composer… a blank slate", and the old
// glow around the text box was too blue). A few fine strands lie on top of each other, pinned at both ends like a
// string, and move by the state:
//   off, muted   still, faint: a line on a blank page
//   connecting   the thread drawing out from the middle
//   listening    the strands part and ripple with their voice
//   thinking     the strands close up and a bead of light runs along them, out and back
//   speaking     a broader, warmer swell with the agent's voice
// Every weight eases toward its state each frame, so changes never jump; it stops drawing when the page is hidden or
// the thread is still. 2D canvas, no WebGL: it's a line.
//   const v = voiceThread(el)   v.state(s)   v.level(mic, out)   v.close()

const STRANDS = 3
const WEIGHT = { listening: [1, 0, 0], thinking: [0, 1, 0], speaking: [0, 0, 1] }

export function voiceThread(host) {
  const cv = document.createElement("canvas")
  cv.className = "vb-thread-c"
  cv.setAttribute("aria-hidden", "true")
  host.append(cv)
  const g = cv.getContext("2d")
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches
  // the canvas reaches past its box above and below, so the thread's peaks are never cut off
  const PAD = 40
  let W = 0, H = 0, dpr = 1
  function size() {
    const r = host.getBoundingClientRect()
    dpr = Math.min(2, devicePixelRatio || 1)
    W = r.width
    H = r.height + PAD * 2
    cv.style.top = `${-PAD}px`
    cv.width = Math.round(W * dpr)
    cv.height = Math.round(H * dpr)
    cv.style.width = `${W}px`
    cv.style.height = `${H}px`
    wake()
  }
  const ro = new ResizeObserver(size)
  ro.observe(host)

  let st = "off", w = [0, 0, 0], to = [0, 0, 0], lv = 0, lvTo = 0, reach = 1, reachTo = 1, glow = 0.32, glowTo = 0.32, raf = 0, closed = false
  const t0 = performance.now()
  const ink = () => getComputedStyle(host).getPropertyValue("--thread").trim() || "242, 234, 220"

  function frame(now) {
    raf = 0
    if (closed || document.hidden) return
    const t = (now - t0) / 1000
    let moving = !calm
    for (let i = 0; i < 3; i++) w[i] += (to[i] - w[i]) * 0.06
    lv += (lvTo - lv) * (lvTo > lv ? 0.3 : 0.08)
    reach += (reachTo - reach) * 0.05
    glow += (glowTo - glow) * 0.06
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, W, H)
    const mid = H / 2, half = (W / 2) * reach, x0 = W / 2 - half, rgb = ink()
    const [lis, thk, spk] = w
    // how far the strands part, and how high they move
    const amp = (lis * (2 + 26 * lv) + spk * (3 + 30 * lv) + thk * 1.2 + 0.6) * (calm ? 0.4 : 1)
    const spread = lis * (0.9 + lv * 1.4) + spk * 0.7 + 0.15
    for (let s = 0; s < STRANDS; s++) {
      const ph = s * 2.1, sp = 1 + s * 0.23
      g.beginPath()
      for (let i = 0; i <= 96; i++) {
        const u = i / 96, x = x0 + u * half * 2
        // pinned at both ends, fullest in the middle
        const env = Math.sin(Math.PI * u) ** 1.6
        const y = env * amp * (Math.sin(u * 9.5 + t * 2.3 * sp + ph) * 0.55 + Math.sin(u * 4.1 - t * 1.4 * sp + ph * 1.7) * 0.45) * (s === 0 ? 1 : spread * (s % 2 ? -0.8 : 0.6))
        i ? g.lineTo(x, mid + y) : g.moveTo(x, mid + y)
      }
      g.lineWidth = s === 0 ? 1.4 : 1
      g.strokeStyle = `rgba(${rgb}, ${(s === 0 ? 1 : 0.45) * (glow + lv * 0.4 * (lis + spk))})`
      g.shadowColor = `rgba(${rgb}, ${0.5 * glow})`
      g.shadowBlur = s === 0 ? 8 + 10 * lv * (lis + spk) : 0
      g.stroke()
    }
    // thinking: a bead of light running out along the thread and back
    if (thk > 0.02) {
      const u = 0.5 + 0.44 * Math.sin(t * 1.6), x = x0 + u * half * 2
      const r = g.createRadialGradient(x, mid, 0, x, mid, 26)
      r.addColorStop(0, `rgba(${rgb}, ${0.9 * thk})`)
      r.addColorStop(0.25, `rgba(${rgb}, ${0.25 * thk})`)
      r.addColorStop(1, `rgba(${rgb}, 0)`)
      g.shadowBlur = 0
      g.fillStyle = r
      g.fillRect(x - 26, mid - 26, 52, 52)
    }
    const still = Math.abs(reachTo - reach) < 0.002 && to.every((v, i) => Math.abs(v - w[i]) < 0.003) && Math.abs(lvTo - lv) < 0.003
    if (moving || !still) raf = requestAnimationFrame(frame)
  }
  function wake() { if (!raf && !closed) raf = requestAnimationFrame(frame) }
  document.addEventListener("visibilitychange", wake)
  size()
  return {
    state(s) {
      if (s === st) return
      st = s
      to = WEIGHT[s] ?? [0, 0, 0]
      glowTo = s === "muted" || s === "off" || s === "error" ? 0.22 : s === "typing" ? 0.3 : 0.55
      if (s === "connecting") { reach = 0.04; reachTo = 1 }
      wake()
    },
    level(mic, out) { lvTo = Math.min(1, st === "speaking" ? out : mic); wake() },
    close() { closed = true; ro.disconnect(); document.removeEventListener("visibilitychange", wake); cancelAnimationFrame(raf); cv.remove() },
  }
}
