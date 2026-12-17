// The Publish page (11-27, Shane: "create publish page that has all review links and published to social content in a
// really sexy looking list that uses icons, logos and avatars to show who/where/what was published where"). One list,
// newest first, grouped by day: each review link (who's watched it and commented, approved or not) and each post (the
// accounts it went to, by their network's logo, and where each stands). What each row came from (its project, the
// agent that made it, by face) comes from the workspace's own projects and agents.
// Data: raea.app's host on this computer (raeaDesktop.published, which holds the device token), else raea cloud's
// GET /v1/published (account.ts); both read raea-api's /v1/review-links and /v1/posts.
import { api, esc, ago } from "/base.js"
import { copy, toast, logo } from "/ui.js"
import { glyph } from "/glyphs.js"
import { headIcon } from "/faceicon.js"
import { openShare } from "/sharesomething.js"

let root = null
let data = null // {rows, why}
let show = "all" // all | link | post
let q = ""
let shareOff = null // the Share something panel, while it's open
let connecting = null // the raea.io sign-in under way: {code, url, interval} | {error}
/** Share something (sharesomething.js): over the list, opened from the page's button or the empty list's. Before the
 *  raea.io account is connected there's nothing it could send, so the button goes to the connect card */
export function shareSomething() {
  if (shareOff) { shareOff(); shareOff = null; draw(); return }
  if (needsConnect()) { root?.querySelector(".pubs-connect button")?.focus(); return }
  const host = root?.querySelector(".pubs")
  if (!host) return
  const off = openShare(host, { changed: async () => { try { data = await load(); const keep = root.querySelector(".shs"); draw(); if (keep) root.querySelector(".pubs").prepend(keep) } catch {} } })
  shareOff = () => { off(); shareOff = null }
  draw()
}

/* ---------- connecting the raea.io account (raea cloud: account.ts /v1/raea-account, raea-account.ts) ---------- */

// 11-28, Shane: "why does it say I need to sign in, I'm already signed into the cloud version". Signing in to raea
// cloud says who you are here; links and posts belong to a raea.io account, connected once, the way the app signs in
// 11-30, Shane: the page doesn't need raea.io in raea cloud: its review links are the workspace's own (account.ts
// sharedLinks); only the desktop app, whose links live in the person's raea.io account, asks to sign in
const needsConnect = () => !!data && !!D() && (data.connect || (!data.rows.length && (data.why.links || data.why.posts)))
async function startConnect() {
  if (D()) { location.hash = "#/app"; return } // the app signs in from its own Settings
  connecting = { starting: true }
  draw()
  try {
    connecting = await api("/v1/raea-account/code", { method: "POST", body: "{}" })
    draw()
    pollConnect(connecting)
  } catch (e) { connecting = { error: e.message }; draw() }
}
function pollConnect(c) {
  setTimeout(async () => {
    if (!root || connecting !== c) return
    try {
      const r = await api("/v1/raea-account/token", { method: "POST", body: "{}" })
      if (connecting !== c) return
      if (r.state !== "connected") { if (r.interval) c.interval = r.interval; return pollConnect(c) }
      connecting = null
      toast(`Connected${r.login ? ` as ${r.login}` : ""}`)
      data = null; draw()
      data = await load().catch((e) => ({ rows: [], why: { links: e.message } }))
      draw()
    } catch (e) { if (connecting === c) { connecting = { error: e.message }; draw() } }
  }, Math.max(3, c.interval ?? 5) * 1000)
}
function connectHtml() {
  const c = connecting
  const desk = !!D()
  if (c?.code) return `<div class="pubs-connect"><div class="pubs-cmark">${glyph("link", 22)}</div>
    <b>Enter this code on GitHub</b>
    <p>raea.io signs you in with GitHub, as the raea app does. The code is good for 15 minutes.</p>
    <div class="pubs-code" aria-label="Your code">${esc(c.code)}</div>
    <div class="pubs-cacts"><a class="primary pubs-gh" href="${esc(c.url)}" target="_blank" rel="noopener">Open GitHub ${glyph("external", 13)}</a><button data-act="copycode">Copy the code</button></div>
    <p class="pubs-wait"><i class="pubs-spin"></i>Waiting for you to enter it</p>
    <button class="pubs-quiet" data-act="cancel">Cancel</button></div>`
  return `<div class="pubs-connect"><div class="pubs-cmark">${glyph("link", 22)}</div>
    <b>${desk ? "Sign in to raea" : "Connect your raea.io account"}</b>
    <p>Review links and posts belong to your raea.io account. ${desk ? "Sign in once in Settings" : "Connect it once and raea cloud keeps it for you"}: your links, who watched them and your posts all show here.</p>
    ${c?.error ? `<p class="pubs-err">${glyph("info", 14)}${esc(c.error)}</p>` : ""}
    <button class="primary" data-act="connect"${c?.starting ? " disabled" : ""}>${c?.starting ? "Getting a code…" : desk ? "Open Settings" : c?.error ? "Try again" : "Connect raea.io"}</button></div>`
}

