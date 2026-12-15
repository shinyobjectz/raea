// A client's review link: the dashboard's own review (review.js), opened for someone without an account. The API
// serves this file and what it imports from the dashboard at /review/app/<build>/ (review-shell.ts, review-app.gen.ts) in
// a page that already holds the link's state; this starts the review on it and keeps it current.
//   - api() answers from the link (base.js useTransport): its library files come with the state, a drawing's snapshot
//     goes to /review/:token/files, and what only the team has (its people, its clients) answers nothing
//   - comments are the link's own, on the server for every reviewer to see (remotenotes.js); the name is asked for once,
//     on a welcome before the review shows (11-27, Shane: "say their name first before looking, then they can review"),
//     and kept in this browser; an email too where a stop's rule wants one
//   - a decision goes to /review/:token/decide; the page then shows what happens next
//   - while it works, the page shows where it'll stop next, or (when the team turned the link's "show the work" on) the
//     work itself as the dashboard shows it, read only: working.js, fed from /review/:token/work
//   - every 8 s while it's open (and when it's shown again) the state is read again: a new version, a new stop, the
//     others' comments
import { useTransport, steady } from "/base.js"
import { toast, copy, form, ask } from "/ui.js"
import { openReview, updateReview, notesChanged } from "/review.js"
import { remoteNotes, myName, NAME_KEY } from "/remotenotes.js"
import { install as installScheme } from "/scheme.js"

const here = new URL(location.href)
const BASE = `${here.origin}${here.pathname.replace(/\/+$/, "")}` // /review/<workspace>.<token>
const LINK = `${BASE}` // what's copied: the link without the ?sent it may carry
const read = (id) => { try { return JSON.parse(document.getElementById(id)?.textContent || "null") } catch { return null } }
let state = read("state")
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const EMAIL_KEY = "raea.review.email"

/* ---------- the link's routes ---------- */

async function call(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, { ...init, credentials: "same-origin", headers: { ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) } })
  // (steady: a file's link stays the one first given while it has time to run, so the 8 s read doesn't change every
  // picture's address)
  const j = await res.text().then((t) => JSON.parse(steady(t))).catch(() => ({}))
  // a password the page was opened with has gone (changed by the sender): the page asks for it again
  if (res.status === 401 && j?.error?.code === "password") { location.reload(); throw new Error(j.error.message) }
  if (!res.ok) throw Object.assign(new Error(j?.error?.message || `${res.status}`), { status: res.status, code: j?.error?.code ?? null })
  return j
}
const post = (body) => call("/comments", { method: "POST", body: JSON.stringify(body) })

// what review.js asks the API for, answered from the link
useTransport(async (path, init = {}) => {
  const p = path.split("?")[0]
  if (p === "/v1/library") return { data: state?.items ?? [] }
  if (p === "/v1/files" && init.method === "POST") return call("/files", { method: "POST", body: init.body })
  if (p === "/v1/settings/people") return { data: [] }
  if (/^\/v1\/clients\/[^/]+$/.test(p)) return { name: state?.brand?.page?.for?.name ?? "", email: null }
  if (/^\/v1\/projects\/[^/]+\/mentions$/.test(p)) return {}
  throw Object.assign(new Error("That isn't on a review link"), { status: 404 })
})

/* ---------- who's reviewing ---------- */

/** their name (and email, when it's needed), asked for once */
async function who({ email = false, why = "" } = {}) {
  let name = myName()
  let mail = ""
  try { mail = localStorage.getItem(EMAIL_KEY) || "" } catch {}
  if (name && (!email || EMAIL.test(mail))) return { name, email: mail || undefined }
  const v = await form({
    title: name ? "Your email" : "Who's reviewing?",
    body: why || "Your name goes with what you say here, so everyone with this link knows who said it. It's kept in this browser.",
    ok: "Continue",
    fields: [
      name ? null : { key: "name", label: "Your name", value: "", placeholder: "Alex Rivera", required: true },
      email ? { key: "email", label: "Your email", value: mail, placeholder: "you@company.com", required: true } : null,
    ],
  })
  if (!v) throw new Error("Give your name to go on")
  name = String(v.name ?? name).replace(/\s+/g, " ").trim().slice(0, 80)
  if (!name) throw new Error("Give your name to go on")
  if (email) {
    mail = String(v.email ?? "").trim()
    if (!EMAIL.test(mail)) { toast("That email doesn't look right"); return who({ email, why }) }
    try { localStorage.setItem(EMAIL_KEY, mail) } catch {}
  }
  try { localStorage.setItem(NAME_KEY, name) } catch {}
  return { name, email: mail || undefined }
}

