// A review's comments kept on the server, for a client's review link (guest.js; the routes are review-routes.ts), in
// the shape the dashboard's review keeps its own in a browser (notes.js noteStore), so review.js draws and edits both
// the same way. Every reviewer with the link sees everyone's: each comment says who wrote it, has its thread of answers
// (the team's too) and can be resolved or opened again. A comment shows at once and goes to the server behind it; one
// the server refuses goes away again with why. Only whoever wrote a comment changes or deletes it, and only until it
// goes with a decision. The notes for every file ("Edits for all") stay in this browser, as the app keeps them, and go
// with the decision as its note.
//   remoteNotes({ key, report, links, comments, post, me, onChange, onError }) -> the store review.js reads:
//     { notes, resolved, general, threads: true, add, set, edit, remove, reply, resolve, clear, refresh(comments) }
//   report: the version's index (a comment is on it); links: its files, in order (a comment names one by its place)
//   post(body) -> { comment, comments }   me() -> Promise<name> (asked for once, kept in this browser)
import { fileKey } from "/notes.js"

/** a guest's name in this browser, once they've given it */
export const NAME_KEY = "raea.review.name"
export const myName = () => { try { return localStorage.getItem(NAME_KEY) || "" } catch { return "" } }

const MAX_POINTS = 600 // reviews.ts LIMITS.points: a drawing's points in all
/** markup.js's marks ({ k: pen|arrow|box, p: [[x, y]...] }) as the server keeps them ({ k: pen|arrow|rect, p: [x, y...] }) */
export function toServerMarks(marks) {
  const out = (marks || []).filter((m) => m?.p?.length).map((m) => {
    const pts = m.k === "pen" ? m.p : [m.p[0], m.p.at(-1)]
    return { k: m.k === "box" ? "rect" : m.k, c: m.c, p: pts }
  }).filter((m) => m.p.length >= 2)
  // a long pen line thinned out, so the whole drawing fits what the server takes
  let n = out.reduce((a, m) => a + m.p.length, 0)
  for (const m of out) {
    if (n <= MAX_POINTS || m.k !== "pen") continue
    const step = Math.ceil(n / MAX_POINTS)
    const kept = m.p.filter((_, i) => i % step === 0 || i === m.p.length - 1)
    n -= m.p.length - kept.length
    m.p = kept
  }
  const r = (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000
  return out.map((m) => ({ ...m, p: m.p.flatMap(([x, y]) => [r(x), r(y)]) }))
}
export function fromServerMarks(draw) {
  return (draw || []).map((m) => {
    const p = []
    for (let i = 0; i + 1 < m.p.length; i += 2) p.push([m.p[i], m.p[i + 1]])
    return { k: m.k === "rect" ? "box" : m.k, c: m.c, p }
  })
}

export function remoteNotes(o) {
  let server = o.comments || []
  let local = [] // shown, on its way to the server
  const later = new Map() // a pending comment's changes, sent once it has its id
  const gkey = `rv-notes:${o.key}`
  let general = ""
  try { general = JSON.parse(localStorage.getItem(gkey) || "{}").general || "" } catch {}
  const saveGeneral = () => { try { localStorage.setItem(gkey, JSON.stringify({ general })) } catch {} }
  const changed = () => o.onChange?.()
  const fail = (e) => o.onError?.(e?.message || String(e))
  const mediaOf = (file) => (file == null ? null : o.links.findIndex((u) => fileKey(u) === file))

  const asNote = (c) => ({
    id: c.id,
    file: c.media == null || !o.links[c.media] ? null : fileKey(o.links[c.media]),
    t: c.t,
    text: c.body,
    pin: c.x != null && c.y != null ? [c.x, c.y] : null,
    marks: fromServerMarks(c.draw),
    kind: c.kind === "note" ? "note" : "edit",
    img: c.img || null,
    quote: c.quote || null,
    name: c.name,
    owner: !!c.owner,
    mine: !c.owner && !!myName() && c.name === myName(),
    resolved: !!c.resolved,
    resolved_by: c.resolved_by || null,
    at: c.created_at,
    replies: server.filter((r) => r.parent === c.id).map((r) => ({ id: r.id, name: r.name, owner: !!r.owner, text: r.body, at: r.created_at })),
  })
  const tops = () => server.filter((c) => c.report === o.report && !c.parent && !c.sent)
  const take = (res) => { if (Array.isArray(res?.comments)) server = res.comments; changed(); return res }

  async function send(body) {
    const name = await o.me()
    return take(await o.post({ name, ...body }))
  }

  return {
    threads: true,
    get notes() { return [...tops().filter((c) => !c.resolved).map(asNote), ...local] },
    get resolved() { return tops().filter((c) => c.resolved).map(asNote) },
    get general() { return general },
    set general(v) { general = v; saveGeneral() },
    /** a new comment: shown now, sent behind it */
    add(file, t, text, extra = {}) {
      const n = { id: `tmp-${Math.random().toString(36).slice(2, 9)}`, file, t, text, ...extra, name: myName() || "You", mine: true, pending: true, replies: [] }
      local.push(n)
      const media = mediaOf(file)
      const body = {
        body: text,
        report: o.report,
        ...(media != null && media >= 0 ? { media } : {}),
        ...(media != null && media >= 0 && t != null ? { t } : {}),
        ...(media != null && media >= 0 && extra.pin ? { x: extra.pin[0], y: extra.pin[1] } : {}),
        ...(media != null && media >= 0 && extra.marks?.length ? { draw: toServerMarks(extra.marks) } : {}),
        kind: extra.kind === "note" ? "note" : "edit",
        ...(extra.quote ? { quote: extra.quote } : {}),
      }
      send(body).then(async (res) => {
        local = local.filter((x) => x !== n)
        const id = res?.comment?.id
        const after = later.get(n.id)
        later.delete(n.id)
        if (id && after) await send({ update: id, ...after }).catch(fail)
        changed()
      }, (e) => { local = local.filter((x) => x !== n); later.delete(n.id); changed(); fail(e) })
      return n
    },
    /** a comment changed: an edit made a note, or its frame's snapshot arriving */
    set(id, patch) {
      const p = { ...(patch.kind ? { kind: patch.kind } : {}), ...(patch.img ? { img: patch.img } : {}) }
      const n = local.find((x) => x.id === id)
      if (n) { Object.assign(n, patch); later.set(id, { ...(later.get(id) ?? {}), ...p }); return changed() }
      const c = server.find((x) => x.id === id)
      if (!c || !Object.keys(p).length) return
      Object.assign(c, p)
      changed()
      send({ update: id, ...p }).catch((e) => { fail(e); o.refresh?.() })
    },
    edit(id, text) {
      const c = server.find((x) => x.id === id)
      if (!c) return
      c.body = text
      changed()
      send({ update: id, body: text }).catch(fail)
    },
    remove(id) {
      const n = local.find((x) => x.id === id)
      if (n) { local = local.filter((x) => x !== n); return changed() }
      server = server.filter((x) => x.id !== id)
      changed()
      send({ remove: id }).catch((e) => { fail(e); o.refresh?.() })
    },
    reply(id, text) { return send({ parent: id, body: text, report: o.report }).catch((e) => { fail(e); throw e }) },
    resolve(id, resolved) {
      const c = server.find((x) => x.id === id)
      if (c) { c.resolved = resolved; c.resolved_by = resolved ? myName() : null; changed() }
      return send({ resolve: id, resolved }).catch((e) => { fail(e); o.refresh?.() })
    },
    /** after a decision: the notes for every file are sent, the comments went with it on the server */
    clear() { general = ""; try { localStorage.removeItem(gkey) } catch {} },
    /** the comments as the server has them now (the page polls) */
    refresh(comments) { server = comments || []; changed() },
  }
}