const D = () => globalThis.raeaDesktop
const NET = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", linkedin: "LinkedIn", x: "X", facebook: "Facebook", threads: "Threads", pinterest: "Pinterest", bluesky: "Bluesky" }
const netName = (n) => NET[n] ?? String(n ?? "").replace(/^./, (c) => c.toUpperCase())
const STATUS = { published: ["Published", "ok"], queued: ["Scheduled", "wait"], uploading: ["Sending", "wait"], processing: ["Processing", "wait"], failed: ["Failed", "bad"], canceled: ["Canceled", "off"] }
/** a project's id from a link's item (`local:<workspace>:<project>`, desktop.ts linkItem) or its own field */
/** what a link or post names as its project: the desktop's item (local:<workspace>:<project id>), the cloud's
 *  (project:<id>), or a link's own `project` (a repo name, from `raea share`) */
const projectKeys = (x) => [/^(?:local:[^:]+:|project:)(.+)$/.exec(x.item ?? "")?.[1], x.project].filter(Boolean)

/** a person's face where all we have is a name: their initials on a colour of their own */
function person(name, size = 26) {
  const n = String(name || "?").trim()
  const parts = n.split(/\s+/)
  const ini = ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()
  let h = 0
  for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360
  return `<i class="pubs-av" title="${esc(n)}" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px;background:linear-gradient(140deg,hsl(${h} 70% 62%),hsl(${(h + 40) % 360} 65% 48%))">${esc(ini)}</i>`
}

async function load() {
  const [pub, projects, agents] = await Promise.all([
    D()?.published ? D().published() : api("/v1/published"),
    api("/v1/projects?limit=300").then((j) => j.data ?? []).catch(() => []),
    api("/v1/agents").then((j) => j.data ?? []).catch(() => []),
  ])
  const P = new Map(projects.map((p) => [p.id, p]))
  const A = new Map(agents.map((a) => [a.id, a]))
  // a link or post that names its project by folder or title, not id: matched only when one project has that name
  // (11-28: two projects with one title crossed their links)
  const named = new Map()
  for (const p of projects) for (const n of [p.repo, p.title].filter(Boolean)) { const k = String(n).toLowerCase(); named.set(k, named.has(k) && named.get(k) !== p ? null : p) }
  const byName = { get: (k) => named.get(k) ?? undefined }
  const from = (keys) => {
    const p = keys.map((k) => P.get(k) ?? byName.get(String(k).toLowerCase())).find(Boolean)
    return p ? { project: p, agent: A.get(p.agent) ?? null } : { project: null, agent: null }
  }
  const rows = [
    ...(pub.links ?? []).map((l) => ({ kind: "link", id: l.id, at: l.created_at ?? 0, l, ...from(projectKeys(l)) })),
    ...(pub.posts ?? []).map((p) => ({ kind: "post", id: p.id, at: p.created_at ?? p.at ?? 0, p, ...from(projectKeys(p)) })),
  ].sort((a, b) => b.at - a.at)
  return { rows, why: pub.why ?? {}, connect: !!pub.connect }
}

/* ---------- drawing ---------- */

