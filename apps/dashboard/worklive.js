// The edit as it stands on the agent's box, for the working view (workos.js): GET /v1/projects/:id/live, asked every
// few seconds while the page is seen (src/harness/live.ts; the box reads raea's own render manifests, live-box.ts).
// It's what gives the view real pictures before any stop has delivered a video:
//   each render's small proxy       the program monitor's picture and the timeline's filmstrips
//   its clips                       the cut's real clips in order, each with its in and out point
//   its lines on screen             the captions, as plain bars
//   its components                  the hook card, a badge, the end card: each with a still of itself (workcomp.js)
//   its loudness                    the sound lane's waveform
//   the footage's filmstrips        footage it reads has its own frames, before anything is rendered
//   a running render's progress     the sweep is the render's real frames done
// Pictures are fetched with the page's own sign-in and kept as object URLs (a name never changes what it shows).
//
//   mountLive(D, ctx) -> { stop() }      fills D.M (cuts' .live/.src, footage's .strip, M.rendering) and redraws
import { BASE, LOCAL, state, authHeader } from "/base.js"
import { cutOf, footageOf } from "/workread.js"

const headers = () => ({ ...(state.ws ? { "x-raea-workspace": state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) })
const stemOf = (f) => String(f).replace(/\.[a-z0-9]+$/i, "")

export function mountLive(D, ctx) {
  const { M } = D
  const url = `${BASE}/v1/projects/${encodeURIComponent(ctx.p.id)}/live`
  const pics = new Map() // name -> { url: "" | objectURL, state: "loading" | "done" | "failed", tries }
  let alive = true, timer = 0, report = null, asking = false

  /** a picture by its name: its object URL once it's here ("" until then; the view redraws when it lands) */
  function pic(name) {
    if (!name) return ""
    let p = pics.get(name)
    if (p && (p.state !== "failed" || p.tries >= 3)) return p.url
    p = p ?? { url: "", state: "loading", tries: 0 }
    p.state = "loading"; p.tries++
    pics.set(name, p)
    fetch(`${url}?pic=${encodeURIComponent(name)}`, { credentials: LOCAL ? "same-origin" : "include", headers: headers() })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => { if (!alive) return; p.url = URL.createObjectURL(b); p.state = "done"; apply() })
      .catch(() => { p.state = "failed" })
    return ""
  }

  /** the report into what the desk knows */
  function apply() {
    const rep = report
    if (!rep || !alive) return
    const seen = new Set()
    for (const c of rep.cuts ?? []) {
      const k = cutOf(c.file) ?? { key: stemOf(c.file).toLowerCase(), name: stemOf(c.file).replace(/[_-]+/g, " "), v: 0 }
      // (two renders of one cut, v1 and v2: the newest is first in the report, and is the cut)
      if (seen.has(k.key)) continue
      seen.add(k.key)
      const r = D.cutRec(k)
      const fresh = r.live?.id !== c.id
      const cards = (c.cards ?? []).map((x, i) => ({ ...x, k: i, pic: x.still ? pic(x.still) : "" }))
      r.live = { ...c, cards }
      if (c.dur) r.dur = c.dur
      if (c.w && c.h) r.aspect = c.w / c.h
      const u = c.proxy ? pic(c.proxy) : ""
      if (u && r.src !== u) { r.src = u; r.srcV = Math.max(r.v, k.v || 0); r.srcLive = true }
      if (fresh) for (const [t, x] of r.texts) if (x.live && !x.level && !x.edited) r.texts.delete(t)
      for (const x of c.texts ?? []) {
        const was = r.texts.get(x.text)
        if (!was) r.texts.set(x.text, { text: x.text, t0: x.a, t1: x.b, level: null, fixed: false, edited: false, from: "", live: true })
        else if (was.t0 == null) { was.t0 = x.a; was.t1 = x.b }
      }
    }
    for (const f of rep.footage ?? []) {
      const fo = footageOf(f.path ?? `media/${f.file}`)
      if (!fo) continue
      let s = M.footage.get(fo.key)
      if (!s) { s = { key: fo.key, name: fo.name, words: [], lines: [] }; M.footage.set(fo.key, s) }
      s.file = f.file; s.n = f.n || 8
      s.strip = f.strip ? pic(f.strip) : ""
      if (f.dur) s.dur = f.dur
      if (f.w && f.h) s.aspect = f.w / f.h
      M.byFile.set(f.file, s)
    }
    M.looks = new Map((rep.stills ?? []).map((s) => [s.file, { ...s, url: pic(s.pic) }]))
    const run = (rep.rendering ?? [])[0]
    M.rendering = run ? { ...run, key: (cutOf(run.file) ?? { key: stemOf(run.file).toLowerCase() }).key } : null
    D.settle()
    D.later()
  }

  async function ask() {
    if (!alive || asking || document.hidden) return next()
    asking = true
    try {
      const r = await fetch(url, { credentials: LOCAL ? "same-origin" : "include", headers: headers() })
      if (r.ok) { report = await r.json(); apply() }
    } catch {} finally { asking = false; next() }
  }
  function next() {
    clearTimeout(timer)
    if (!alive || report?.ended) return
    // sooner while the box is still making pictures or a render runs
    timer = setTimeout(ask, report?.busy || report?.rendering?.length ? 2500 : 6000)
  }
  const vis = () => { if (!document.hidden) ask() }
  document.addEventListener("visibilitychange", vis)
  ask()

  return {
    stop() {
      alive = false
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", vis)
      for (const p of pics.values()) if (p.url) URL.revokeObjectURL(p.url)
      pics.clear()
    },
  }
}
