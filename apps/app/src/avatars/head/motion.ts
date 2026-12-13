// A face's life, whatever its type draws (docs/avatars.md, the rig): where it looks, how it moves for what its agent is
// doing, its blinks. One loop runs every face on the page and writes SVG transforms straight to its parts, named as
// the rig names them (body, back, ear0, head, face, spec, eyes, eye0, pupil0, nose, flap0, open, happy, tongue, blush,
// and the dots, bang and spark beside it): raea's window draws inline SVG with usvg, which has no CSS animation, and a
// React render a frame per face would be waste. A part a face doesn't have is skipped. Small faces (the sidebar's) move
// further in their box, so it reads at their size, and are redrawn at a third of the rate; a face off screen isn't
// redrawn at all.

/** What the rig needs of a face: where its ears turn, where its flaps hang and where its eyes are (they blink about
 *  their centres; with sclera, the pupils look about inside them). Coordinates are in the face's 100 x 100 box. */
export interface Rig {
  ears?: { at: [number, number] }[]
  flaps?: { at: [number, number] }[]
  /** look: how far its pupils go inside the eyes, across and up and down, when they're drawn apart from the eyes (a
   *  solid face's whites) */
  eyes: { at: [number, number][]; sclera?: number; look?: [number, number] }
  /** an eye's height when it has lids (lid0, lid1: a fill in its tone above each eye, clipped to it), which come down
   *  that far times the state's squint; without, the eyes squash instead */
  lids?: number
  /** how far the eyes go inside the head toward where it looks (1, the lit head's; less keeps big eyes off its edge) */
  gaze?: number
  /** a rendered picture under the drawing (an object's strip of `frames` steps of light going round it: sprite, with
   *  frameA and frameB in it, HTML the rig moves by CSS): which step shows is the light's place, which moves with the
   *  state, two steps cross-faded between */
  sprite?: { frames: number }
  /** where done's glint flashes (part glint) */
  glint?: [number, number]
}

/** How far each state narrows the eyes, from the top: thinking a little (they look up), working half shut (focused),
 *  waiting a heavy lid; needing you goes wide instead (open), and done closes them into arcs. */
const SQUINT: Record<HeadState | "listen" | "still", number> = { idle: 0, listen: 0, still: 0, thinking: 0.14, working: 0.42, waiting: 0.3, needs: 0, done: 0 }

/** What the head shows. A live head (an agent's) turns its first seconds of working into thinking, and its end into done. */
export type HeadState = "idle" | "thinking" | "working" | "waiting" | "needs" | "done"

export interface Live {
  state: HeadState
  follow: boolean
  listen: boolean
  still: boolean
  live: boolean
}

type Tick = (t: number, dt: number) => void
const ticks = new Set<Tick>()
let raf = 0
let last = 0
function loop(now: number) {
  const t = now / 1000
  const dt = Math.min(0.05, last ? t - last : 1 / 60)
  last = t
  ticks.forEach((f) => f(t, dt))
  raf = ticks.size ? requestAnimationFrame(loop) : 0
}
function addTick(f: Tick) {
  ticks.add(f)
  if (!raf) (last = 0), (raf = requestAnimationFrame(loop))
  return () => void ticks.delete(f)
}

/** Where the pointer is, for every head; the listener goes on with the first head. */
const pointer = { at: null as { x: number; y: number } | null, on: false }
function watchPointer() {
  if (pointer.on || typeof window === "undefined") return
  pointer.on = true
  window.addEventListener("pointermove", (e) => void (pointer.at = { x: e.clientX, y: e.clientY }), { passive: true })
}

const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

/** How long a turn reads as thinking before working, and how long done shows after it. */
const THINK = 2.5
const DONE = 5

