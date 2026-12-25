// What the working view's desktop draws (workos.js holds what it knows; this draws it, at most once a frame):
//   the program monitor  the cut it's on, at the moment it's at: the render on the agent's server (its small proxy,
//                        worklive.js), else the last round's video, seeked there; a contact sheet as a grid of the
//                        cut's frames; footage as its own frame at that moment; a picture it's looking at, over it
//   the source monitor   footage it's working from, small beside the program, while the program shows a cut
//   the timeline         pictures only, no words: the cut's real clips as filmstrips (each edged in its source's
//                        colour, the one under the playhead lit), b-roll laid over them, its components as blocks
//                        with their own stills, its captions as bars (red where raea's checks flagged them, green
//                        once clear), the sound as a waveform, raea's findings as marks on the ruler, frames it pulled
//                        pinned at their times, a render's sweep, the playhead. Before there's a cut, the footage as
//                        a row of its filmstrips, the one it's reading lit.
//   the check pill       raea's last check as one dot and a few words ("3 to fix", "Passing"), and the fixes asked for
//                        as dots that fill as they clear
import { esc } from "/base.js"
import { glyph } from "/glyphs.js"
import { tc, since, stripFor, nearestPic, STRIP_N } from "/workframes.js"

/** a source's colour on the timeline, from its name: the same footage is the same colour wherever it's cut in */
const hueOf = (s) => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h }

