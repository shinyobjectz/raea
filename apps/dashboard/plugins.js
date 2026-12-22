// Plugins (12-02, Shane: "add a plugins page to the cloud app like we do on desktop above the avatar just with the cloud
// based plugin/integration pool and these zernio ones too"): everything a raea cloud workspace connects, as raea.app's
// Plugins page has it. Category chips on top and the page's search; what's connected first (the workspace's and each
// client's, one row each, Disconnect in its row); then tiles, one click to connect:
//   Ads and social   ad accounts and accounts to post from, through Zernio (harness/zernio.ts)
//   Apps             Composio's pool of some 1,800 apps (harness/composio.ts), searched live, more on request
//   Included         the tools every agent has, nothing to connect (GET /v1/tools)
// A tile opens one sheet when the workspace has clients: the workspace's row, then each client's, each saying what it
// has connected (or that its link is out) with its actions in the row: sign in yourself, or send someone at the client
// a link (Zernio: the client's connect page, copied or emailed; Composio: its sign-in link, copied). Each client's own
// page in Settings shows the same accounts.
import { api, esc, state, toolId } from "/app.js"
import { ask, copy, icon, logo, toast } from "/ui.js"
import { flow, step } from "/sheet.js"
import { settingsAccess } from "./settings-controls.js"
import { pluginPages, pluginCatalog } from "./workspace-path.js"

