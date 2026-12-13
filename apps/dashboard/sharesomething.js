// Share something, from the Share page (11-28, Shane: "a 'Share something' flow on the Share page: find content, make a
// review link or publish, and connect social accounts right there"). One panel over the page's list, three parts:
//   find it      the workspace's projects with something to show (delivered, or waiting on you with a version), by name
//   share it     a review link (copied, made on raea's storage when the project lives on this computer: sharelink.js),
//                or Publish (the project goes to its Publish stop with the post drafted: publishcard.js draft)
//   accounts     where a post can go: each connected account by its network's mark, and Connect for the networks that
//                aren't. Accounts are connected on raea.io (raea-api holds the tokens); the panel reads them again
//                when the person comes back to this window
//   openShare(host, { changed() }) -> close()
import { api, esc, ago } from "/base.js"
import { logo, toast } from "/ui.js"
import { glyph } from "/glyphs.js"
import * as SL from "/sharelink.js"
import * as PUB from "/publishcard.js"
import { planChip, upgrade, PLANS_URL } from "/plan.js"

const DONE = ["done", "delivered"]
/** where accounts are connected: raea.io's account page */
export const CONNECT_URL = "https://raea.io/account/#connections"

/** a project that has something to share: delivered, or a version waiting on the person */
export const shareable = (p) => DONE.includes(p.status) || (p.status === "needs_you" && (p.waiting?.links?.length ?? 0) > 0)
/** what it is in a few words: where it stands */
const standing = (p) => (DONE.includes(p.status) ? "Delivered" : "Waiting on you")
/** its first picture, for the row (the stop's or the last report's) */
const picOf = (p) => [...(p.waiting?.links ?? []), ...[...(p.reports ?? [])].reverse().flatMap((r) => r.links ?? [])].find((u) => /\.(png|jpe?g|webp|gif)(\?|$)/i.test(u)) ?? null