export function drawers(D) {
  const { M, q, vid } = D

  /* ----- which subject is where ----- */
  /** the program shows the subject in view when it has a picture, else the newest cut that has one, else the subject */
  const hasPic = (s) => !!(s?.src || s?.strip)
  const progSubject = () => {
    const s = D.subject(M.view.key)
    if (hasPic(s)) return s
    return [...M.cuts.values()].filter((c) => c.src).sort((a, b) => (b.touched || 0) - (a.touched || 0))[0] ?? s
  }
  const isCut = (s) => !!s && M.cuts.has(s.key)
  /** the footage as a row, when what's in view is footage: each its share of the lanes */
  const bin = () => [...M.footage.values()].filter((f) => f.strip || f.key === M.view.key).slice(0, 14)
  /** a time range for the timeline: a cut whole; footage its own length */
  function range(s) {
    if (!s) return [0, 10]
    if (isCut(s)) return [0, Math.max(s.dur || durOf(s) + 1.5, D.viewT() + 1, 8)]
    return [0, Math.max(s.dur || durOf(s) + 1.5, (M.view.key === s.key ? M.view.t ?? 0 : 0) + 1, 8)]
  }
  const durOf = (s) => (s ? Math.max(0, ...(s.lines ?? []).map((l) => l.t1), ...[...(s.texts?.values() ?? [])].map((x) => x.t1 ?? 0), ...(s.findings ?? []).map((f) => f.t1)) : 0)
  /** where a moment sits across the lanes, 0-1: a cut by its time; footage inside its own tile of the row */
  function frac(t) {
    const s = D.subject(M.view.key)
    const [A, B] = range(s)
    const k = Math.max(0, Math.min(1, (t - A) / (B - A)))
    if (isCut(s) || !s) return k
    const row = bin(), i = row.findIndex((f) => f.key === s.key)
    return i < 0 ? k : (i + k) / row.length
  }

  /* ----- the monitors ----- */
  let vidSrc = "", seekTo = null, playUntil = 0, playT = 0
  const firstMoment = (s) => {
    const xs = [...(s?.texts?.values() ?? [])].map((x) => x.t0).filter((t) => t != null)
    const t = Math.min(...xs, ...(s?.findings ?? []).map((f) => f.t0))
    return Number.isFinite(t) ? t : Math.min(1.5, (s?.dur || 10) * 0.1)
  }
  D.viewT = () => (M.view.t == null ? firstMoment(D.subject(M.view.key)) : M.view.t)
  /** the moment the program shows: the view's, when the program shows what's in view */
  const progT = (p) => (p && p.key === M.view.key ? D.viewT() : p?.lastT ?? firstMoment(p))

  /** footage as a picture: its strip's frame nearest a moment (the strip is n frames in a row) */
  function stripStyle(s, t) {
    if (!s?.strip) return ""
    const n = s.n || 8, i = Math.max(0, Math.min(n - 1, Math.floor(((t ?? 0) / (s.dur || 1)) * n)))
    return `background-image:url(${s.strip});background-size:${n * 100}% 100%;background-position:${n > 1 ? (i / (n - 1)) * 100 : 0}% 0`
  }
  function frameCard(node, s, t) {
    const st = stripStyle(s, t)
    const html = `${st ? `<i class="pic" style="${st}"></i>` : `<i class="pic wait"></i>`}<span class="wos-corners"></span>${t != null ? `<time>${tc(t)}</time>` : ""}`
    if (node.dataset.h !== html) { node.dataset.h = html; node.innerHTML = html }
  }

  function drawMonitors() {
    const p = progSubject(), v = M.view, inView = D.subject(v.key)
    const t = progT(p)
    const src = p?.src ?? ""
    const sheet = v.mode === "sheet" && p?.key === v.key && !!src
    if (src) D.frames(p)
    if (p?.aspect) D.setAspect(p.aspect)
    vid.hidden = !src || sheet
    if (src && src !== vidSrc) { vidSrc = src; vid.src = src; seekTo = t }
    else if (src && seekTo == null && Math.abs((vid.currentTime || 0) - t) > 0.25 && !playUntil) seekTo = t
    if (src && seekTo != null && vid.readyState >= 1) seek()
    // footage (or a cut not rendered yet): its own frame at the moment it's at
    const card = q("#wos-pcard")
    card.hidden = !!src || !p
    if (!card.hidden) frameCard(card, p, p.key === v.key ? D.viewT() : null)
    q("#wos-prog").classList.toggle("bare", !p)
    q("#wos-prog").classList.toggle("nopic", !hasPic(p))
    // the source monitor: footage it's on, while the program keeps the cut up
    const srcBox = q("#wos-src")
    const showSrc = !!inView && inView !== p && !inView.src && !!inView.strip
    srcBox.hidden = !showSrc
    if (showSrc) { srcBox.style.setProperty("--sar", inView.aspect || M.aspect); frameCard(srcBox.querySelector(".wos-frame"), inView, v.t ?? 0) }
    const sh = q("#wos-sheet")
    sh.hidden = !sheet
    if (sheet) drawSheet(sh, p)
    // a picture it's looking at (a frame it pulled, a still it made), over the program
    const look = q("#wos-look"), lu = M.look?.url ?? ""
    look.hidden = !lu
    if (lu && look.dataset.u !== lu) { look.dataset.u = lu; look.innerHTML = `<img src="${lu}" alt="">` }
    const name = q("#wos-name")
    if (name.textContent !== (p?.name ?? "")) name.textContent = p?.name ?? ""
    const r = M.render, chip = q("#wos-chip")
    const rendering = r && r.key === p?.key && (!r.done || Date.now() - r.done < 4000) && r.done - r.at !== 0
    chip.hidden = !rendering
    if (chip.hidden) return
    chip.className = "wos-chip live"
    const live = M.rendering && M.rendering.frames ? `${Math.round((100 * M.rendering.done) / M.rendering.frames)}%` : since(Date.now() - r.at)
    chip.innerHTML = r.done ? `${glyph("check", 11)}` : `<i></i><time>${live}</time>`
  }
  function seek() {
    const t = seekTo
    seekTo = null
    try {
      vid.currentTime = Math.max(0, Math.min(t - (D.reduce.matches ? 0 : 0.4), (vid.duration || t + 1) - 0.1))
      // a moment of it plays, so the monitor's alive (stopped at the time it named); a render's sweep only seeks
      if (!D.reduce.matches && !document.hidden && !(M.render && !M.render.done)) {
        playUntil = t + 0.8
        vid.play().catch(() => (playUntil = 0))
        // (a player that never gets going, a slow network or a browser that won't play, mustn't hold every seek after)
        clearTimeout(playT)
        playT = setTimeout(() => { if (playUntil) { vid.pause(); playUntil = 0; D.later() } }, 1600)
      }
    } catch {}
  }
  vid.addEventListener("loadedmetadata", () => {
    const s = progSubject()
    if (s && s.src === vidSrc) { s.dur = s.live?.dur || vid.duration || s.dur; if (vid.videoWidth && vid.videoHeight) D.setAspect(vid.videoWidth / vid.videoHeight) }
    if (seekTo == null) seekTo = progT(s)
    D.later()
  })
  for (const ev of ["loadeddata", "seeked"]) vid.addEventListener(ev, D.later)
  vid.addEventListener("timeupdate", () => { if (playUntil && vid.currentTime >= playUntil) { vid.pause(); playUntil = 0 } })

  function drawSheet(node, s) {
    const st = stripFor(s?.src)
    const got = st?.pics?.filter(Boolean).length ?? 0
    const key = `${s?.key}|${got}`
    if (node.dataset.k === key) return
    node.dataset.k = key
    node.style.setProperty("--ar", st?.aspect || M.aspect)
    const every = Math.max(1, Math.floor(STRIP_N / 9))
    node.innerHTML = Array.from({ length: 9 }, (_, i) => { const pic = st?.pics?.[i * every]; return `<figure style="--i:${i}" class="${pic ? "" : "empty"}">${pic ? `<img src="${pic}" alt="">` : ""}</figure>` }).join("")
  }

  /* ----- the timeline ----- */
  const shown = new Map() // cut key -> the clips already drawn (a clip not among them is one just placed)
  function drawTimeline() {
    const body = q("#wos-tl")
    const s = D.subject(M.view.key)
    const cut = isCut(s), L = cut ? s.live : null
    const [A, B] = range(s), Ln = B - A
    const texts = cut && s.texts ? [...s.texts.values()].filter((x) => x.t0 != null) : []
    const st = stripFor(s?.src)
    const pins = M.pins.get(s?.key) ?? []
    const laneW = Math.max(200, body.clientWidth - 48)
    const row = cut ? [] : bin()
    const t = D.viewT()
    const clips = L?.clips?.length ? L.clips : cut && s.src && s.dur ? [{ src: "", a: 0, b: s.dur, from: 0 }] : []
    const on = clips.findIndex((c) => t >= c.a && t < c.b)
    const key = JSON.stringify([s?.key, L?.id, A.toFixed(1), B.toFixed(1), texts.map((x) => [x.t0, x.level, x.fixed, x.edited, M.hot.text === x.text]), st?.pics?.filter(Boolean).length ?? 0, (s?.findings ?? []).map((f) => [f.level, f.t0]), pins.map((p) => [p.t, !!p.pic]), Math.round(laneW / 40), row.map((f) => [f.key, !!f.strip]), on, (L?.cards ?? []).map((c) => !!c.pic), M.comp?.k ?? -1, !!L?.wave])
    if (body.dataset.k !== key) {
      body.dataset.k = key
      const at = (x) => `${Math.max(0, Math.min(100, ((x - A) / Ln) * 100)).toFixed(2)}%`
      const span = (a, b) => `left:${at(a)};width:${Math.max(0.4, ((Math.min(b, B) - Math.max(a, A)) / Ln) * 100).toFixed(2)}%`
      const step = Ln > 90 ? 15 : Ln > 40 ? 5 : Ln > 15 ? 2 : 1
      const first = Math.ceil(A / step) * step
      const ticks = cut ? Array.from({ length: Math.floor((B - first) / step) + 1 }, (_, i) => first + i * step).map((x) => `<i style="left:${at(x)}"${Math.round(x / step) % (step < 5 ? 5 : 2) ? "" : " class=\"big\""}></i>`).join("") : ""
      const marks = (s?.findings ?? []).filter((f) => f.t0 >= A && f.t0 <= B).map((f) => `<b class="${f.level}" style="left:${at(f.t0)}"></b>`).join("")
      // the clips, each a filmstrip of its own frames; one not drawn before is one just placed
      const was = shown.get(s?.key) ?? new Set(), now = new Set()
      const thumbW = 52 * (st?.aspect || s?.aspect || M.aspect)
      let fresh = 0
      const strip = clips.map((c, i) => {
        const sig = `${c.src}|${c.from}|${c.a}|${c.b}`
        now.add(sig)
        const isNew = !was.has(sig)
        const px = ((c.b - c.a) / Ln) * laneW, n = Math.max(1, Math.min(12, Math.round(px / thumbW)))
        const imgs = Array.from({ length: n }, (_, j) => { const pic = nearestPic(st, c.a + ((j + 0.5) / n) * (c.b - c.a)); return pic ? `<img src="${pic}" alt="">` : "<i></i>" }).join("")
        return `<span class="vclip${i === on ? " on" : ""}${isNew ? " new" : ""}" data-i="${i}" style="${span(c.a, c.b)};--hue:${hueOf(c.src)};--x:${((c.a + c.b) / 2 / (s.dur || B)).toFixed(3)};--n:${isNew ? fresh++ : 0}">${imgs}</span>`
      }).join("")
      if (s?.key && clips.length) shown.set(s.key, now)
      // before there's a cut: the footage in a row, the one it's reading lit
      const tiles = row.map((f, i) => `<span class="vclip tile${f.key === s?.key ? " on" : ""}" data-key="${esc(f.key)}" style="left:${((i / row.length) * 100).toFixed(2)}%;width:${(100 / row.length).toFixed(2)}%;--hue:${hueOf(f.file ?? f.key)}">${f.strip ? `<i class="reel" style="background-image:url(${f.strip});--fn:${f.n || 8};--fi:${Math.floor((f.n || 8) / 2)};--far:${(f.aspect || 1.78).toFixed(3)}"></i>` : "<i></i>"}</span>`).join("")
      const over = (L?.over ?? []).map((c) => `<span style="${span(c.a, c.b)};--hue:${hueOf(c.src)}"></span>`).join("")
      const pinned = pins.filter((p) => p.t >= A && p.t <= B).map((p) => `<span class="wos-pin" data-t="${p.t}" style="left:${at(p.t)}">${p.pic ? `<img src="${p.pic}" alt="">` : ""}</span>`).join("")
      const cards = (L?.cards ?? []).map((c) => `<span class="card${M.comp?.key === s.key && M.comp.k === c.k ? " on" : ""}" data-k="${c.k}" style="${span(c.a, c.b)}${c.pic ? `;background-image:url(${c.pic})` : ""}"></span>`).join("")
      const caps = texts.sort((a, b) => a.t0 - b.t0).map((x) => `<span class="clip ${x.fixed ? "fixed" : x.level ?? ""}${x.edited ? " edited" : ""}${M.hot.text === x.text ? " hot" : ""}" data-text="${esc(x.text)}" style="${span(x.t0, Math.max(x.t1, x.t0 + 0.3))}"></span>`).join("")
      // the sound: the render's loudness as a waveform; without one, where words are said as blocks
      const w = L?.wave ?? ""
      const peak = Math.max(1, ...[...w].map(Number))
      const wave = w ? `<svg class="wave" viewBox="0 0 ${w.length} 20" preserveAspectRatio="none" style="${span(0, s.dur || B)}"><path d="${[...w].map((ch, i) => { const h = Math.max(0.5, (Number(ch) / peak) * 9); return `M${i + 0.5} ${10 - h}V${10 + h}` }).join("")}"/></svg>` : (s?.lines ?? []).filter((l) => l.t1 >= A && l.t0 <= B).map((l) => `<span class="clip" style="${span(l.t0, l.t1)}"></span>`).join("")
      body.innerHTML = `<div class="wos-tlnames"><span></span><span></span><span>${glyph("video", 13)}</span><span>${glyph("comment", 13)}</span><span>${glyph("volume", 13)}</span></div>
        <div class="wos-lanes" id="wos-lanes">
          <div class="wos-ruler">${ticks}${marks}</div>
          <div class="wos-lane over" id="wos-over">${over}</div>
          <div class="wos-lane pic${strip || tiles ? "" : " blank"}" id="wos-pic">${strip}${tiles}<i class="wos-sweep" id="wos-sweep"></i>${pinned}</div>
          <div class="wos-lane txt" id="wos-txt"><div class="cards" id="wos-cards">${cards}</div><div class="caps">${caps}</div></div>
          <div class="wos-lane say" id="wos-say">${wave}</div>
          <i class="wos-ph" id="wos-ph"><time id="wos-phtc"></time></i>
        </div>`
    }
    // the render's sweep across the frames
    const r = M.render, lane = q("#wos-pic")
    const sweeping = !!(r && r.key === s?.key && (!r.done || Date.now() - r.done < 1200))
    lane?.classList.toggle("rendering", sweeping)
    if (sweeping) lane.style.setProperty("--p", D.renderP().toFixed(3))
    if (!D.scrubbing) placeHead()
  }
  /** the playhead at the moment in view (a scrub moves it itself) */
  function placeHead(t = D.viewT()) {
    const ph = q("#wos-ph")
    if (!ph) return
    ph.style.left = `${frac(t) * 100}%`
    q("#wos-phtc").textContent = M.view.key ? tc(t) : ""
  }
  /** where a moment sits on the timeline, in the desk's pixels */
  function tlX(t) {
    const lanes = q("#wos-lanes")
    if (!lanes) return null
    const r = lanes.getBoundingClientRect()
    return r.left + frac(t) * r.width
  }

  /* ----- the check pill ----- */
  function drawPill() {
    const el = D.pill
    if (!el) return
    const c = [...M.cuts.values()].filter((x) => x.checks.length).sort((a, b) => b.checks.at(-1).at - a.checks.at(-1).at)[0]
    const last = c?.checks.at(-1)
    const asked = M.asked.map((a) => `<i class="${D.askedState(a)}" title="${esc(a.text)}"></i>`).join("")
    const html = `${last ? `<span class="wos-pill ${last.ok ? "ok" : "bad"}" title="raea's last check of ${esc(c.name)}"><i></i>${last.ok ? "Passing" : `${last.errors} to fix`}</span>` : ""}${asked ? `<span class="wos-asked" title="What was asked">${asked}</span>` : ""}`
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html }
  }

  return { drawMonitors, drawTimeline, drawPill, placeHead, tlX, range, progSubject }
}
