// The component view of the working view (workos.js): while the agent works on one component of the edit (a hook
// card, a product badge, an end card), the stage and timeline give way to that component alone, as it was last
// rendered: a still of it from the agent's agent VM (worklive.js; the render's frame cut to the component's agent VM), its
// layers outlined, the agent's cursor on the layer it's changing, the new words typed where they go. A small frame in
// the corner shows where it sits in the picture. When a new render of the cut lands, the still is the new one. When
// the agent moves on, the component drops onto its block on the timeline and the editor comes back.
//
// Which component an edit is about is read from the edit, never guessed from nothing: the words it changes are a
// component's words; or the component it names (in its change's line, or in what it wrote: <CtaOverlay, function
// HookOverlay) sits where such a thing sits (a hook first, an end card or call to action last, else the one nearest
// the playhead). An edit that names none is a touch on the timeline (workmove.js).
//
//   comps(D, H) -> { match(r, u, line, cutKey), draw(), open(tok, b), drop(tok), card() }
import { stripFor, nearestPic } from "/workframes.js"

const OUT = "cubic-bezier(.16,1,.3,1)"
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()
const KIND = /card|badge|overlay|pill|title|hook|cta|call to action|outro|logo|wordmark|banner|sticker|lower ?third|headline|intro|opener|end ?screen/i
const zoneOf = (s) => (/end ?card|outro|call to action|\bcta\b|wordmark|logo|sign.?off|packshot|end ?screen/i.test(s) ? "end" : /title|hook|intro|opening|opener|headline/i.test(s) ? "top" : "mid")
/** what an edit wrote, as far as the stream carries it (Claude Code's old and new strings, a diff's two sides) */
function rawOf(u) {
  const i = u?.rawInput ?? {}
  const diffs = (Array.isArray(u?.content) ? u.content : []).filter((c) => c?.type === "diff").flatMap((c) => [c.oldText, c.newText])
  return [i.old_string, i.new_string, i.content, ...(Array.isArray(i.edits) ? i.edits.flatMap((e) => [e.old_string, e.new_string]) : []), ...diffs].filter((x) => typeof x === "string").join("\n").slice(0, 12000)
}