export function openShare(host, { changed = () => {} } = {}) {
  const el = document.createElement("section")
  el.className = "shs"
  el.setAttribute("aria-label", "Share something")
  host.prepend(el)
  let projects = null, accts = null, q = "", pick = null, busy = false
  const draw = () => {
    if (!el.isConnected) return
    const list = (projects ?? []).filter((p) => shareable(p) && (!q || `${p.title} ${p.client_name ?? ""}`.toLowerCase().includes(q)))
    const p = pick && (projects ?? []).find((x) => x.id === pick)
    // nothing to share at all: one line, not two empty columns (11-28, Shane: "this ui sucks")
    if (projects && !q && !projects.some(shareable)) {
      el.innerHTML = `<header class="shs-h"><b>Share something</b><span></span><button class="shs-x" data-shs="close" aria-label="Close" title="Close">${glyph("x", 16)}</button></header>
        <p class="shs-none big">${glyph("share", 22)}<span>Nothing to share yet. A project shows here once it's delivered, or has a version waiting on you.</span></p>`
      return
    }
    el.innerHTML = `<header class="shs-h"><b>Share something</b><span>Find the work, then send a review link or publish it</span><button class="shs-x" data-shs="close" aria-label="Close" title="Close">${glyph("x", 16)}</button></header>
      <div class="shs-cols">
        <div class="shs-find">
          <label class="shs-q">${glyph("search", 15)}<input data-shs-q placeholder="Find a project" value="${esc(q)}" autocomplete="off"></label>
          <div class="shs-list" role="listbox" aria-label="Projects">${projects == null ? `<p class="shs-none">Looking…</p>` : list.length ? list.slice(0, 40).map((x) => row(x, x.id === pick)).join("") : `<p class="shs-none">${q ? "No project by that name" : "Nothing to share yet: a project shows here once it's delivered or has a version for you"}</p>`}</div>
        </div>
        <div class="shs-do">${p ? doHtml(p) : `<p class="shs-none big">${glyph("share", 22)}<span>Pick a project on the left</span></p>`}${acctsHtml()}</div>
      </div>`
    const inp = el.querySelector("[data-shs-q]")
    inp.oninput = () => { q = inp.value.toLowerCase(); const at = inp.selectionStart; draw(); const n = el.querySelector("[data-shs-q]"); n.focus(); n.setSelectionRange(at, at) }
  }
  const row = (p, on) => {
    const pic = picOf(p)
    return `<button class="shs-row" role="option" aria-selected="${on}" data-shs-pick="${esc(p.id)}">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : `<span class="shs-ic">${glyph("box", 16)}</span>`}<span class="shs-t"><b>${esc(p.title)}</b><small>${esc([standing(p), ago(p.updated_at > 1e12 ? p.updated_at : p.updated_at * 1000)].filter(Boolean).join(" · "))}</small></span></button>`
  }
  const doHtml = (p) => {
    const delivered = DONE.includes(p.status)
    const posted = !!p.publish?.post
    const pubWhy = posted ? "Already posted from this project: see it in the list" : !delivered ? "Once it's delivered" : accts?.upgrade ? "Part of raea Pro" : accts?.connect ? "Connect your raea.io account first" : !accts?.accounts?.length ? "Connect an account below first" : ""
    return `<div class="shs-p"><b>${esc(p.title)}</b><span>${esc(standing(p))}</span></div>
      <button class="shs-opt" data-shs="link"${busy ? " disabled" : ""}><span class="shs-tile link">${glyph("link", 18)}</span><span class="shs-ot"><b>Review link</b><small>Anyone with it can watch and leave notes; it's copied for you</small></span></button>
      <button class="shs-opt" data-shs="publish"${pubWhy || busy ? " disabled" : ""} title="${esc(pubWhy)}"><span class="shs-tile pub">${glyph("send", 18)}</span><span class="shs-ot"><b>Publish${accts?.upgrade ? planChip("Pro") : ""}</b><small>${esc(pubWhy || "To your accounts, now or at a time: the post is drafted for you to check")}</small></span></button>`
  }
  // where posts go: what's connected, and one way to add another (11-28: seven "Connect X on raea.io" chips were noise)
  const acctsHtml = () => {
    if (!accts) return `<div class="shs-acc"><p class="shs-none">Reading your accounts…</p></div>`
    if (accts.upgrade) return `<div class="shs-acc"><h4>Posts go to</h4><p class="shs-none">Publishing to your accounts comes with raea Pro. <a href="${PLANS_URL}" target="_blank" rel="noopener">See plans</a></p></div>`
    if (accts.connect || (!accts.available && accts.why)) return `<div class="shs-acc"><p class="shs-none">${esc(accts.why || "Connect your raea.io account to publish")}</p></div>`
    const have = accts.accounts ?? []
    const desk = !!globalThis.raeaDesktop
    const add = `<button class="shs-net add" data-shs-connect="any" title="${desk ? "Connect accounts in Plugins" : "Accounts are connected on raea.io: it opens in a new tab"}">${glyph("plus", 14)}<span>${have.length ? "Another account" : "Connect an account"}${desk ? "" : " on raea.io ↗"}</span></button>`
    return `<div class="shs-acc"><h4>Posts go to</h4>
      <div class="shs-nets">${have.map((a) => `<span class="shs-net on${a.broken ? " broken" : ""}" title="${esc(a.broken ? `${a.title}: ${a.broken}` : a.title)}">${logo(a.provider, 18)}<span>${esc(a.name || a.title)}</span>${a.broken ? `<em>Reconnect</em>` : ""}</span>`).join("")}${add}</div></div>`
  }
  const readAccts = async (fresh) => { accts = await PUB.accounts(fresh); draw() }
  // back from raea.io: the accounts as they are now
  let away = false
  const back = () => { if (away) { away = false; readAccts(true) } }
  window.addEventListener("focus", back)
  const close = () => { window.removeEventListener("focus", back); el.remove() }
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-shs], [data-shs-pick], [data-shs-connect]")
    if (!b || b.disabled) return
    if (b.dataset.shsPick) { pick = b.dataset.shsPick; draw(); return }
    // one place connects things: raea.app's Plugins page (11-28: this sent the person to a browser and said so only
    // after). raea cloud has no such page yet, so its button says where it goes before the click
    if (b.dataset.shsConnect) {
      if (globalThis.raeaDesktop) { close(); location.hash = "#/plugins"; return }
      away = true; window.open(CONNECT_URL, "_blank", "noopener"); toast("When it's connected on raea.io, come back here: the accounts refresh"); return
    }
    const p = (projects ?? []).find((x) => x.id === pick)
    if (b.dataset.shs === "close") return close()
    if (!p) return
    busy = true; draw()
    try {
      if (b.dataset.shs === "link") { await SL.copyLink(p); changed() }
      if (b.dataset.shs === "publish") {
        if (accts?.upgrade) { await upgrade("publish"); return }
        const next = await PUB.draft(p)
        if (next) { close(); location.hash = `#/projects/${next.id}` }
      }
    } finally { busy = false; draw() }
  })
  draw()
  // the newest one picked, so the panel opens on what it can do rather than an empty half
  api("/v1/projects?limit=100").then((j) => { projects = (j.data ?? []).sort((a, b) => b.updated_at - a.updated_at); pick ??= projects.find(shareable)?.id ?? null; draw() }).catch((e) => { projects = []; toast(`Couldn't read the projects: ${e.message}`); draw() })
  readAccts(false)
  setTimeout(() => el.querySelector("[data-shs-q]")?.focus(), 0)
  return close
}