const FOLD = 6
const ZN_LOGO = { metaads: "facebook", googleads: "googleads", redditads: "reddit", facebookads: "facebook", tiktokads: "tiktok", linkedinads: "linkedin", pinterestads: "pinterest", xads: "x", twitterads: "x", snapchatads: "snapchat", snapchat: "snapchat", snapchatads2: "snapchat", twitter: "x" }
const ZN_NAME = { metaads: "Meta Ads", tiktokads: "TikTok Ads", googleads: "Google Ads", linkedinads: "LinkedIn Ads", snapchatads: "Snapchat Ads", pinterestads: "Pinterest Ads", xads: "X Ads", redditads: "Reddit Ads", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook", linkedin: "LinkedIn", twitter: "X", threads: "Threads", pinterest: "Pinterest" }
/** an ads account's platform, as the tile that connects it is named (Meta's ads account is "metaads") */
const ADS_OF = { facebook: ["metaads", "facebookads"], tiktok: ["tiktokads"], googleads: ["googleads"], linkedin: ["linkedinads"], snapchatads: ["snapchatads"], pinterest: ["pinterestads"], twitter: ["xads", "twitterads"], redditads: ["redditads"] }
const mark = (id, size = 28) => logo(ZN_LOGO[id] ?? id, size)
const appMark = (src, size = 28) => (src ? `<img class="ui-logo" src="${esc(src)}" alt="" width="${size}" height="${size}" loading="lazy">` : icon("plug", size))

let root = null, d = null, q = "", cat = "all", page = "connections", allConnected = false, seek = 0

document.head.insertAdjacentHTML("beforeend", `<style id="plugins-css">
.plg { max-width: 1080px; margin: 0 auto; padding: 4px 4px 48px; }
.plg .plg-chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 2px 0 20px; }
.plg .plg-chips .chip[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--card); }
.plg h2 { font: 600 13px/1.2 var(--sans); color: var(--ink-3); text-transform: uppercase; letter-spacing: .05em; margin: 26px 0 10px; display: flex; align-items: baseline; gap: 8px; }
.plg h2 small { text-transform: none; letter-spacing: 0; font-weight: 400; color: var(--ink-4); }
.plg .plg-rows { border: 1px solid var(--line); border-radius: 12px; background: var(--card); overflow: hidden; }
.plg .plg-row { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-top: 1px solid var(--line); }
.plg .plg-row:first-child { border-top: 0; }
.plg .plg-row .k { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.plg .plg-row .k b { font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plg .plg-row .k span { font-size: 12.5px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plg .plg-row .warn { color: var(--warn); }
.plg .plg-row button, .plg .plg-more { border: 1px solid var(--line); background: var(--card); border-radius: 8px; padding: 5px 11px; font: 500 12.5px/1.2 var(--sans); color: var(--ink-2); cursor: pointer; }
.plg .plg-row button:hover, .plg .plg-more:hover { color: var(--ink); border-color: var(--line-2); }
.plg .plg-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.plg .plg-tile { text-align: left; border: 1px solid var(--line); background: var(--card); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 8px; cursor: pointer; font: inherit; color: inherit; min-height: 118px; transition: border-color .15s, box-shadow .15s; }
.plg .plg-tile:hover { border-color: var(--line-2); box-shadow: var(--shadow); }
.plg .plg-tile[disabled] { cursor: default; }
.plg .plg-tile .t { display: flex; align-items: center; gap: 10px; }
.plg .plg-tile .t b { font-weight: 600; }
.plg .plg-tile p { margin: 0; font-size: 12.5px; color: var(--ink-3); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; flex: 1; }
.plg .plg-tile .f { font-size: 12px; color: var(--ink-3); }
.plg .plg-tile .f.on { color: var(--ok); }
.plg .plg-none { padding: 18px; color: var(--ink-3); border: 1px dashed var(--line); border-radius: 12px; }
.plg .plg-more { display: block; margin: 12px auto 0; }
.plg .ui-logo, .plg .plg-tile svg { border-radius: 7px; flex: none; }
.plg-who { display: flex; flex-direction: column; gap: 2px; margin: 2px -10px 0; }
.plg-who .h { margin: 12px 10px 4px; font: 600 11.5px/1.2 var(--sans); color: var(--ink-4); text-transform: uppercase; letter-spacing: .05em; display: flex; align-items: center; gap: 10px; }
.plg-who .h input { margin-left: auto; text-transform: none; letter-spacing: 0; font: 400 12.5px/1.2 var(--sans); padding: 5px 9px; border: 1px solid var(--line); border-radius: 7px; background: var(--card); color: var(--ink); width: 180px; }
.plg-who .r { display: flex; align-items: center; gap: 12px; padding: 9px 10px; border-radius: 10px; }
.plg-who .r:hover { background: var(--hover, rgba(127,127,127,.07)); }
.plg-who .av { width: 32px; height: 32px; border-radius: 8px; flex: none; display: grid; place-items: center; background: var(--line); color: var(--ink-2); font: 600 13px/1 var(--sans); overflow: hidden; }
.plg-who .av img { width: 100%; height: 100%; object-fit: cover; }
.plg-who .k { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.plg-who .k b { font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plg-who .k span { font-size: 12.5px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plg-who .k span.on { color: var(--ok); }
.plg-who .acts { display: flex; align-items: center; gap: 6px; flex: none; }
.plg-who .acts button { border: 1px solid var(--line); background: var(--card); border-radius: 8px; padding: 6px 11px; font: 500 12.5px/1.2 var(--sans); color: var(--ink-2); cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.plg-who .acts button:hover { color: var(--ink); border-color: var(--line-2); }
.plg-who .acts button.go { background: var(--ink); border-color: var(--ink); color: var(--card); }
.plg-who .acts button.go:hover { opacity: .9; color: var(--card); }
.plg-who .acts button.quiet { border-color: transparent; background: none; color: var(--ink-3); padding: 6px 6px; }
.plg-who .acts button.quiet:hover { color: var(--ink); }
.plg-who .none { margin: 6px 10px; font-size: 12.5px; color: var(--ink-3); }
</style>`)

/* ---------- what's here ---------- */

async function load() {
  const ws=state.ws, group=pluginPages[page][1]
  const get = (p) => api(p,{ws}).catch(() => null)
  const [clients, composio, zn, tools, cat0, me] = await Promise.all([get("/v1/clients"), group!=="zernio" && get("/v1/composio/accounts"), group!=="composio" && get("/v1/zernio/accounts"), group==="all" && get("/v1/tools"), group!=="zernio" && get("/v1/composio/toolkits"), get("/v1/settings")])
  const list = clients?.data ?? []
  // each client's Zernio accounts and link: a few small reads, side by side
  const perClient = zn?.on ? await Promise.all(list.map((c) => get(`/v1/zernio/accounts?client=${encodeURIComponent(c.id)}`))) : []
  return {
    clients: list,
    unavailable: !clients || group!=="zernio" && (!composio || !cat0) || group!=="composio" && (!zn || perClient.some(x=>!x)),
    composio: composio?.data ?? [],
    zn: { "": zn, ...Object.fromEntries(list.map((c, i) => [c.id, perClient[i]])) },
    znOn: !!zn?.on,
    platforms: zn?.platforms ?? { ads: [], posting: [] },
    tools: tools?.data ?? [],
    apps: cat0?.data ?? [],
    next: cat0?.next_cursor ?? null,
    admin: settingsAccess(me?.you).admin,
  }
}
const clientName = (id) => d.clients.find((c) => c.id === id)?.name ?? "an identity"

/** every connected account, the workspace's and each client's: Zernio's and Composio's, one shape */
function connected() {
  const zn = Object.entries(d.zn).flatMap(([client, z]) => (z?.data ?? []).map((a) => ({
    key: `zn:${a.id}`, kind: "zernio", id: a.id, client: client || null, ic: mark(a.platform, 22), name: a.name,
    what: `${ZN_NAME[a.platform] ?? a.platform}${a.kind === "ads" ? " · ad account" : ""}`, ok: a.ok, at: null, q: `${a.name} ${a.platform} ${ZN_NAME[a.platform] ?? ""} ads social`,
  })))
  const cx = d.composio.map((a) => ({
    key: `cx:${a.id}`, kind: "composio", id: a.id, slug: a.toolkit, client: a.client, ic: appMark(a.logo, 22), name: a.label ? `${a.name}: ${a.label}` : a.name,
    what: a.status === "initiated" ? "Waiting for the sign-in" : a.owner === "client" ? "Identity account" : "App", at: a.created_at, ok: a.status === "active" || a.status === "initiated", q: `${a.name} ${a.toolkit} ${a.label ?? ""}`,
  }))
  return [...zn, ...cx]
}
const zernioTiles = () => [
  ...d.platforms.ads.map((p) => ({ key: `zn-ads:${p.id}`, kind: "zernio", ads: true, id: p.id, name: p.name, about: p.note ?? "Run ads from the ad account", ic: mark(p.id), q: `${p.name} ${p.id} ads advertising paid` })),
  ...d.platforms.posting.map((p) => ({ key: `zn-post:${p.id}`, kind: "zernio", ads: false, id: p.id, name: p.name, about: "Post videos and pictures from it", ic: mark(p.id), q: `${p.name} ${p.id} social post publish` })),
]
/** how many accounts a Zernio tile has, the workspace's and its clients' */
const znCount = (t) => Object.values(d.zn).reduce((n, z) => n + (z?.data ?? []).filter((a) => (t.ads ? (ADS_OF[t.id] ?? [t.id]).includes(a.platform) : a.platform === t.id)).length, 0)

/* ---------- the page ---------- */

const CATS = [["all", "All"], ["ads", "Ads and social"], ["apps", "Apps"], ["included", "Included"]]
const hit = (s) => !q || s.toLowerCase().includes(q)

function draw() {
  if (!root) return
  if (!d) { root.innerHTML = `<div class="plg"><div class="plg-none">Looking…</div></div>`; return }
  const conns = pluginCatalog(page,connected()).filter((c) => hit(`${c.q} ${c.client ? clientName(c.client) : ""}`))
  const shown = allConnected ? conns : conns.slice(0, FOLD)
  const zt = d.znOn ? zernioTiles().filter((t) => hit(t.q)) : []
  const apps = d.apps.filter((a) => a.slug !== "composio" && hit(`${a.name} ${a.slug} ${a.description} ${(a.categories ?? []).join(" ")}`))
  const tools = d.tools.filter((t) => hit(`${t.name} ${t.what}`))
  const on = (c) => cat === "all" || cat === c
  const rowOf = (c) => `<div class="plg-row" data-key="${esc(c.key)}">${c.ic}<div class="k"><b>${esc(c.name)}</b><span class="${c.ok ? "" : "warn"}">${esc(c.what)} · ${esc(c.client ? `for ${clientName(c.client)}` : "the workspace's")}${c.at ? ` · since ${new Date(c.at * (c.at < 1e12 ? 1000 : 1)).toLocaleDateString([], { month: "short", day: "numeric" })}` : ""}${c.ok ? "" : " · needs connecting again"}</span></div>${d.admin ? `<button type="button" data-act="disconnect">Disconnect</button>` : ""}</div>`
  const tile = (t, foot, footOn) => `<button type="button" class="plg-tile" data-tile="${esc(t.key)}"><span class="t">${t.ic}<b>${esc(t.name)}</b></span><p>${esc(t.about ?? "")}</p><span class="f${footOn ? " on" : ""}">${foot}</span></button>`
  if (root.closest(".sp-work")) {
    const option=(key,mark,label,caption)=>`<button class="sw-row" data-tile="${esc(key)}">${mark}<span><strong>${esc(label)}</strong><small>${esc(caption)}</small></span>${icon("plus",18)}</button>`
    const active=shown.map(c=>`<div class="sw-row" data-key="${esc(c.key)}">${c.ic}<span><strong>${esc(c.name)}</strong>
      <small>${esc([c.what,c.client?clientName(c.client):"Workspace",c.ok?"":"Reconnect"].filter(Boolean).join(" · "))}</small></span>
      ${d.admin && !c.ok && c.slug?'<button data-act="reconnect">Reconnect</button>':""}
      ${d.admin?'<button data-act="disconnect">Disconnect</button>':""}</div>`).join("")
    const list=(title,body,more="")=>body?`<section class="sw-group"><h2>${title}</h2>${body}${more}</section>`:""
    const help=page==="ads"?"Connect ad and social accounts through Zernio. Set ad budgets on the ad platform.":
      page==="apps"?"Connect apps through Composio for this workspace or a specific identity.":
      "Choose a workspace or identity when connecting an account."
    root.innerHTML=`<div class="sw-connections"><p class="sw-hint">${help}</p>
      ${d.unavailable?'<p role="status">Some connections could not load. <button data-act="retry">Try again</button></p>':""}
      ${list("Connected",active,conns.length>FOLD?`<button data-act="all">${allConnected?"Show fewer":"Show all"}</button>`:"")}
      ${list("Ads & social",zt.map(t=>option(t.key,t.ic,t.name,t.about)).join(""))}
      ${list("Apps",apps.map(a=>option("cx:"+a.slug,appMark(a.logo),a.name,a.description)).join(""),d.next?'<button data-act="more">More apps</button>':"")}
      ${tools.length?`<details><summary>Tool prices · ${tools.length}</summary>${tools.map(t=>`<div class="sw-row"><span><strong>${esc(t.name)}</strong><small>${esc(t.what)}</small></span>${esc(t.price)}</div>`).join("")}</details>`:""}
      ${active||zt.length||apps.length||tools.length||d.unavailable?"":page==="ads" && !d.znOn?'<p class="sp-empty">Ad and social connections are unavailable.</p>':'<p class="sp-empty">No matching connections</p>' }</div>`
    return
  }
  root.innerHTML = `<div class="plg">
    <div class="plg-chips" role="group" aria-label="Show">${CATS.map(([k, l]) => `<button type="button" class="chip" data-cat="${k}" aria-pressed="${cat === k}">${l}</button>`).join("")}</div>
    ${conns.length && cat === "all" ? `<h2>Connected <small>${conns.length}</small></h2><div class="plg-rows">${shown.map(rowOf).join("")}</div>${conns.length > FOLD ? `<button type="button" class="plg-more" data-act="all">${allConnected ? "Show fewer" : `Show all ${conns.length}`}</button>` : ""}` : ""}
    ${on("ads") ? `<h2>Ads and social <small>Workspace and identity accounts through Zernio</small></h2>${d.znOn ? (zt.length ? `<div class="plg-grid">${zt.map((t) => { const n = znCount(t); return tile(t, n ? `${n} connected` : t.ads ? "Ad account" : "To post from", n > 0) }).join("")}</div>` : `<div class="plg-none">Nothing here matches.</div>`) : `<div class="plg-none">Ad and social accounts aren't set up on this server yet.</div>`}` : ""}
    ${on("apps") ? `<h2>Apps <small>Drive, Slack, Asana, Linear, Notion and some 1,800 more, through Composio</small></h2>${apps.length ? `<div class="plg-grid">${apps.map((a) => tile({ key: `cx:${a.slug}`, name: a.name, about: a.description, ic: appMark(a.logo) }, a.connected ? `${a.connected} connected` : a.no_auth ? "Nothing to sign in to" : esc((a.categories ?? [])[0] ?? "App"), a.connected > 0)).join("")}</div>${d.next ? `<button type="button" class="plg-more" data-act="more">More apps</button>` : ""}` : `<div class="plg-none">No app matches${q ? ` “${esc(q)}”` : ""}.</div>`}` : ""}
    ${on("included") && tools.length ? `<h2>Included <small>Every agent has these: nothing to connect</small></h2><div class="plg-grid">${tools.map((t) => `<div class="plg-tile" aria-disabled="true"><span class="t">${icon(t.id === "web" ? "globe" : toolId(t.id) === "check" ? "gauge" : t.id === "edit" ? "laptop" : "sparkles", 22)}<b>${esc(t.name)}</b></span><p>${esc(t.what)}</p><span class="f">${esc(t.price === "free" ? "Free" : t.price)}</span></div>`).join("")}</div>` : ""}
  </div>`
}

/* ---------- connecting ---------- */

/** what one owner (the workspace, "", or a client's id) has of a tile now, in a few words: what's connected, else
 *  whether their link is out */
function stateOf(t, owner) {
  if (t.kind === "zernio") {
    const z = d.zn[owner]
    const have = (z?.data ?? []).filter((a) => (t.ads ? (ADS_OF[t.id] ?? [t.id]).includes(a.platform) : a.platform === t.id))
    if (have.length) return { on: true, text: `Connected: ${have.map((a) => a.name).join(", ")}` }
    if (owner && z?.link) return { on: false, text: `Link out${z.link.sent_to ? ` to ${z.link.sent_to}` : ""} · not signed in yet` }
    return { on: false, text: "Not connected" }
  }
  const have = d.composio.filter((a) => a.toolkit === t.slug && (owner ? a.client === owner : !a.client))
  if (have.some((a) => a.status === "active")) return { on: true, text: `Connected${have.length > 1 ? ` (${have.length})` : ""}` }
  if (have.length) return { on: false, text: "Waiting for the sign-in" }
  return { on: false, text: "Not connected" }
}
const initial = (name) => esc((name || "?").trim()[0]?.toUpperCase() ?? "?")

/** one sheet for a tile: the workspace's row, then each client's, each saying what it has and what can be done
 *  (Shane 12-02: "how do we improve this experience?": it was up to four sheets, whose then how then copy or email) */
function who(t) {
  const zn = t.kind === "zernio"
  return step({
    title: `Connect ${t.name}`, lede: t.about ?? "", size: "wide", pick: true,
    build(b, ctx) {
      const box = document.createElement("div")
      box.className = "plg-who"
      const row = (owner, name, av) => {
        const st = stateOf(t, owner)
        const acts = owner
          ? `<button type="button"${st.on ? "" : ` class="go"`} data-a="copy" title="${zn ? `${esc(name)}'s connect page: every platform on it, in your brand` : `A sign-in link for ${esc(name)}`}">${icon("link", 14)}Copy link</button>${zn ? `<button type="button" data-a="email">${icon("send", 14)}Email</button>` : ""}<button type="button" class="quiet" data-a="self" title="When you have their login">Sign in myself</button>`
          : `<button type="button"${st.on ? "" : ` class="go"`} data-a="self">${st.on ? "Add another" : "Sign in"}</button>`
        return `<div class="r" data-o="${esc(owner)}" data-n="${esc(name.toLowerCase())}"><span class="av">${av}</span><span class="k"><b>${esc(name)}</b><span class="${st.on ? "on" : ""}">${esc(st.text)}</span></span><span class="acts">${acts}</span></div>`
      }
      const ws = state.workspaces?.find((w) => w.id === state.ws)?.name ?? "The workspace"
      const many = d.clients.length > 6
      box.innerHTML = `${row("", `${ws} (workspace)`, icon("building", 16))}
        ${d.clients.length ? `<p class="h">Identities${many ? `<input type="search" placeholder="Find an identity" aria-label="Find an identity">` : ""}</p>` : ""}
        ${d.clients.map((c) => row(c.id, c.name, c.logo ? `<img src="${esc(c.logo)}" alt="">` : initial(c.name))).join("")}
        <p class="none" hidden>No identity by that name.</p>`
      box.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-a]")
        if (btn) ctx.answer({ owner: btn.closest(".r").dataset.o, act: btn.dataset.a })
      })
      const find = box.querySelector("input")
      find?.addEventListener("input", () => {
        const w = find.value.trim().toLowerCase()
        let n = 0
        box.querySelectorAll(".r[data-o]:not([data-o=''])").forEach((r) => { const ok = !w || r.dataset.n.includes(w); r.hidden = !ok; n += ok })
        box.querySelector(".none").hidden = n > 0
      })
      b.append(box)
      return { focus: () => box.querySelector("button.go") ?? box.querySelector("button[data-a]") }
    },
  })
}