/** the welcome: who sent it, what it is, and their name, before the review shows; resolves once they've given it */
function welcome() {
  const app = document.querySelector(".app")
  const items = state.items ?? []
  const pic = items.find((i) => i.type === "image" && i.src) ?? null
  const vid = !pic ? items.find((i) => i.type === "video" && i.src) ?? null : null
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
  const title = String(state.view?.title ?? state.project?.title ?? "Review").replace(/\s+/g, " ").trim()
  app.innerHTML = `<div class="gw">
    <div class="gw-back">${pic ? `<img src="${esc(pic.src)}" alt="">` : vid ? `<video src="${esc(vid.src)}#t=1" muted preload="metadata" playsinline></video>` : ""}</div>
    <form class="gw-card" autocomplete="on">
      <div class="gw-head">${ctx.head || ""}</div>
      <p class="gw-from">${esc(state.sender || "You've been sent something")} ${state.sender ? "sent you this to review" : "to review"}</p>
      <h1 class="gw-title">${esc(title)}</h1>
      <label class="gw-label" for="gw-name">Your name</label>
      <input class="gw-input" id="gw-name" name="name" autocomplete="name" placeholder="Alex Rivera" maxlength="80" required>
      <button class="gw-go" type="submit">Start reviewing</button>
      <small class="gw-note">It goes with your comments, so everyone with this link knows who said what. Kept in this browser.</small>
    </form>
  </div>`
  const input = app.querySelector("#gw-name")
  setTimeout(() => input.focus(), 60)
  return new Promise((done) => {
    app.querySelector(".gw-card").addEventListener("submit", (e) => {
      e.preventDefault()
      const name = input.value.replace(/\s+/g, " ").trim().slice(0, 80)
      if (!name) return input.focus()
      try { localStorage.setItem(NAME_KEY, name) } catch {}
      app.querySelector(".gw").classList.add("leaving")
      setTimeout(() => { app.innerHTML = ""; done(name) }, 220)
    })
  })
}

/* ---------- the review ---------- */

/** the project as the review reads one, each stop's files named as the link's state names them (its stops' media), so
 *  the review needn't ask each file for its headers to know a video from a picture (11-30: 12 HEAD requests a load) */
const fid = (u) => /file-[0-9a-f]{24}/.exec(String(u))?.[0] ?? ""
function view() {
  const names = new Map()
  for (const s of state.stops ?? []) for (const v of s.versions ?? []) for (const m of v.media ?? []) if (m?.name && fid(m.url)) names.set(fid(m.url), m.name)
  const named = (r) => (r?.links?.length && names.size ? { ...r, names: r.links.map((u, j) => r.names?.[j] || names.get(fid(u)) || "") } : r)
  return { ...state.view, downloads: state.downloads, reports: (state.view.reports ?? []).map(named), review_url: LINK }
}
const report = () => (state.view.status === "done" ? -1 : state.view.reports.length - 1)
let store = null // the open stop's comments (remotenotes.js), refreshed with the state
/** the work while it happens, when the link shows it (working.js asks every few seconds) */
const workOf = (s) => (s?.work ? () => call("/work") : null)

const ctx = {
  guest: true,
  p: null,
  head: document.getElementById("brand")?.innerHTML ?? "",
  from: state?.sender ?? "",
  agent: { name: state?.by ?? "The agent", look: null },
  board: null,
  back: null,
  live: null,
  delivery: null,
  work: workOf(state),
  store(key) {
    store = remoteNotes({
      key,
      report: report(),
      links: state.view.waiting?.links ?? [],
      comments: state.comments ?? [],
      post,
      me: async () => (await who()).name,
      onChange: () => notesChanged(),
      onError: (m) => toast(m),
      refresh: () => refresh(),
    })
    return store
  },
  items: () => [
    { label: myName() ? `Not ${myName()}? Change your name` : "Your name…", icon: "user", onSelect: async () => {
      const v = await form({ title: "Your name", body: "It goes with what you say from here on.", ok: "Save", fields: [{ key: "name", label: "Your name", value: myName(), required: true }] })
      const name = String(v?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80)
      if (name) { try { localStorage.setItem(NAME_KEY, name) } catch {}; toast(`You're ${name}`) }
    } },
    { label: "Copy link", icon: "link", onSelect: () => copy(LINK, "Link copied") },
    { label: "Export comments", icon: "file", items: [
      { label: "As a spreadsheet (CSV)", onSelect: () => exportComments("csv") },
      { label: "As text", onSelect: () => exportComments("txt") },
    ] },
  ],
  act: {
    async decide(approve, note, answers) {
      try {
        const rule = state.rule
        // anyone with the link gives an email to approve (stages.ts stageGate); the assignee's own link doesn't
        const needsEmail = approve && !!rule && rule.who !== "assignee"
        const me = await who({ email: needsEmail, why: needsEmail ? "This stop takes an email with each approval, so it's clear who said yes." : "" })
        state = await call("/decide", { method: "POST", body: JSON.stringify({ name: me.name, email: me.email, approve, note, answers, report: report() }) })
        return true
      } catch (e) {
        toast(e.code === "moved_on" ? e.message.replace(/^./, (c) => c.toUpperCase()) : `Couldn't send it: ${e.message}`)
        if (e.code === "moved_on") refresh()
        return false
      }
    },
    /** a delivery on the link: approved (with an email when nobody was assigned it), or a note for a new round */
    async delivery(approve) {
      try {
        let note = ""
        if (!approve) {
          const v = await form({ title: "What should change?", body: "A new round starts on it with your notes.", ok: "Send", fields: [{ key: "note", label: "What to change", type: "text", value: "", required: true }] })
          if (!v) return false
          note = String(v.note ?? "").trim()
          if (!note) return false
        }
        // a sign-off releases the work: it's asked, as the request for changes is (11-28: one click approved, no way back)
        if (approve && !(await ask({ title: "Approve this delivery?", body: "Whoever sent it is told you've approved it. This can't be undone.", ok: "Approve" }))) return false
        const me = await who({ email: approve && !!state.delivery?.email, why: approve && state.delivery?.email ? "Approving a delivery takes your email, so it's clear who said yes." : "" })
        state = await call("/decide", { method: "POST", body: JSON.stringify({ name: me.name, email: me.email, approve, note, report: -1 }) })
        toast(approve ? "Approved: thank you" : "Sent: a new round has started")
        apply()
        return true
      } catch (e) {
        toast(`Couldn't send it: ${e.message}`)
        return false
      }
    },
  },
  onDecided() { refresh() },
}