const css = document.createElement("style")
css.textContent = `
.shs { margin: 0 0 22px; border: 1px solid var(--line); border-radius: 16px; background: var(--card, var(--bg)); overflow: hidden; }
.shs-h { display: flex; align-items: baseline; gap: 10px; padding: 14px 16px 12px; border-bottom: 1px solid var(--line); }
.shs-h b { font-size: 15px; font-weight: 600; color: var(--ink); }
.shs-h span { font-size: 13px; color: var(--ink-3); flex: 1; }
.shs-x { border: 0; background: none; color: var(--ink-3); cursor: pointer; padding: 4px; border-radius: 6px; align-self: center; }
.shs-x:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 7%, transparent); }
.shs-cols { display: grid; grid-template-columns: minmax(240px, 1fr) minmax(280px, 1.2fr); min-height: 320px; }
.shs-find { border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
.shs-q { display: flex; align-items: center; gap: 8px; margin: 12px; padding: 0 11px; height: 36px; border: 1px solid var(--line); border-radius: 10px; color: var(--ink-3); }
.shs-q input { flex: 1; border: 0; background: none; outline: none; color: var(--ink); font: 14px var(--sans, system-ui); }
.shs-list { overflow: auto; max-height: 360px; padding: 0 8px 10px; }
.shs-row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 8px; border: 0; border-radius: 10px; background: none; text-align: left; cursor: pointer; color: var(--ink); }
.shs-row:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.shs-row[aria-selected="true"] { background: color-mix(in srgb, var(--accent, #f0612e) 14%, transparent); }
.shs-row img, .shs-ic { width: 44px; height: 32px; border-radius: 6px; object-fit: cover; flex: none; display: grid; place-items: center; background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink-3); }
.shs-t { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
.shs-t b { font-size: 13.5px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shs-t small { font-size: 12px; color: var(--ink-3); }
.shs-do { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
.shs-p { display: flex; align-items: baseline; gap: 8px; margin-bottom: 2px; }
.shs-p b { font-size: 15px; font-weight: 600; color: var(--ink); }
.shs-p span { font-size: 12.5px; color: var(--ink-3); }
.shs-opt { display: flex; align-items: center; gap: 12px; padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); text-align: left; cursor: pointer; color: var(--ink); }
.shs-opt:hover:not(:disabled) { border-color: var(--ink-3); }
.shs-opt:disabled { opacity: .55; cursor: default; }
.shs-tile { width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; color: #fff; flex: none; }
.shs-tile.link { background: linear-gradient(140deg, #6aa8ff, #3a6fe0); }
.shs-tile.pub { background: linear-gradient(140deg, #ff8a5c, #e5482a); }
.shs-ot { display: flex; flex-direction: column; gap: 2px; }
.shs-ot b { font-size: 14px; font-weight: 600; }
.shs-ot small { font-size: 12.5px; color: var(--ink-3); line-height: 1.35; }
.shs-acc { margin-top: 6px; padding-top: 12px; border-top: 1px solid var(--line); }
.shs-acc h4 { margin: 0 0 8px; font-size: 12.5px; font-weight: 600; color: var(--ink-2); }
.shs-acc h4 small { font-weight: 500; color: var(--ink-3); margin-left: 4px; }
.shs-acc a { color: var(--accent, #f0612e); }
.shs-nets { display: flex; flex-wrap: wrap; gap: 6px; }
.shs-net { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px 0 7px; border: 1px dashed var(--line); border-radius: 999px; background: none; color: var(--ink-2); font: 12.5px var(--sans, system-ui); cursor: pointer; }
.shs-net:hover { color: var(--ink); border-color: var(--ink-3); }
.shs-net.on { border-style: solid; background: var(--bg); color: var(--ink); cursor: default; }
.shs-net.add { border-style: dashed; color: var(--ink-3); }
.shs-net em { font-style: normal; color: #e5482a; font-weight: 600; }
.shs-none { margin: 6px 4px; font-size: 13px; color: var(--ink-3); line-height: 1.45; }
.shs-none.big { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 140px; }
@media (max-width: 720px) { .shs-cols { grid-template-columns: 1fr; } .shs-find { border-right: 0; border-bottom: 1px solid var(--line); } }
`
document.head.appendChild(css)