export function animate(shape: Rig, box: () => HTMLElement | null, part: (k: string) => Element | null, live: () => Live, size: number, icon = false): () => void {
  watchPointer()
  const phase = Math.random() * 30
  const small = size <= 28
  // a small face's moves go further in its box, so they read at its size (Shane 11-14, the icons: "can we make them
  // also animated?"): its nod and jump twice as far at 16 px, half again at 24, as far as a 36 px face's from 36; its
  // glance, tilt and squash half that much more (a glance twice as far puts a bear's eyes on its outline), its pupils as
  // they are (they'd leave a frog's eyes)
  const amp = Math.min(2, Math.max(1, 36 / size))
  const lean = 1 + (amp - 1) / 2
  // a solid face's eyes go a little less far inside its head than the lit one's, so a glance up and over keeps them clear
  // of its edge
  const gaze = shape.gaze ?? (icon ? 0.75 : 1)
  let squint = 0
  // a small face's moves land on the screen's half-pixel grid (a 2x display's pixels, in the face's 100 box), so its eyes
  // and edges stay sharp as they move instead of smearing across two pixels; and it doesn't breathe (a third of a pixel
  // at 16 px, seen only as shimmer). Larger faces move in quarter pixels: finer is unseen, and in raea's window every
  // change to a face's svg draws the whole svg again, so a face writing a hundredth of a unit each frame (a slow look
  // round, a breath) made every head on screen redraw every frame (Shane 11-14: "the avatar is hella laggy").
  const grid = small ? 50 / size : 25 / size
  const g = (v: number) => (grid ? Math.round(v / grid) * grid : v)
  // a turn in the same steps, at the box's far edge (45 from the pivot)
  const turnStep = (grid / 45) * (180 / Math.PI)
  const gt = (deg: number) => Math.round(deg / turnStep) * turnStep
  // a large face's ears swing after its head turns, catching up a beat later (their own lag), which reads as soft
  const flop = size >= 40 ? 1 : 0
  let earLag = 0
  const reduce = calm()
  let yaw = 0
  let pitch = 0
  let blinkAt = 1 + Math.random() * 3
  let blinkFrom = -1
  let rect: DOMRect | null = null
  let rectAt = -9
  let was: HeadState | "" = ""
  let begun = 0
  let doneUntil = -1
  let frame = 0
  const written = new Map<string, string>()
  const put = (k: string, v: string, a = "transform") => {
    const key = `${k}:${a}`
    if (written.get(key) === v) return
    written.set(key, v)
    // "css:NAME" is a style property of an HTML part (a rendered picture), anything else an attribute
    if (a.startsWith("css:")) (part(k) as HTMLElement | null)?.style.setProperty(a.slice(4), v)
    else part(k)?.setAttribute(a, v)
  }
  // the light's place round a rendered object, in its strip's steps, and how dim it is
  let light = 0
  let dim = 1
  const about = (x: number, y: number, inner: string) => `translate(${x} ${y}) ${inner} translate(${-x} ${-y})`
  const n = (v: number) => v.toFixed(2)

  return addTick((t, dt) => {
    const el = box()
    if (!el) return
    const s = live()
    if (t - rectAt > 0.4) (rect = el.getBoundingClientRect()), (rectAt = t)
    if (rect && (rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth)) return
    if (small && frame++ % 3) return

    // a live head: its agent just started (thinking), or just finished (done)
    if (s.state !== was) {
      if (s.live && was === "working" && s.state === "idle") doneUntil = t + DONE
      was = s.state
      begun = t
    }
    let state: HeadState = s.state
    if (s.live && state === "working" && t - begun < THINK) state = "thinking"
    if (s.live && state === "idle" && t < doneUntil) state = "done"
    const tt = t + phase
    const since = state === "done" && s.live ? t - (doneUntil - DONE) : t - begun

    // where it looks
    let ty = 0
    let tp = 0
    if (s.listen) tp = 0.85
    else if (state === "thinking") (ty = 0.5 + 0.3 * Math.sin(tt * 0.9)), (tp = -0.8)
    else if (state === "working") (ty = 0.5 * Math.sin(tt * 2.4)), (tp = 0.65)
    else if (s.follow && pointer.at && !s.still && rect) {
      ty = Math.tanh((pointer.at.x - (rect.left + rect.width / 2)) / 260)
      tp = Math.tanh((pointer.at.y - (rect.top + rect.height / 2)) / 260)
    } else if (!s.still) (ty = 0.3 * Math.sin(tt * 0.37)), (tp = 0.15 * Math.sin(tt * 0.29))
    const k = 1 - Math.exp(-dt * (small ? 3 : 1) * (state === "working" ? 12 : 7))
    yaw += (ty - yaw) * k
    pitch += (tp - pitch) * k

    // how it moves
    let y = 0
    let sx = 1
    let sy = 1
    // a small face doesn't lean toward where it looks (a turned 16 px head can't sit on the pixel grid); its eyes and head
    // still go there, and its states' own tilts stay
    let tilt = small ? 0 : yaw * 5
    let open = 1
    let earS = 1
    const ea = [0, 0]
    let blush = 0
    const br = small ? 0 : Math.sin(tt * 1.7)
    const mode = s.still ? "still" : s.listen ? "listen" : state
    squint += (SQUINT[mode] - squint) * (1 - Math.exp(-dt * (small ? 3 : 1) * 8))
    switch (mode) {
      case "idle": {
        sy = 1 + 0.02 * br
        sx = 1 - 0.01 * br
        const f = tt % 6.1
        if (f < 0.3) ea[0] = -12 * Math.sin((f / 0.3) * Math.PI)
        break
      }
      case "listen":
        earS = 1.07
        open = 1.05
        sy = 1 + 0.012 * br
        break
      case "thinking":
        tilt += 7
        sy = 1 + 0.012 * br
        break
      case "working": {
        const nod = Math.abs(Math.sin(tt * Math.PI * 1.8))
        y = -2.4 * nod
        sy = 1 - 0.025 * (1 - nod)
        sx = 1 + 0.015 * (1 - nod)
        const burst = Math.sin(tt * 1.1) > 0.7 ? 1 : 0
        ea[0] = 10 * Math.sin(tt * 22) * burst
        ea[1] = -10 * Math.sin(tt * 22 + 1) * burst
        break
      }
      case "waiting": {
        tilt += 4 * Math.sin(tt * 1.25)
        const f = tt % 4.2
        earS = 1 + (f < 0.5 ? 0.1 * Math.sin((f / 0.5) * Math.PI) : 0)
        sy = 1 + 0.015 * br
        break
      }
      case "needs": {
        const ph = (tt % 1.2) / 1.2
        if (ph < 0.16) {
          const q = Math.sin(((ph / 0.16) * Math.PI) / 2)
          sy = 1 - 0.1 * q
          sx = 1 + 0.07 * q
        } else if (ph < 0.62) {
          const u = (ph - 0.16) / 0.46
          const a = Math.sin(u * Math.PI)
          y = -13 * a
          sy = 1 + 0.07 * a * (1 - u)
          sx = 1 - 0.04 * a * (1 - u)
        } else if (ph < 0.76) {
          const q = Math.sin(((ph - 0.62) / 0.14) * Math.PI)
          sy = 1 - 0.09 * q
          sx = 1 + 0.06 * q
        }
        open = 1.12
        earS = 1.05
        break
      }
      case "done": {
        const first = Math.max(0, 1 - since / 1.4)
        const f = tt % 4.5
        const later = f < 0.6 ? Math.abs(Math.sin((f / 0.6) * Math.PI)) : 0
        y = -7 * Math.abs(Math.sin(since * Math.PI * 2.4)) * first - 2.5 * later
        tilt += 5 * Math.sin(tt * 1.4)
        sy = 1 + 0.015 * br
        blush = 0.6
        break
      }
    }
    const happy = state === "done" && !s.listen && !s.still
    // the state's squint: lids come down over eyes that have them; others squash about their centres (the lit head's
    // working eyes, at 0.6, as before)
    if (!shape.lids) open *= 1 - squint * 0.95

    // blinks, now and then a double
    if (!happy && t > blinkAt && blinkFrom < 0) blinkFrom = t
    if (blinkFrom >= 0) {
      const u = (t - blinkFrom) / 0.15
      if (u >= 1) (blinkFrom = -1), (blinkAt = t + (Math.random() < 0.2 ? 0.25 : 2.2 + Math.random() * 4))
      else open *= 1 - 0.92 * Math.sin(u * Math.PI)
    }

    const m = reduce ? 0 : 1
    y *= m * amp
    tilt *= m * lean
    sx = 1 + (sx - 1) * m * lean
    sy = 1 + (sy - 1) * m * lean
    const yw = yaw * lean
    const pt = pitch * lean
    earLag += (yaw - earLag) * (1 - Math.exp(-dt * 4))
    const swingEar = (yaw - earLag) * 14 * flop * m
    put("body", `translate(0 ${n(g(y))}) ${about(50, 88, `rotate(${n(gt(tilt))}) scale(${n(sx)} ${n(sy)})`)}`)
    put("shadow", about(50, 95, `scale(${n(1 + y / 40)} 1)`))
    put("shadow", n(1 + y / 25), "opacity")
    // depth: the face is in front and the ears behind, so a turn moves them opposite ways
    put("back", `translate(${n(g(-yw * 3))} ${n(g(-pt * 2.5))})`)
    shape.ears?.forEach((e, i) => put(`ear${i}`, about(e.at[0], e.at[1], `rotate(${n(gt(ea[i] * m * lean - swingEar))}) scale(1 ${n(earS)})`)))
    put("head", `translate(${n(g(yw * 1.5))} ${n(g(pt * 1.2))})`)
    put("face", `translate(${n(g(yw * 4))} ${n(g(pt * 3.5))})`)
    put("spec", `translate(${n(g(-yw * 2.5))} ${n(g(-pt * 2.5))})`)
    put("eyes", `translate(${n(g(yw * 5.5 * gaze))} ${n(g(pt * 4.5 * gaze))})`)
    put("nose", `translate(${n(g(yw * 6.5))} ${n(g(pt * 5))})`)
    const swing = -yaw * 6 - y * 0.8
    shape.flaps?.forEach((f, i) => put(`flap${i}`, about(f.at[0], f.at[1], `rotate(${n(gt((i ? -1 : 1) * swing * m - yaw * 3))})`)))
    shape.eyes.at.forEach(([x, ey], i) => {
      put(`eye${i}`, about(x, ey, `scale(1 ${n(open)})`))
      const look = shape.eyes.look
      // a lid coming down pushes the pupil down ahead of it, so a narrowed eye still has its pupil
      if (look) put(`pupil${i}`, `translate(${n(g(yaw * look[0]))} ${n(g(pitch * look[1] + squint * (shape.lids ?? 0) * 0.3))})`)
      else if (shape.eyes.sclera) put(`pupil${i}`, `translate(${n(g(yaw * 2.5))} ${n(g(pitch * 2))})`)
      if (shape.lids) put(`lid${i}`, `translate(0 ${n(g(squint * shape.lids))})`)
    })
    put("open", happy ? "none" : "inline", "display")
    put("happy", happy ? "inline" : "none", "display")
    put("tongue", happy ? "inline" : "none", "display")
    put("blush", n(blush), "opacity")

    // a rendered object: the light goes round it while it works and shifts a little while it thinks, else settles back
    // to its first step; it dims while it waits; its picture moves as the drawing's body does
    const busy = !s.still && !s.listen
    if (shape.sprite) {
      const N = shape.sprite.frames
      const rate = small ? 3 : 1
      if (state === "working" && busy && m) light += dt * rate * (N / 9)
      else {
        const home = Math.round(light / N) * N + (state === "thinking" && busy && m ? 0.9 * Math.sin(tt * 0.9) : 0)
        light += (home - light) * (1 - Math.exp(-dt * rate * 3))
      }
      const k = Math.floor(light)
      const a = ((k % N) + N) % N
      put("frameA", `${-a * size}px 0px`, "css:background-position")
      put("frameB", `${-((a + 1) % N) * size}px 0px`, "css:background-position")
      put("frameB", n(light - k), "css:opacity")
      dim += ((state === "waiting" && busy ? 0.62 : 1) - dim) * (1 - Math.exp(-dt * rate * 4))
      put("sprite", n(dim), "css:opacity")
      put("sprite", `translate(0px, ${n((g(y) * size) / 100)}px) rotate(${n(gt(tilt))}deg) scale(${n(sx)}, ${n(sy)})`, "css:transform")
    }
    // needing you: a rim light pulses round it; done: a glint flashes where its key light is, at first and now and then
    put("rim", n(state === "needs" && busy ? (m ? 0.35 + 0.65 * Math.abs(Math.sin(tt * 3.2)) : 1) : 0), "opacity")
    if (shape.glint) {
      const f = tt % 4.5
      const gl = happy ? Math.max(since < 0.9 ? Math.sin((since / 0.9) * Math.PI) : 0, f < 0.6 ? Math.sin((f / 0.6) * Math.PI) : 0) * (m || 0.6) : 0
      put("glint", n(gl), "opacity")
      if (gl > 0) put("glint", about(shape.glint[0], shape.glint[1], `rotate(${n(gl * 45 * m)}) scale(${n(0.3 + 0.7 * gl)})`))
    }

    // what it's doing, drawn beside it (from 28 px: smaller, its row's status dot says it); a hidden one isn't moved,
    // or each face would redraw its svg every frame for marks nobody sees
    const show = (key: string, on: boolean) => {
      put(key, on && !s.still ? "inline" : "none", "display")
      return on && !s.still
    }
    if (show("dots", state === "thinking" && !s.listen))
      for (let i = 0; i < 3; i++) put(`dot${i}`, n(0.2 + 0.8 * Math.max(0, Math.sin(tt * 3 - i * 0.9))), "opacity")
    if (show("bang", state === "needs" && !s.listen)) put("bang", about(86, 16, `scale(${n(1 + 0.12 * Math.max(0, Math.sin(tt * 6)) * m)})`))
    if (show("spark", happy)) put("spark", about(88, 12, `rotate(${n(tt * 40 * m)}) scale(${n(0.6 + 0.4 * Math.abs(Math.sin(tt * 2.2)))})`))
  })
}