const opened = (url) => { window.open(url, "_blank", "noopener"); toast("Finish signing in on the tab that opened, then come back") }

/** a tile pressed: with no clients, straight to the sign-in; else the one sheet, and what was picked on it */
async function connect(t) {
  const el=root,ws=state.ws
  const pick = d.clients.length ? await flow(() => who(t)) : { owner: "", act: "self" }
  if (!pick || root!==el || state.ws!==ws) return
  const client = pick.owner || null
  const c = client ? d.clients.find((x) => x.id === client) : null
  try {
    if (t.kind === "zernio") {
      if (pick.act === "self") {
        const r = await api("/v1/zernio/connect", { method: "POST", body: JSON.stringify({ platform: t.id, ads: t.ads, client: client ?? undefined }) })
        return r.redirect_url ? opened(r.redirect_url) : toast("Already connected")
      }
      if (pick.act === "copy") {
        // the client's one connect page (every platform on it): the link they have, else a new one
        const url = d.zn[client]?.link?.url ?? (await api("/v1/zernio/link", { method: "POST", body: JSON.stringify({ client }) })).url
        await copy(url, `Link copied: send it to ${c.name}`)
      } else {
        // to the client's address when it's known; asked for only when it isn't
        const known = c.email ?? c.kit?.contacts?.find((k) => k.email)?.email
        const to = known ?? (await ask({ title: `Email ${c.name} their link`, body: "Their page in your brand, with every platform on it.", input: "line", placeholder: "producer@client.com", ok: "Send" }))
        if (!to || root!==el || state.ws!==ws) return
        const r = await api("/v1/zernio/link", { method: "POST", body: JSON.stringify({ client, email: to.trim() }) })
        toast(r.emailed ? `Sent to ${r.sent_to}` : `Made, but not sent: ${r.why ?? "email isn't set up"}`)
      }
    } else {
      const body = client ? { toolkit: t.slug, client, owner: "client", send: pick.act === "copy" } : { toolkit: t.slug }
      const r = await api("/v1/composio/connect", { method: "POST", body: JSON.stringify(body) })
      if (!r.redirect_url) toast(`${t.name} is on`)
      else if (pick.act === "copy") await copy(r.redirect_url, `Sign-in link copied: send it to ${c.name}`)
      else opened(r.redirect_url)
    }
  } catch (e) { return toast(`Couldn't: ${e.message}`) }
  await refresh()
}

