// The agent's hand in the working view (workos.js): its cursor and what it does with it, one step of the stream at a
// time. It travels to what a step changes and changes it there, as a person at an editor would:
//   scrub(t)          drags the playhead to the moment a step is about (the program monitor follows)
//   typeCaption(...)  clicks the line on screen it edits and retypes it in place, old words out, new words in
//   touch()           clicks the clip under the playhead (an edit that names no line and no component)
//   pin(t)            a frame it pulled pops onto the timeline at its time
//   sweep(lane)       runs along a lane (the words it reads, a check scanning the cut)
// A newer step cancels the one playing: whatever it was doing lands in its final state at once. With reduced motion
// nothing travels; the windows change in place.
import { sleep, frameAt, tc } from "/workframes.js"

const OUT = "cubic-bezier(.16,1,.3,1)"
export class Cancel extends Error {}

export function hands(D) {
  const { M, q, root, cur } = D
  let pos = null
  const box = () => root.getBoundingClientRect()
  /** waits, then throws if a newer step has started */
  const step = async (tok, ms) => { if (ms > 0 && !D.reduce.matches) await sleep(ms); if (tok !== D.token || !D.alive()) throw new Cancel() }

  /** the cursor to a point (the desk's pixels), along a hand's path: a slight arc, quick out and settling */
  function moveTo(x, y, ms = 0) {
    const d = box()
    x = Math.round(x - d.left); y = Math.round(y - d.top)
    const from = pos ?? { x: d.width / 2, y: d.height / 2 }
    pos = { x, y }
    cur.classList.add("shown")
    const end = `translate(${x}px, ${y}px)`
    cur.getAnimations().forEach((a) => a.cancel())
    cur.style.transform = end
    if (D.reduce.matches) return Promise.resolve()
    const dist = Math.hypot(x - from.x, y - from.y)
    const dur = ms || Math.min(900, 360 + dist * 0.5)
    const mx = (from.x + x) / 2 + (y - from.y) * 0.1, my = (from.y + y) / 2 - Math.min(50, dist * 0.15)
    const frames = ms ? [{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform: end }] : [{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform: `translate(${mx}px, ${my}px)`, offset: 0.55 }, { transform: end }]
    return cur.animate(frames, { duration: dur, easing: ms ? "cubic-bezier(.45,.05,.3,1)" : "cubic-bezier(.3,.6,.2,1)" }).finished.catch(() => {})
  }
  /** to a thing on the desk: its middle, or near the left of a wide one */
  function moveToNode(node, ms) {
    if (!node) return Promise.resolve()
    const r = node.getBoundingClientRect()
    const x = r.left + (r.width > 200 ? Math.min(r.width * 0.4, 140) : r.width / 2), y = r.top + Math.min(r.height / 2, 30)
    return moveTo(x, y, ms)
  }
  function click() {
    if (!pos || D.reduce.matches) return
    const ring = document.createElement("i")
    ring.className = "wos-click"
    ring.style.left = `${pos.x}px`; ring.style.top = `${pos.y}px`
    root.append(ring)
    ring.animate([{ transform: "translate(-50%,-50%) scale(.3)", opacity: 0.9 }, { transform: "translate(-50%,-50%) scale(1.5)", opacity: 0 }], { duration: 480, easing: OUT }).finished.then(() => ring.remove(), () => ring.remove())
  }
  const press = (on) => cur.classList.toggle("down", on)
  async function point(tok, node) { if (!node) return; await moveToNode(node); await step(tok, 0); click() }
  const pop = (node, delay = 0) => node && !D.reduce.matches && node.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "scale(1.06)", offset: 0.6 }, { opacity: 1, transform: "none" }], { duration: 380, delay, easing: OUT, fill: "backwards" })

  /** the playhead dragged to t: grabbed where it is, carried along the ruler, let go at t */
  async function scrub(tok, b) {
    D.drawNow()
    const ruler = q(".wos-ruler"), ph = q("#wos-ph")
    if (!ruler || b.t == null) return D.land(b)
    const y = ruler.getBoundingClientRect().top + 8
    const x0 = ph?.getBoundingClientRect().left ?? D.tlX(D.viewT()), x1 = D.tlX(b.t)
    await moveTo(x0 + 1, y)
    await step(tok, 60)
    press(true)
    D.scrubbing = true
    const ms = Math.min(900, 300 + Math.abs(x1 - x0) * 0.9)
    const r = q("#wos-lanes").getBoundingClientRect()
    if (!D.reduce.matches && ph) ph.animate([{ left: `${((x0 - r.left) / r.width) * 100}%` }, { left: `${((x1 - r.left) / r.width) * 100}%` }], { duration: ms, easing: "cubic-bezier(.45,.05,.3,1)", fill: "forwards" }).finished.then((a) => a?.cancel?.(), () => {})
    // the playhead's time runs with it
    const ta = D.viewT(), label = q("#wos-phtc"), t0 = performance.now()
    const run = () => { if (!D.scrubbing || !label) return; const k = Math.min(1, (performance.now() - t0) / ms); label.textContent = tc(ta + (b.t - ta) * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2)); if (k < 1) requestAnimationFrame(run) }
    if (!D.reduce.matches) requestAnimationFrame(run)
    await moveTo(x1 + 1, y, ms)
    D.scrubbing = false
    press(false)
    q("#wos-ph")?.getAnimations().forEach((a) => a.cancel())
    D.land(b)
    D.drawNow()
    await step(tok, 120)
  }

  /** the layer over the program where the edit being made shows */
  const layer = () => q("#wos-layer")
  const clearLayer = () => { for (const n of root.querySelectorAll(".wos-edit")) n.remove() }
  const fade = (n, ms = 2200) => { if (!n) return; if (D.reduce.matches) return setTimeout(() => n.remove(), ms); n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: ms, easing: "ease", fill: "forwards" }).finished.then(() => n.remove(), () => n.remove()) }

  /** a line on screen retyped where it shows: its clip clicked on the timeline, the playhead on it, then on the
   *  picture the old words selected and gone, the new ones typed in */
  async function typeCaption(tok, b) {
    clearLayer()
    const ed = document.createElement("div")
    ed.className = "wos-edit cap"
    ed.innerHTML = `<span class="txt"></span><i class="caret"></i>`
    const txt = ed.querySelector(".txt")
    const finish = () => { txt.textContent = b.to; ed.classList.remove("sel"); D.land(b) }
    try {
      const clip = [...q("#wos-txt")?.querySelectorAll(".clip") ?? []].find((n) => n.dataset.text === b.to || n.dataset.text === b.from)
      if (clip) { await point(tok, clip); await step(tok, 200) }
      if (b.t != null) await scrub(tok, b)
      layer().append(ed)
      pop(ed)
      if (b.from) { txt.textContent = b.from; ed.classList.add("sel") }
      await moveTo(ed.getBoundingClientRect().right - 6, ed.getBoundingClientRect().top + ed.offsetHeight / 2)
      click()
      await step(tok, b.from ? 420 : 120)
      ed.classList.remove("sel")
      txt.textContent = ""
      const n = Math.min(b.to.length, 60), per = Math.max(22, Math.min(55, 1500 / n))
      for (let i = 1; i <= b.to.length; i++) {
        txt.textContent = b.to.slice(0, i)
        if (i % 2 === 0 || i === b.to.length) { const r = ed.getBoundingClientRect(); cur.style.transform = `translate(${Math.round(r.right - box().left - 6)}px, ${Math.round(r.top - box().top + r.height / 2)}px)`; pos = { x: r.right - box().left - 6, y: r.top - box().top + r.height / 2 } }
        await step(tok, per)
      }
      finish()
      D.drawNow()
      pop(q(`#wos-txt .clip[data-text="${CSS.escape(b.to)}"]`))
      fade(ed, 2600)
    } catch (e) { finish(); fade(ed, 600); throw e }
  }

  /** a change to the edit that names no line and no component: the clip under the playhead, touched */
  async function touch(tok) {
    D.drawNow()
    const clip = q("#wos-pic .vclip.on") ?? q("#wos-pic .vclip") ?? q("#wos-pic")
    await point(tok, clip)
    if (!D.reduce.matches) clip?.animate([{ boxShadow: "inset 0 0 0 2px var(--ac)" }, { boxShadow: "inset 0 0 0 2px transparent" }], { duration: 900, easing: OUT })
    await step(tok, 300)
  }

  /** a frame it pulled, popped onto the timeline at its time */
  async function pin(key, t) {
    const s = M.cuts.get(key)
    if (!s) return
    const list = M.pins.get(key) ?? []
    if (list.some((p) => Math.abs(p.t - t) < 0.05)) return
    const p = { t, pic: "" }
    list.push(p)
    M.pins.set(key, list.slice(-8))
    D.drawNow()
    pop(q(`.wos-pin[data-t="${t}"]`))
    if (s.src) { p.pic = await frameAt(s.src, t); D.later() }
  }

  /** along a lane, left to right, as if reading it */
  async function sweep(tok, sel, ms = 1100) {
    D.drawNow()
    const lane = q(sel)
    if (!lane) return
    const r = lane.getBoundingClientRect()
    await moveTo(r.left + 8, r.top + r.height / 2)
    if (sel === "#wos-txt") [...lane.querySelectorAll(".clip, .card")].forEach((n, i) => pop(n, i * 30))
    await moveTo(r.right - 8, r.top + r.height / 2, ms)
    await step(tok, 0)
  }

  /** with a render running, the hand rides its sweep across the frames */
  function ride() {
    const sw = q("#wos-sweep")
    if (!sw || !q("#wos-pic.rendering")) return
    const r = sw.getBoundingClientRect(), d = box()
    pos = { x: r.left - d.left + 2, y: r.top - d.top + r.height * 0.6 }
    cur.style.transform = `translate(${Math.round(pos.x)}px, ${Math.round(pos.y)}px)`
  }

  return { moveTo, moveToNode, point, click, scrub, typeCaption, touch, pin, sweep, ride, pop, clearLayer, step }
}