const titleOf = (r) => (r.kind === "link" ? r.l.title : String(r.p.caption ?? "").split("\n")[0].trim()) || r.project?.title || (r.kind === "link" ? "Review link" : "A post")
const dayOf = (ms) => {
  const d = new Date(ms), t = new Date(), y = new Date(Date.now() - 864e5)
  if (d.toDateString() === t.toDateString()) return "Today"
  if (d.toDateString() === y.toDateString()) return "Yesterday"
  return d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", ...(d.getFullYear() === t.getFullYear() ? {} : { year: "numeric" }) })
}

function stats(rows) {
  const links = rows.filter((r) => r.kind === "link"), posts = rows.filter((r) => r.kind === "post")
  const live = links.filter((r) => r.l.state === "live").length
  const views = links.reduce((n, r) => n + (r.l.views || 0), 0)
  const said = links.reduce((n, r) => n + (r.l.guest_comments || 0), 0)
  const out = posts.reduce((n, r) => n + (r.p.targets ?? []).filter((t) => t.status === "published").length, 0)
  const tile = (k, icon, n, label) => `<div class="pubs-stat ${k}"><span class="pubs-sti">${glyph(icon, 17)}</span><b>${n.toLocaleString()}</b><small>${label}</small></div>`
  return `<div class="pubs-stats">
    ${tile("link", "link", live, live === 1 ? "review link live" : "review links live")}
    ${tile("eye", "eye", views, views === 1 ? "view by clients" : "views by clients")}
    ${tile("say", "comment", said, said === 1 ? "client comment" : "client comments")}
    ${tile("pub", "send", out, out === 1 ? "post published" : "posts published")}
  </div>`
}

/** where it came from: the project, and the agent that made it by face */
function origin(r) {
  if (!r.project) return ""
  return `<a class="pubs-from" href="#/projects/${esc(r.project.id)}" title="Open the project">${r.agent ? `${headIcon(r.agent.look, 15)}<span>${esc(r.agent.name)}</span><i>·</i>` : ""}<span class="pubs-proj">${esc(String(r.project.title ?? "").replace(/\s+/g, " ").slice(0, 70))}</span></a>`
}