async function disconnect(key) {
  const el=root,ws=state.ws
  const c = connected().find((x) => x.key === key)
  if (!c || !d.admin) return
  if (!(await ask({ title: `Disconnect ${c.name}?`, body: "Workflows and spaces that use this account will lose access. You can reconnect it later.", ok: "Disconnect", danger: true }))) return
  if(root!==el || state.ws!==ws) return
  try {
    if (c.kind === "zernio") await api(`/v1/zernio/accounts/${encodeURIComponent(c.id)}${c.client ? `?client=${encodeURIComponent(c.client)}` : ""}`, { method: "DELETE" })
    else await api(`/v1/composio/accounts/${encodeURIComponent(c.id)}`, { method: "DELETE" })
    toast("Disconnected")
  } catch (e) { toast(`Couldn't: ${e.message}`) }
  refresh()
}

async function refresh() {
  const el=root, result=await load().catch(() => d)
  if(!el || el!==root) return
  d=result
  if(q) await searchApps(q)
  draw()
}

/** the app pool searched at Composio as you type (the page's own list filters what's loaded) */
async function searchApps(text) {
  if(page==="ads" || !d) return
  const n = ++seek
  const r = await api(`/v1/composio/toolkits${text ? `?q=${encodeURIComponent(text)}` : ""}`).catch(() => null)
  if (n !== seek || !r || !d) return
  d.apps = r.data ?? []
  d.next = r.next_cursor ?? null
}

