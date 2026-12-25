// The working view's desktop (11-30, Shane: "make sure its simpler to understand, more timeline and cursor oriented
// ... it will look nicer to just have it almost feel like a real ui, and the cursor aspect really driving how/what its
// doing, where its making edits, any thumbnails of clips or previews showing up, and less focus on all the panels for
// activities and checks and on screen"; then "remove cruft from the page in place of telling the story with show not
// tell ... as if the cursor is building them with a cursor almost").
//
// An editor being used, and nothing else: the program monitor (the cut it's on, at the moment it's at), the timeline
// under it (the cut's real clips as filmstrips, its components and captions, its sound, the playhead), and the
// agent's cursor doing each step where it lands: dragging the playhead to the moment a step is about, retyping a line
// on the picture, touching the clip it changes, riding a render's sweep across the frames, popping a frame it pulled
// onto the timeline. While it works on one component (a hook card, an end card), the editor gives way to that
// component alone (workcomp.js), then comes back with it dropped onto the timeline.
// A glance answers, in order: what it's working on (the picture), where in the timeline (the playhead, the clip
// lit), what it's building and how it looks (the component, alone). Its steps aren't listed, the timeline carries no
// words, and raea's checks aren't a panel: a check is marks on the timeline and the line it flagged turning red, then
// green; its total is one pill in the page's top line (working.js). Drawing is workdraw.js, the hand workmove.js,
// the cut's pictures workframes.js.
//
// Two sources. What it does comes from the live stream (workread.js reads it). What the edit looks like comes from
// the agent's agent VM (worklive.js: every render's clips, lines, components and a small proxy of it, the footage's
// filmstrips, a running render's progress), so there are pictures before any stop has delivered one. What neither
// carries is left out, never made up. A command, a path or a file name is never shown (11-25).
//
//   mountDesk(el, { agent, cuts, p, guest, queued, demo, pill })  -> desk   (pill: the element its check pill goes in)
//     desk.call(step, u)       a tool call began (u: the ACP update; step: working.js's record of it)
//     desk.result(step, u)     its update: what it printed, how it ended
//     desk.named(step)         a step known only by name (a review link's, guest-work.ts)
//     desk.log(steps, mood)    the steps so far (a long one's clock rides the cursor)
//     desk.asked(list)         the fixes asked for this stage
//     desk.landing()           where a sent note lands (the cursor)
//     desk.destroy()
import { esc, fetchUrl } from "/base.js"
import { glyph } from "/glyphs.js"
import { headIcon } from "/faceicon.js"
import { colourOf } from "/faces.js"
import { readCall, readOutput, cutOf, linesOf, changeLine, learnWords, lexiconOf, clientOf, cutNumbers, askedLinks } from "/workread.js"
import { since, pullFrames, stripFor, STRIP_N } from "/workframes.js"
import { drawers } from "/workdraw.js"
import { hands, Cancel } from "/workmove.js"
import { comps } from "/workcomp.js"
import { mountLive } from "/worklive.js"

/** what the stage says while there's no picture to show (12-01, feedback: a black area with an empty frame "means
 *  nothing at this stage"): what it's doing, that pictures come here, and the stop it's working toward */