export function comps(D, H) {
  const { M, q, root } = D
  const cardOf = (c = M.comp) => (c ? M.cuts.get(c.key)?.live?.cards?.[c.k] ?? null : null)

  /** the component an edit is about: { key, k, t } or null */
  function match(r, u, line, cutKey) {
    const cuts = [M.cuts.get(cutKey), M.cuts.get(M.view.key), ...M.cuts.values()].filter((c, i, a) => c?.live?.cards?.length && a.indexOf(c) === i)
    if (!cuts.length) return null
    const raw = rawOf(u)
    const said = norm(`${raw} ${(r?.changes ?? []).map((c) => `${c.from} ${c.to}`).join(" ")}`)
    if (said) for (const c of cuts) for (const card of c.live.cards) if (card.texts.some((t) => { const n = norm(t.text); return n.length >= 6 && said.includes(n) })) return { key: c.key, k: card.k, t: card.at }
    const names = [...raw.matchAll(/(?:<|function\s+|const\s+)([A-Z][a-z]+(?:[A-Z][a-z0-9]+)+)/g)].map((m) => m[1].replace(/([a-z])([A-Z])/g, "$1 $2")).join(" ")
    const words = `${(r?.parts ?? []).map((p) => p.label).join(" ")} ${line ?? ""} ${names}`
    if (!KIND.test(words)) return null
    const c = cuts[0], cards = c.live.cards, zone = zoneOf(words)
    const t = c.lastT ?? (c.key === M.view.key ? D.viewT() : 0)
    const k = zone === "end" ? cards.length - 1 : zone === "top" ? 0 : cards.reduce((best, x) => (Math.abs(x.at - t) < Math.abs(cards[best].at - t) ? x.k : best), 0)
    return { key: c.key, k, t: cards[k].at }
  }

  /** a layer's place inside its component, in the component's own 0-1 */
  const inCard = (card, b) => { const [cx, cy, cw, ch] = card.box; return [(b[0] - cx) / cw, (b[1] - cy) / ch, b[2] / cw, b[3] / ch].map((x) => Math.max(0, Math.min(1, x))) }

  function draw() {
    const cv = q("#wos-cv")
    const comp = M.comp, cut = comp ? M.cuts.get(comp.key) : null, card = cardOf()
    cv.hidden = !card
    root.classList.toggle("comp", !!card)
    if (!card) { cv.dataset.k = ""; return }
    const frame = nearestPic(stripFor(cut.src), card.at)
    const key = JSON.stringify([comp.key, comp.k, card.pic, !!frame, comp.layer ?? -1])
    if (cv.dataset.k === key) return
    const swap = cv.dataset.pic && cv.dataset.pic !== card.pic && cv.dataset.id === `${comp.key}|${comp.k}`
    cv.dataset.k = key; cv.dataset.pic = card.pic; cv.dataset.id = `${comp.key}|${comp.k}`
    const [cx, cy, cw, ch] = card.box
    const ar = (cw * (cut.live.w || 1080)) / (ch * (cut.live.h || 1920))
    // its still; until the agent VM has made one, the same place in the cut's own frame
    const art = card.pic ? `<img class="still" src="${card.pic}" alt="">` : frame ? `<img class="crop" src="${frame}" alt="" style="width:${100 / cw}%;height:${100 / ch}%;left:${(-cx / cw) * 100}%;top:${(-cy / ch) * 100}%">` : ""
    const layers = card.texts.map((t, i) => { const [x, y, w, h] = inCard(card, t.box); return `<i class="cv-layer${comp.layer === i ? " on" : ""}" data-i="${i}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"></i>` }).join("")
    cv.innerHTML = `<div class="cv-board"><figure class="cv-art${art ? "" : " wait"}" id="wos-cvart" style="--car:${ar.toFixed(4)}">${art}${layers}<i class="cv-h a"></i><i class="cv-h b"></i><i class="cv-h c"></i><i class="cv-h d"></i></figure><div class="cv-type" id="wos-cvtype" hidden><span class="txt"></span><i class="caret"></i></div></div>
      <div class="cv-where" style="--ar:${(cut.aspect || M.aspect).toFixed(4)}">${frame ? `<img src="${frame}" alt="">` : ""}<i style="left:${cx * 100}%;top:${cy * 100}%;width:${cw * 100}%;height:${ch * 100}%"></i></div>`
    // a new render's still of it: the new one comes up over the old
    if (swap && !D.reduce.matches) q("#wos-cvart")?.animate([{ opacity: 0.25, filter: "brightness(1.6)" }, { opacity: 1, filter: "none" }], { duration: 700, easing: OUT })
  }

  /** onto a component: the editor gives way to it (out of where it sits in the picture), the cursor goes to the
   *  layer the edit changes, and the new words are typed there */
  async function open(tok, b) {
    const same = M.comp && M.comp.key === b.key && M.comp.k === b.k
    const card = M.cuts.get(b.key)?.live?.cards?.[b.k]
    if (!card) return
    const change = b.change?.to ? b.change : null
    const want = change ? [norm(change.from), norm(change.to)].filter(Boolean) : []
    const layer = Math.max(0, card.texts.findIndex((t) => want.some((w) => w && (norm(t.text).includes(w) || w.includes(norm(t.text))))))
    // where it sits in the picture, before the editor goes
    const prog = q("#wos-prog").getBoundingClientRect()
    const from = { left: prog.left + card.box[0] * prog.width, top: prog.top + card.box[1] * prog.height, width: card.box[2] * prog.width, height: card.box[3] * prog.height }
    if (!same) { await H.moveTo(from.left + from.width / 2, from.top + from.height / 2); await H.step(tok, 80); H.click() }
    M.comp = { key: b.key, k: b.k, layer: -1, at: Date.now() }
    D.drawNow()
    const art = q("#wos-cvart")
    if (!art) return
    if (!same && !D.reduce.matches) {
      const to = art.getBoundingClientRect()
      art.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0.6 }, { transform: "none", opacity: 1 }], { duration: 620, easing: OUT })
      q("#wos-cv").animate([{ backgroundColor: "transparent" }, {}], { duration: 420, easing: "ease" })
      await H.step(tok, 640)
    }
    const node = art.querySelector(`.cv-layer[data-i="${layer}"]`) ?? art
    await H.moveToNode(node)
    await H.step(tok, 60)
    H.click()
    M.comp.layer = layer
    D.drawNow()
    const art2 = q("#wos-cvart"), on = art2?.querySelector(".cv-layer.on") ?? art2
    if (!change) {
      // no words to type: it works the component's agent VM (a handle taken and let go)
      if (!D.reduce.matches) art2?.animate([{ transform: "none" }, { transform: "scale(1.018)" }, { transform: "none" }], { duration: 900, easing: "ease-in-out" })
      const r = art2.getBoundingClientRect()
      await H.moveTo(r.right, r.bottom); await H.step(tok, 700)
      return
    }
    // the new words, typed under the layer they replace
    const ed = q("#wos-cvtype"), txt = ed.querySelector(".txt")
    // (under the whole component, so it covers none of it)
    const r = on.getBoundingClientRect(), a = art2.getBoundingClientRect(), d = q(".cv-board").getBoundingClientRect()
    Object.assign(ed.style, { left: `${r.left - d.left + r.width / 2}px`, top: `${a.bottom - d.top + 18}px` })
    ed.hidden = false
    const land = () => { txt.textContent = change.to; ed.classList.remove("sel") }
    try {
      H.pop(ed)
      if (change.from) { txt.textContent = change.from; ed.classList.add("sel"); await H.step(tok, 420) }
      ed.classList.remove("sel"); txt.textContent = ""
      const per = Math.max(22, Math.min(55, 1500 / Math.min(change.to.length, 60)))
      for (let i = 1; i <= change.to.length; i++) { txt.textContent = change.to.slice(0, i); if (i % 3 === 0) { const e = ed.getBoundingClientRect(); H.moveTo(e.right + 2, e.top + e.height / 2, 1) } await H.step(tok, per) }
      await H.step(tok, 900)
    } catch (e) { land(); throw e }
  }

  /** off the component: it drops onto its block on the timeline, and the editor is back */
  async function drop() {
    const comp = M.comp
    if (!comp) return
    const art = q("#wos-cvart"), from = art?.getBoundingClientRect()
    const ghost = art && !D.reduce.matches ? art.cloneNode(true) : null
    M.comp = null
    if (M.view.key !== comp.key) M.view = { mode: "cut", key: comp.key, t: M.cuts.get(comp.key)?.lastT ?? null }
    D.drawNow()
    const to = q(`#wos-cards .card[data-k="${comp.k}"]`)?.getBoundingClientRect()
    if (!ghost || !from || !to) return
    const d = root.getBoundingClientRect()
    ghost.removeAttribute("id")
    ghost.classList.add("cv-ghost")
    Object.assign(ghost.style, { left: `${from.left - d.left}px`, top: `${from.top - d.top}px`, width: `${from.width}px`, height: `${from.height}px` })
    root.append(ghost)
    await ghost.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`, opacity: 0.3 }], { duration: 560, easing: "cubic-bezier(.5,0,.2,1)" }).finished.catch(() => {})
    ghost.remove()
    H.pop(q(`#wos-cards .card[data-k="${comp.k}"]`))
  }

  return { match, draw, open, drop, card: cardOf }
}