function linkRow(r) {
  const l = r.l
  const state = l.state === "live" ? (l.approved ? ["Approved", "ok"] : ["Live", "live"]) : l.state === "expired" ? ["Expired", "off"] : ["Stopped", "off"]
  const people = (l.people ?? []).slice(0, 5)
  const facts = [l.versions_count > 1 ? `v${l.versions_count}` : "", l.password ? `${glyph("lock", 12)}Password` : "", l.expires_at && l.state === "live" ? `Until ${new Date(l.expires_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""].filter(Boolean)
  return `<article class="pubs-row" data-kind="link" data-id="${esc(l.id)}">
    <div class="pubs-mark link">${glyph("link", 19)}</div>
    <div class="pubs-main">
      <div class="pubs-t"><b>${esc(titleOf(r))}</b><span class="pubs-pill ${state[1]}">${state[1] === "live" ? `<i class="pubs-dot"></i>` : ""}${state[0]}</span></div>
      <div class="pubs-sub"><span class="pubs-where">${glyph("globe", 13)}raea review link</span>${facts.map((f) => `<span>${f}</span>`).join("")}${l.approved ? `<span class="pubs-ok">${glyph("check", 12)}${esc(l.approved.by || "Approved")}</span>` : ""}</div>
      ${origin(r)}
    </div>
    <div class="pubs-who">
      ${people.length ? `<span class="pubs-faces">${people.map((n) => person(n, 26)).join("")}</span>` : ""}
      <span class="pubs-counts"><span title="Views">${glyph("eye", 13)}${l.views || 0}</span><span title="Comments from clients">${glyph("comment", 13)}${l.guest_comments || 0}</span></span>
    </div>
    <time class="pubs-when" title="${esc(new Date(r.at).toLocaleString())}">${esc(ago(r.at))}</time>
    <div class="pubs-acts">
      ${l.state === "live" && l.url ? `<button class="pubs-act" data-act="copy" title="Copy the link">${glyph("copy", 15)}</button><button class="pubs-act" data-act="open" title="Open it">${glyph("external", 15)}</button>` : ""}
    </div>
  </article>`
}

function postRow(r) {
  const p = r.p, ts = p.targets ?? []
  const nets = [...new Set(ts.map((t) => t.network))]
  const worst = ts.some((t) => t.status === "failed") ? ["Needs a look", "bad"] : ts.every((t) => t.status === "published") && ts.length ? ["Published", "ok"] : p.canceled_at ? ["Canceled", "off"] : ["Scheduled", "wait"]
  return `<article class="pubs-row" data-kind="post" data-id="${esc(p.id)}">
    <div class="pubs-mark nets n${Math.min(nets.length, 3)}">${nets.slice(0, 3).map((n) => `<i>${logo(n, 22)}</i>`).join("") || glyph("send", 19)}</div>
    <div class="pubs-main">
      <div class="pubs-t"><b>${esc(titleOf(r))}</b><span class="pubs-pill ${worst[1]}">${worst[0]}</span></div>
      <div class="pubs-targets">${ts.map((t) => {
        const [s, k] = STATUS[t.status] ?? [t.status, "off"]
        const label = `${logo(t.network, 15)}<span class="pubs-acct">${esc(t.account ? (/^@/.test(t.account) ? t.account : t.account) : netName(t.network))}</span><span class="pubs-st ${k}">${t.status === "queued" && p.at > Date.now() ? esc(new Date(p.at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })) : s}</span>`
        return t.remote_url ? `<a class="pubs-tg" href="${esc(t.remote_url)}" target="_blank" rel="noopener" title="Open it on ${esc(netName(t.network))}">${label}${glyph("external", 11)}</a>` : `<span class="pubs-tg" title="${esc(t.error || netName(t.network))}">${label}</span>`
      }).join("")}</div>
      ${origin(r)}
    </div>
    <div class="pubs-who"></div>
    <time class="pubs-when" title="${esc(new Date(r.at).toLocaleString())}">${esc(ago(r.at))}</time>
    <div class="pubs-acts"></div>
  </article>`
}

function draw() {
  if (!root) return
  if (!data) { root.innerHTML = `<div class="pubs"><div class="pubs-load">${[0, 1, 2, 3].map(() => `<div class="pubs-ghost"></div>`).join("")}</div></div>`; return }
  const want = data.rows.filter((r) => (show === "all" || r.kind === show) && (!q || `${titleOf(r)} ${r.project?.title ?? ""} ${r.agent?.name ?? ""} ${(r.l?.people ?? []).join(" ")} ${(r.p?.targets ?? []).map((t) => `${t.network} ${t.account ?? ""}`).join(" ")}`.toLowerCase().includes(q)))
  const n = (k) => data.rows.filter((r) => k === "all" || r.kind === k).length
  const seg = (k, label) => `<button class="pubs-seg" data-show="${k}" aria-pressed="${show === k}">${label}<small>${n(k)}</small></button>`
  const groups = []
  for (const r of want) { const d = dayOf(r.at); (groups.at(-1)?.day === d ? groups.at(-1) : (groups.push({ day: d, rows: [] }), groups.at(-1))).rows.push(r) }
  // one state at a time (11-28, Shane: "this ui sucks"): not connected is the connect card alone; nothing shared is
  // one empty state, which the Share panel takes the place of while it's open; the tiles and tabs come with rows
  const keep = root.querySelector(".shs")
  if (needsConnect()) {
    root.innerHTML = `<div class="pubs">${connectHtml()}</div>`
    return
  }
  const whys = [data.why.links && show !== "post" ? data.why.links : "", data.why.posts && show !== "link" ? data.why.posts : ""].filter(Boolean)
  const any = data.rows.length > 0
  if (root.closest(".sp-work")) {
    const row = r=>{
      const l=r.l
      const facts=l ? [l.approved?"Approved":l.state,l.password?"Password protected":"",l.versions_count>1?l.versions_count+" versions":"",(l.views||0)+" views",(l.guest_comments||0)+" comments"]
        : (r.p.targets||[]).map(t=>netName(t.network)+" · "+(STATUS[t.status]?.[0]||t.status))
      const actions=l?.state==="live" && /^https:\/\//.test(l.url) ? '<button data-act="copy">Copy link</button><button data-act="open">Open</button>' : ""
      const posts=(r.p?.targets||[]).filter(t=>/^https:\/\//.test(t.remote_url)).map(t=>`<a target="_blank" rel="noopener" href="${esc(t.remote_url)}">${esc(netName(t.network))}</a>`).join("")
      return `<article class="sw-shared" data-id="${esc(r.id)}">
        ${glyph(l?"link":"send",18)}<div><strong>${esc(titleOf(r))}</strong>
        <small>${esc(facts.filter(Boolean).join(" · "))}</small></div><small>${esc(ago(r.at))}</small>
        <footer>${actions}${posts}${r.project?`<a href="#/review/${esc(r.project.id)}">Project</a>`:""}</footer></article>`
    }
    root.innerHTML=`<div class="pubs sw-shares">${whys.map(w=>`<p>${esc(w)}</p>`).join("")}
      ${groups.map(g=>`<section class="sw-group"><h2>${esc(g.day)}</h2>${g.rows.map(row).join("")}</section>`).join("")||`<p class="sp-empty">${q?"No matches":"No shared links or posts yet"}</p>`}</div>`
    if (keep && shareOff) root.firstElementChild.prepend(keep)
    return
  }
  root.innerHTML = `<div class="pubs">
    ${any ? stats(data.rows) : ""}
    ${any ? `<div class="pubs-bar"><div class="pubs-segs" role="group" aria-label="Show">${seg("all", "Everything")}${seg("link", "Review links")}${seg("post", "Posts")}</div></div>` : ""}
    ${whys.map((w) => `<p class="pubs-why">${glyph("info", 14)}${esc(w)}</p>`).join("")}
    ${groups.length ? groups.map((g) => `<section class="pubs-day"><h3>${esc(g.day)}</h3>${g.rows.map((r) => (r.kind === "link" ? linkRow(r) : postRow(r))).join("")}</section>`).join("")
      : shareOff && !q ? ""
      : `<div class="pubs-empty"><div class="pubs-emark">${glyph("share", 26)}</div><b>${q ? "Nothing matches that" : "Nothing shared yet"}</b><p>${q ? "Try another word." : "Send a review link to a client, or publish to your accounts. Everything you send shows here."}</p>${q ? "" : `<button class="primary pubs-start" data-act="share">Share something</button>`}</div>`}
  </div>`
  if (keep && shareOff) root.querySelector(".pubs").prepend(keep)
}

/* ---------- the page ---------- */

export default {
  title: "Share",
  placeholder: "Search what you've shared",
  actions: () => [{ label: "Share something", primary: true, onClick: shareSomething }],
  async mount(el) {
    root = el; data = null; show = "all"; q = ""; shareOff = null; connecting = null
    draw()
    el.addEventListener("click", (e) => {
      const s = e.target.closest("[data-show]")
      if (s) { show = s.dataset.show; draw(); return }
      const a = e.target.closest("[data-act]")
      if (!a) return
      if (a.dataset.act === "share") return shareSomething()
      if (a.dataset.act === "connect") return startConnect()
      if (a.dataset.act === "cancel") { connecting = null; draw(); return }
      if (a.dataset.act === "copycode") return copy(connecting?.code ?? "", "Code copied")
      const row = data?.rows.find((r) => r.id === a.closest("[data-id]")?.dataset.id)
      if (!row) return
      if (a.dataset.act === "copy") copy(row.l.url, "Review link copied")
      if (a.dataset.act === "open") window.open(row.l.url, "_blank", "noopener")
    })
    let result
    try { result = await load() } catch (e) { result = { rows: [], why: { links: `Couldn't read what you've shared: ${e.message}` } } }
    if (root === el) { data = result; draw() }
  },
  unmount() { shareOff?.(); connecting = null; root = null },
  search(text, meta) { q = text.toLowerCase(); draw(); if (text && data) meta(`${root?.querySelectorAll(".pubs-row").length ?? 0} found`) },
}