function waitWords(ctx) {
  const steps = ctx.p?.steps ?? [], next = steps[ctx.p?.passed ?? 0]
  const stop = next ? ` It stops for you at <b>${esc(String(next).split(/:\s/).pop().trim())}</b>.` : ""
  if (ctx.queued) return `<b>Waiting for a computer.</b><span>It starts on its own, usually within a few minutes.</span>`
  return `<b>${(ctx.p?.passed ?? 0) === 0 ? "Reading the brief and the footage" : "Getting to work"}</b><span>Nothing to see yet. Frames and cuts show here as it makes them.${stop}</span>`
}
const reduce = matchMedia("(prefers-reduced-motion: reduce)")
// how many words a shown line has: one word alone on screen is a badge or a price, not a line to fix
const wordsIn = (t) => String(t).trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
const ISSUE = (says) => (/covers a (person|face)/i.test(says) ? "covers a face" : /covers/i.test(says) ? "covers the shot" : /app's buttons/i.test(says) ? "under the app's buttons" : /small/i.test(says) ? "too small" : /long enough/i.test(says) ? "too quick to read" : "to fix")

export function mountDesk(el, ctx) {
  const name = ctx.agent?.name ?? "The agent"
  const [ac, ac2, ac3] = colourOf(ctx.agent?.look)
  const head = (s) => (ctx.agent ? headIcon(ctx.agent.look, s) : glyph("bot", s))
  if (ctx.p) learnWords(lexiconOf(ctx.p), clientOf(ctx.p))
  el.innerHTML = `<div class="wos${ctx.guest ? " guest" : ""}${ctx.queued ? " queued" : ""}" style="--ac:${ac};--ac2:${ac2};--ac3:${ac3}">
    <div class="wos-stage" id="wos-stage">
      <figure class="wos-src" id="wos-src" hidden><div class="wos-frame"></div></figure>
      ${ctx.guest ? "" : `<p class="wos-wait" id="wos-wait">${waitWords(ctx)}</p>`}
      <div class="wos-prog bare" id="wos-prog">
        <video id="wos-vid" muted playsinline preload="metadata" crossorigin="anonymous" disablepictureinpicture hidden></video>
        <div class="wos-frame wos-pcard" id="wos-pcard" hidden></div>
        <div class="wos-sheet" id="wos-sheet" hidden></div>
        <div class="wos-look" id="wos-look" hidden></div>
        <div class="wos-layer" id="wos-layer"></div>
        <span class="wos-name" id="wos-name"></span>
        <span class="wos-chip" id="wos-chip" hidden></span>
      </div>
    </div>
    <div class="wos-tl" id="wos-tl"></div>
    <div class="wos-cv" id="wos-cv" hidden></div>
    <div class="wos-cur" id="wos-cur" aria-hidden="true"><svg viewBox="0 0 20 22" width="20" height="22"><path d="M3 2v15.6l4.3-4.1 2.9 6.6 2.9-1.3-2.9-6.4h6.1z"/></svg><span class="wos-tag">${head(13)}<b>${esc(name)}</b><em id="wos-curst"></em></span></div>
  </div>`
  const q = (s) => el.querySelector(s)
  const root = q(".wos")

  /* ----- what it knows of the work ----- */
  const M = {
    cuts: new Map(), // key -> { key, name, v, src, srcV, dur, words, lines, texts: Map, checks, findings, shots, touched, lastT, live }
    footage: new Map(), // key -> { key, name, words, lines, strip, n, dur, file }
    byFile: new Map(), // a footage file's name -> its record (a clip's source on the timeline)
    looks: new Map(), // a picture the agent made lately, by its file's name -> { url }
    look: null, // the one it's looking at now, over the program
    rendering: null, // a render running on its agent VM now: { key, frames, done }
    comp: null, // the component it's on, alone: { key, k, layer }
    pins: new Map(), // cut key -> [{ t, pic }]: frames it pulled, at their times
    stills: new Map(), // a frame it asked for, by its file's name -> { src, at }
    calls: new Map(), // tool call id -> readCall()
    view: { mode: "empty", key: null, t: null }, // t null: the cut's first moment worth seeing
    render: null, // { id, key, at, done, ok }
    asked: [], steps: [], mood: null,
    hot: { text: null },
    aspect: 9 / 16,
  }
  const P = ctx.p ?? {}
  const cutNo = cutNumbers([...(P.reports ?? []).flatMap((r) => [r.summary, r.answer]), ...(P.events ?? []).map((e) => e.text)])
  let alive = true
  const cutRec = (c) => {
    if (!c) return null
    let r = M.cuts.get(c.key)
    if (!r) { r = { key: c.key, name: c.name, v: c.v || 0, src: "", srcV: 0, dur: 0, words: [], lines: [], texts: new Map(), checks: [], findings: [], shots: null, touched: 0, lastT: null }; M.cuts.set(c.key, r) }
    if (c.v > r.v) r.v = c.v
    return r
  }
  const subject = (key) => M.cuts.get(key) ?? M.footage.get(key) ?? null

  // the cuts as its stops showed them (newest first), the newest version of each; a file known only by its address is
  // asked for its name (its headers), a few at a time
  const VIDEO = /\.(mp4|mov|m4v|webm)$/i
  const offer = (src, n) => {
    const c = VIDEO.test(n) ? cutOf(n) : null
    if (!c) return false
    const r = cutRec(c)
    if (!r.src || c.v > r.srcV) { r.src = src; r.srcV = c.v }
    return true
  }
  const unnamed = []
  for (const f of ctx.cuts ?? []) if (!(f.name && offer(f.src, f.name)) && !f.name && /\/f\//.test(f.src)) unnamed.push(f.src)
  ;(async () => {
    for (const src of unnamed.slice(0, 32)) {
      if (!alive) return
      const h = await fetchUrl(src, { method: "HEAD" }).catch(() => null)
      const n = /filename="?([^";]+)"?/i.exec(h?.headers.get("content-disposition") ?? "")?.[1]
      if (n && offer(src, n)) { if (M.view.mode === "empty") showLatest(); later() }
    }
  })()
  /** before any step names one, the program shows the newest cut the last round made */
  function showLatest() {
    const c = [...M.cuts.values()].find((r) => r.src)
    if (c && M.view.mode === "empty") M.view = { mode: "cut", key: c.key, t: null }
  }
  showLatest()

  /* ----- the shared desk the drawing and the hand work on ----- */
  const D = {
    M, q, root, vid: q("#wos-vid"), cur: q("#wos-cur"), pill: ctx.pill ?? null, reduce, subject,
    token: 0, scrubbing: false,
    alive: () => alive,
    cutRec: (c) => cutRec(c),
    /** with nothing in view yet: the newest cut that has a picture, else the first footage that has one */
    settle: () => { if (M.view.mode !== "empty") return; showLatest(); if (M.view.mode === "empty") { const f = [...M.footage.values()].find((x) => x.strip); if (f) M.view = { mode: "card", key: f.key, t: null } } },
    later: () => later(),
    drawNow: () => { if (dirty) { cancelAnimationFrame(dirty); dirty = 0 } draw() },
    setAspect: (a) => { if (Math.abs(a - M.aspect) > 0.01) { M.aspect = a; root.style.setProperty("--ar", a) } },
    // a render's progress: its real frames done when the agent VM says (worklive.js), else a guess that never arrives
    renderP: () => { const r = M.render; if (!r) return 0; if (r.done) return 1; const g = M.rendering; return g?.frames ? Math.min(0.99, g.done / g.frames) : Math.min(0.94, 1 - Math.exp(-(Date.now() - r.at) / 40000)) },
    /** a step's moment arrives: the view goes there (unless a newer step has moved it on) */
    land: (b) => { if (M.view.want?.id === b.id) { M.view.t = M.view.want.t; M.view.want = null; const c = M.cuts.get(M.view.key); if (c) c.lastT = M.view.t } later() },
    askedState: (a) => askedState(a),
  }
  root.style.setProperty("--ar", M.aspect)
  const pulled = new Set()
  D.frames = (s) => {
    if (!s?.src || document.hidden || pulled.has(s.src)) return
    pulled.add(s.src)
    pullFrames(s.src, STRIP_N, 112, () => { if (!alive) return; const f = stripFor(s.src); if (!s.dur && f?.dur) s.dur = f.dur; if (f?.aspect) D.setAspect(f.aspect); later() })
  }
  const W = drawers(D)
  D.tlX = W.tlX
  const H = hands(D)
  const C = comps(D, H)
  const live = ctx.p?.id && !ctx.guest && !ctx.demo && !ctx.queued ? mountLive(D, ctx) : null

  /* ----- drawing, at most once a frame ----- */
  let dirty = 0
  const later = () => { if (!dirty && alive) dirty = requestAnimationFrame(() => { dirty = 0; draw() }) }
  function draw() {
    W.drawMonitors(); W.drawTimeline(); C.draw(); W.drawPill()
  }

  /** whether a fix asked for is clear: none of the errors it's about in its cuts' last checks */
  function askedState(a) {
    const cuts = a.keys.length ? a.keys.map((k) => M.cuts.get(k)).filter(Boolean) : [...M.cuts.values()].filter((c) => c.checks.length)
    if (!cuts.length || cuts.some((c) => !c.checks.length)) return "open"
    const n = cuts.reduce((k, c) => k + c.findings.filter((f) => f.level === "error" && (!a.kinds.length || a.kinds.includes(f.kind))).length, 0)
    return (a.kinds.length ? n === 0 : cuts.every((c) => c.checks.at(-1).ok)) ? "done" : "open"
  }

  /** the view to a subject now, its moment once the hand gets there */
  function aim(key, mode, t, id) {
    if (!key) return
    const same = M.view.key === key
    M.view = { mode, key, t: same ? M.view.t : null, want: t != null ? { t, id } : null }
    if (t != null && reduce.matches) D.land({ id })
    const c = M.cuts.get(key)
    if (c) c.touched = Date.now()
  }

  /* ----- a step, interpolated into the editor ----- */
  function call(step, u) {
    if (M.calls.has(step.id)) return
    const r = readCall(u)
    M.calls.set(step.id, r)
    const c = cutRec(r.cut)
    if (r.src?.kind === "footage" && !M.footage.has(r.src.key)) M.footage.set(r.src.key, { key: r.src.key, name: r.src.name, words: [], lines: [] })
    if (r.shots && c) c.shots = r.shots
    for (const s of r.stills) M.stills.set(s.out, { src: s.src, at: s.at })
    const key = c?.key ?? r.src?.key ?? null
    const isCut = (k) => M.cuts.has(k)
    let b = null
    switch (r.act) {
      case "render":
        M.render = { id: step.id, key, at: Date.now(), done: 0, ok: false }
        if (key) aim(key, "cut", null, step.id)
        b = { kind: "render" }
        break
      case "frames": {
        const ts = (r.frames?.at ?? []).map((f) => f / 30)
        if (key) aim(key, "cut", ts[0] ?? null, step.id)
        b = { kind: "frames", key, ts, t: ts[0] }
        break
      }
      case "still":
        if (key) aim(key, isCut(key) ? "cut" : "card", r.t, step.id)
        b = { kind: "seek", t: r.t, pin: isCut(key) ? key : null }
        break
      case "sheet":
        if (key) aim(key, subject(key)?.src ? "sheet" : "card", null, step.id)
        b = { kind: "sheet" }
        break
      case "look": {
        const f = M.stills.get(r.image)
        const seen = M.looks.get(r.image)
        if (seen?.url) { M.look = seen; b = { kind: "look" } }
        else if (f?.src) { aim(f.src.key, f.src.kind === "footage" ? "card" : "cut", f.at, step.id); b = { kind: "seek", t: f.at } }
        else b = { kind: "point", sel: "#wos-prog" }
        break
      }
      case "check": b = { kind: "sweep", sel: ".wos-ruler" }; if (key) aim(key, "cut", null, step.id); break
      case "seen": if (key) aim(key, "cut", null, step.id); b = { kind: "watch", key }; break
      case "listen": if (key) aim(key, isCut(key) ? "cut" : "card", null, step.id); b = { kind: "sweep", sel: "#wos-say" }; break
      case "edit": {
        const s = c ?? subject(M.view.key)
        const typed = r.changes.filter((ch) => ch.to)
        const caption = typed.find((ch) => ch.from && s?.texts?.has(ch.from))
        const hit = caption ? null : C.match(r, u, "", key)
        if (hit) { aim(hit.key, "cut", hit.t, step.id); b = { kind: "comp", key: hit.key, k: hit.k, change: typed[0] ?? null } }
        else if (typed.length && s?.texts) {
          const ch = caption ?? typed[0]
          for (const x of typed) { const was = x.from ? s.texts.get(x.from) : null; if (was) s.texts.delete(x.from); s.texts.set(x.to, { ...(was ?? { t0: null, t1: null }), text: x.to, from: x.from, level: null, fixed: false, edited: true }) }
          const t = s.texts.get(ch.to)?.t0 ?? null
          M.hot.text = ch.to
          if (t != null) aim(s.key, M.cuts.has(s.key) ? "cut" : "card", t, step.id)
          b = { kind: "type", from: ch.from, to: ch.to, t }
        } else if (M.comp || (r.parts[0] && r.parts[0].group !== "brief" && r.parts[0].group !== "footage")) b = { kind: "touch" }
        break
      }
      case "read":
        if (r.src?.kind === "footage") aim(key, "card", null, step.id)
        b = r.src?.kind === "footage" ? { kind: "point", sel: "#wos-pic .vclip.on, #wos-pcard:not([hidden])" } : null
        break
      default:
        if (key && r.act === "run") { aim(key, isCut(key) && subject(key).src ? "cut" : "card", null, step.id); b = { kind: "point", sel: "#wos-prog" } }
    }
    later()
    if (b) beat({ ...b, id: step.id })
  }
  /** what a step printed and how it ended */
  const readOuts = new Set()
  function result(step, u) {
    const r = M.calls.get(step.id)
    const ro = u?.rawOutput
    const text = typeof ro === "string" ? ro : ro?.combinedOutput ?? ro?.output ?? ro?.stdout ?? (Array.isArray(u?.content) ? u.content.map((c) => c?.content?.text ?? "").join("\n") : "")
    const exit = typeof ro === "object" && ro ? ro.exitCode ?? ro.exit_code : null
    const seenKey = `${step.id}:${u?.status ?? ""}:${String(text).length}`
    if (readOuts.has(seenKey)) return
    readOuts.add(seenKey)
    let b = null
    // an edit's own line of what it changed (Gemini's edits print one)
    if (r?.act === "edit" && typeof ro === "string" && !r.line) {
      const line = changeLine(ro)
      if (line) {
        r.line = line
        const n = /\bCut (\d{1,2})\b/.exec(line)?.[1], k = n ? cutNo.get(Number(n)) : null
        if (k && M.cuts.has(k) && k !== M.view.key) aim(k, M.cuts.get(k).src ? "cut" : "card", null, step.id)
        // the change's own words can name the component it's on (an end card, the hook)
        const hit = cur.id === step.id && cur.kind === "comp" ? null : C.match(r, null, line, M.view.key)
        if (hit) { aim(hit.key, "cut", hit.t, step.id); b = { kind: "comp", key: hit.key, k: hit.k, change: r.changes.find((ch) => ch.to) ?? null } }
      }
    }
    const o = readOutput(text, r)
    // the words it read, by the cut or footage they're of
    const byKey = new Map()
    for (const w of o.words) { const k = w.key.startsWith("n:") ? cutNo.get(Number(w.key.slice(2))) : w.key; if (!k) continue; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push({ ...w, key: k }) }
    for (const [k, ws] of byKey) {
      const s = M.cuts.get(k) ?? M.footage.get(k) ?? (k.startsWith("f:") ? (M.footage.set(k, { key: k, name: r?.src?.key === k ? r.src.name : "Footage", words: [], lines: [] }), M.footage.get(k)) : null)
      if (!s) continue
      const a = Math.min(...ws.map((w) => w.t0)), z = Math.max(...ws.map((w) => w.t1))
      s.words = [...s.words.filter((w) => w.t1 < a || w.t0 > z), ...ws].slice(-1200)
      s.lines = linesOf(s.words)
      if (k === M.view.key || !M.view.key || M.view.mode === "empty") { if (k !== M.view.key) aim(k, M.cuts.get(k)?.src ? "cut" : "card", null, step.id); b = { kind: "sweep", sel: "#wos-say" } }
    }
    // a check: its findings replace the cut's last; what was flagged and isn't now is clear
    if (o.summary || o.findings.length) {
      const k = r?.cut?.key ?? o.findings[0]?.key
      const c = M.cuts.get(k) ?? (k ? cutRec({ key: k, name: r?.cut?.name ?? k, v: 0 }) : null)
      if (c) {
        const mine = o.findings.filter((f) => !f.key || f.key === c.key)
        const onScreen = mine.filter((f) => f.quote && f.kind === "text" && wordsIn(f.quote) >= 2)
        if (o.summary) {
          const flagged = new Set(onScreen.map((f) => f.quote))
          for (const x of c.texts.values()) if (x.level && !flagged.has(x.text)) { x.level = null; x.fixed = true }
          c.checks.push({ ...o.summary, at: Date.now() })
          c.findings = mine
        } else c.findings = [...c.findings, ...mine].slice(-60)
        for (const f of onScreen) {
          const was = c.texts.get(f.quote)
          const worse = !was?.level || was.level === "warn" || f.level === "error"
          c.texts.set(f.quote, { text: f.quote, t0: was?.t0 != null ? Math.min(was.t0, f.t0) : f.t0, t1: Math.max(was?.t1 ?? 0, f.t1), level: worse ? f.level : was.level, fixed: false, issue: worse ? ISSUE(f.says) : was.issue, from: was?.from ?? "", edited: false })
        }
        const top = mine.find((f) => f.level === "error") ?? mine[0]
        if (top) M.hot.text = top.quote || null
        aim(c.key, c.src ? "cut" : "card", top?.t0 ?? null, step.id)
        b = { kind: "checked", t: top?.t0 ?? null, ok: !!o.summary?.ok }
      }
    }
    for (const w of o.wrote) { const was = M.stills.get(w.out); M.stills.set(w.out, { src: was?.src ?? r?.src ?? null, at: w.at }) }
    const failed = u?.status === "failed" || (exit != null && exit !== 0 && !o.summary)
    if (failed) step.failed = true
    if (M.render?.id === step.id && (u?.status === "completed" || u?.status === "failed" || exit != null)) {
      M.render.done = Date.now()
      M.render.ok = !o.refused && (exit == null ? u?.status !== "failed" : exit === 0 || !!o.summary)
      if (!b) b = { kind: "rendered" }
    }
    later()
    if (b) beat({ ...b, id: step.id })
  }

  /** a step known only by its name and picture (a review link's) */
  function named(step) {
    if (M.calls.has(step.id)) return
    M.calls.set(step.id, null)
    later()
    const sel = { render: "#wos-pic", look: "#wos-prog", write: "#wos-pic .vclip.on, #wos-pic" }[step.scene]
    if (sel) beat({ id: step.id, kind: "point", sel })
  }

  /* ----- the hand: one step at a time, the newest (a burst plays its last only), each given time to read ----- */
  let cur = {}, lastBeat = 0, wait = 0, want = null
  function beat(b) {
    want = b
    clearTimeout(wait)
    wait = setTimeout(play, Math.max(60, 1500 - (performance.now() - lastBeat)))
  }
  async function play() {
    const b = want
    want = null
    if (!b || !alive) return
    lastBeat = performance.now()
    const tok = ++D.token
    cur = b
    // a step skipped in a burst still lands where it went
    if (M.view.want && M.view.want.id !== b.id) D.land({ id: M.view.want.id })
    H.clearLayer()
    if (b.kind !== "look") M.look = null
    try { if (M.comp && !(b.kind === "comp" && b.key === M.comp.key && b.k === M.comp.k)) await C.drop() } catch {}
    if (tok !== D.token) return
    D.drawNow()
    root.classList.toggle("riding", b.kind === "render")
    try {
      switch (b.kind) {
        case "seek": await H.scrub(tok, b); if (b.pin) H.pin(b.pin, b.t); break
        case "frames": for (const t of b.ts) { await H.scrub(tok, { ...b, t }); H.pin(b.key, t); await H.step(tok, 380) } break
        case "type": await H.typeCaption(tok, b); break
        case "comp": if (M.view.want?.id === b.id) D.land(b); await C.open(tok, b); break
        case "touch": await H.touch(tok); D.land(b); break
        case "look": D.drawNow(); await H.point(tok, q("#wos-look")); break
        case "sweep": await H.sweep(tok, b.sel); D.land(b); break
        case "checked": {
          D.drawNow()
          ;[...q(".wos-ruler").querySelectorAll("b")].forEach((n, i) => H.pop(n, i * 90))
          const hot = M.hot.text && q(`#wos-txt .clip[data-text="${CSS.escape(M.hot.text)}"]`)
          if (b.t != null) await H.scrub(tok, b)
          if (hot) { await H.point(tok, hot); H.pop(hot) }
          break
        }
        case "watch": {
          const s = subject(b.key), d = s?.dur || 0
          if (d) { await H.scrub(tok, { id: b.id, t: 0.2 }); await H.scrub(tok, { id: b.id, t: d - 0.3 }) }
          break
        }
        case "sheet": await H.point(tok, q("#wos-prog")); D.drawNow(); if (!reduce.matches) [...q("#wos-sheet").querySelectorAll("figure")].forEach((f, i) => f.animate([{ opacity: 0, transform: "scale(.94)" }, { opacity: 1, transform: "none" }], { duration: 340, delay: i * 45, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" })); D.land(b); break
        case "render": await H.point(tok, q("#wos-pic")); break
        case "rendered": { const lane = q("#wos-pic"); await H.point(tok, lane); if (!reduce.matches) lane?.animate([{ boxShadow: "inset 0 0 0 2px var(--ac)" }, { boxShadow: "inset 0 0 0 0 transparent" }], { duration: 900 }); break }
        default: { const n = [...root.querySelectorAll(b.sel ?? "#wos-prog")].find((x) => x.offsetParent); await H.point(tok, n); D.land(b) }
      }
    } catch (e) { if (!(e instanceof Cancel)) console.warn(e) }
  }

  /* ----- time passing: a long step's clock on the cursor, the render's sweep (only while the page is seen) ----- */
  const tick = setInterval(() => {
    if (document.hidden || !alive) return
    const running = M.steps.length && !M.steps.at(-1).end ? M.steps.at(-1) : null
    // (a render's own clock is on the picture: not said twice)
    const rendering = M.render && !M.render.done
    q("#wos-curst").textContent = running && !rendering && Date.now() - running.at > 8000 ? since(Date.now() - running.at) : M.mood === "think" && !running ? "…" : ""
    const r = M.render
    if (r && (!r.done || Date.now() - r.done < 4000)) {
      // the program follows the sweep, frame by frame of the last round's cut
      const s = M.cuts.get(r.key)
      if (s?.dur && !r.done && M.view.key === r.key && !M.view.want) M.view.t = D.renderP() * s.dur
      draw()
      if (cur.kind === "render" && !r.done) H.ride()
    }
  }, 1000)

  /* ----- loops rest while no one can see them ----- */
  const vis = () => {
    root.classList.toggle("rest", document.hidden)
    if (document.hidden) D.vid.pause(); else later()
  }
  document.addEventListener("visibilitychange", vis)
  const ro = new ResizeObserver(() => { q("#wos-tl").dataset.k = ""; later() })
  ro.observe(root)
  later()
  requestAnimationFrame(() => root.classList.add("open"))

  return {
    call, result, named,
    log(steps, mood) { M.steps = steps; M.mood = mood },
    asked(list) { M.asked = (list || []).map((text) => ({ text, ...askedLinks(text, cutNo) })); later() },
    landing: () => q("#wos-cur"),
    destroy() {
      alive = false
      D.token++
      clearInterval(tick); clearTimeout(wait)
      live?.stop()
      ro.disconnect()
      if (dirty) cancelAnimationFrame(dirty)
      document.removeEventListener("visibilitychange", vis)
      D.vid.pause(); D.vid.removeAttribute("src"); D.vid.load()
    },
  }
}