export default {
  title: "Plugins",
  placeholder: "Search plugins and apps",
  actions: () => [],
  async mount(el,key) {
    page=el.closest(".sp-work") && Object.hasOwn(pluginPages,key) && pluginPages[key][1] ? key : "connections"
    root = el; d = null; q = ""; cat = "all"; allConnected = false
    draw()
    el.addEventListener("click", async (e) => {
      const ch = e.target.closest("[data-cat]")
      if (ch) { cat = ch.dataset.cat; return draw() }
      const act = e.target.closest("[data-act]")?.dataset.act
      if (act==="retry") return refresh()
      if (act==="reconnect") {
        const item=connected().find(c=>c.key===e.target.closest("[data-key]").dataset.key)
        if(d.admin && item?.slug) return connect({ kind:"composio", slug:item.slug, name:item.name })
        return
      }
      if (act === "all") { allConnected = !allConnected; return draw() }
      if (act === "more") {
        const r = await api(`/v1/composio/toolkits?cursor=${encodeURIComponent(d.next)}${q ? `&q=${encodeURIComponent(q)}` : ""}`).catch(() => null)
        if (r && el===root) { d.apps = [...d.apps, ...(r.data ?? [])]; d.next = r.next_cursor ?? null; draw() }
        return
      }
      if (act === "disconnect") return disconnect(e.target.closest("[data-key]").dataset.key)
      const t = e.target.closest("[data-tile]")?.dataset.tile
      if (!t) return
      try {
        if (t.startsWith("zn-")) return await connect(zernioTiles().find((x) => x.key === t))
        const a = d.apps.find((x) => `cx:${x.slug}` === t)
        if (a) return await connect({ kind: "composio", slug: a.slug, name: a.name, about: a.description })
      } catch (err) { toast(`Couldn't: ${err.message}`) }
    })
    let result
    try { result = await load() } catch (e) { result = { clients: [], composio: [], zn: {}, znOn: false, platforms: { ads: [], posting: [] }, tools: [], apps: [], next: null, admin: false }; toast(`Couldn't read plugins: ${e.message}`) }
    if (root === el) { d=result; draw(); if(q) {await searchApps(q); draw()} }
  },
  open() { refresh() },
  unmount() { root = null; seek++ },
  async search(text, meta) {
    q = text.trim().toLowerCase()
    draw()
    await searchApps(q)
    draw()
    if (text && root) meta(`${root.querySelectorAll(".plg-tile, .plg-row").length} found`)
  },
}