/** what a delivery's footer shows (review.js deliveryFoot) */
const deliveryOf = (s) => (s.delivery ? { approved: s.delivery.approved ?? null, drafts: s.delivery.drafts ?? 0, email: !!s.delivery.email } : null)

function apply() {
  // the team turned the link's "show the work" on or off while this page was open: the stage is drawn again for it
  if (!!ctx.work !== !!state.work && ["working", "queued"].includes(state.view?.status)) { location.reload(); return }
  ctx.work = workOf(state)
  ctx.delivery = deliveryOf(state)
  // a later round of the same delivery (changes asked for): the page says where it went
  const round = state.rounds?.find((r) => r.status !== "done" && r.status !== "failed" && r.status !== "stopped")
  ctx.live = round ? `A new round is under way: ${round.title}` : null
  updateReview(view(), ctx.live)
  store?.refresh(state.comments ?? [])
}

let busy = false
async function refresh(viewed = false) {
  if (busy) return
  busy = true
  try {
    state = await call(`/state${viewed ? `?view=1&name=${encodeURIComponent(myName() || "Someone")}` : ""}`)
    apply()
  } catch (e) {
    if (e.status === 404 || e.status === 410) { document.querySelector(".rv")?.classList.add("gone"); toast(e.message) }
  } finally {
    busy = false
  }
}

/* ---------- comments out, as a sheet or as text ---------- */

function exportComments(kind) {
  const names = new Map()
  for (const s of state.stops ?? []) for (const v of s.versions ?? []) for (const [i, m] of (v.media ?? []).entries()) names.set(`${v.report}:${i}`, m.name)
  const tc = (t) => (t == null ? "" : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`)
  const rows = (state.comments ?? []).map((c) => ({
    n: 0, parent: c.parent, name: c.name, team: c.owner ? "yes" : "", kind: c.parent ? "answer" : c.kind ?? "edit",
    file: c.media == null ? "" : names.get(`${c.report}:${c.media}`) ?? `File ${c.media + 1}`, at: tc(c.t), body: c.body,
    resolved: c.resolved ? "yes" : "", when: new Date(c.created_at).toISOString(),
  }))
  const title = (state.project?.title || "review").replace(/[\\/:*?"<>|]+/g, " ").trim()
  let text, type
  if (kind === "csv") {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`
    text = [["Who", "Team", "Kind", "File", "At", "Comment", "Resolved", "When"].map(q).join(","), ...rows.map((r) => [r.name, r.team, r.kind, r.file, r.at, r.body, r.resolved, r.when].map(q).join(","))].join("\n")
    type = "text/csv"
  } else {
    text = `${state.project?.title ?? "Review"}\n\n${rows.map((r) => `${r.parent ? "    " : ""}${r.name}${r.file ? ` on ${r.file}` : ""}${r.at ? ` at ${r.at}` : ""}${r.kind === "note" ? " (a note)" : ""}${r.resolved ? " [resolved]" : ""}: ${r.body}`).join("\n")}\n`
    type = "text/plain"
  }
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  a.download = `${title} comments.${kind}`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

/* ---------- start ---------- */

installScheme()
if (!state) {
  document.querySelector(".app").innerHTML = `<div class="rv-nolink"><h1>This link isn't available</h1><p>Ask whoever sent it for a new one.</p></div>`
} else {
  if (!myName()) await welcome()
  ctx.delivery = deliveryOf(state)
  ctx.p = view()
  openReview(ctx)
  if (here.searchParams.has("sent")) toast("Thanks: it has your answer")
  refresh(true)
  setInterval(() => { if (!document.hidden) refresh() }, 8000)
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh() })
}
