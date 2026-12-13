// A swipe graph, drawn (harness/swipe.ts: other people's posts or ads, each measured against its own account and
// sorted by format and style). #/swipe lists the graphs kept; #/swipe/<id> is one, as a map:
//   the head     what it maps and what it rests on, in a line; the accounts, each with its size, and the ones left
//                out with why
//   try first    up to three cells: the ones that work, then an open one whose format and style each work apart
//   the map      formats down, styles across. A cell says how many posts it holds and their median result, over its
//                strongest covers. Colour means one thing: green is working. A cell with too few posts to call is
//                faint and says so; an empty one is a dashed outline
//   by meaning   the same posts laid out by what they are (their readings embedded), near ones alike
//   a cell       opens its posts beside the map, strongest first. A cover plays the post where it's posted (TikTok,
//                Instagram and YouTube players; an ad's own video while its link lasts, else Meta's Ad Library).
//                "Save as fingerprint" makes the cell a concept fingerprint from those posts
//   health       how far it is from usable (harness/swipe.ts health: seeding, usable, proven), what it still needs, and its
//                upkeep: refreshed daily or weekly by its agent, growing by a few accounts a run where it's short
//   12-04     a graph is a component of a fingerprint (docs/fingerprints.md): its page is the fingerprint's, the graph
//             drawn inside it (o.embedded), and a person can move it to another. Posts added by hand are marked where
//             they came from (found in the wild, or ours) and never counted; "Add a post" adds one; Brands lists who
//             the graph pulls from and what each makes
// drawSwipe(host, graph, { fingerprint, watch, run, add, remove, brands, move, fingerprints, embedded }) draws one with
// nothing fetched (the tests and the checks use it); showGraph fetches and wires it.
import { esc, ago } from "/base.js"
// when what a graph rests on was pulled (its oldest account's pull: harness/swipe.ts pulledAt), and whether that's past
// the week after which an agent's next use pulls it again
const pulledOf = (g) => { const at = (g.brands || []).filter((b) => !b.flag).map((b) => b.pulled_at).filter((t) => t > 0); return at.length ? Math.min(...at) : g.updated }
const stale = (t) => Date.now() - t > 7 * 86_400_000

/** the posts added by hand, said: "2 found and 1 of ours added by hand" */
const addedSaid = (xs) => {
  const ours = xs.filter((i) => i.added?.source === "ours").length, found = xs.length - ours
  return `${[found ? `${found} found` : "", ours ? `${ours} of ours` : ""].filter(Boolean).join(" and ")} added by hand`
}
const fmt = (n) => (n == null ? "" : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n))
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const PLATFORM = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", meta_ads: "Meta ads" }
/** a graph's stage, said (12-02, Shane: "to what extent does an initial swipe graph become usable") */
export const STAGE = {
  seeding: ["Seeding", "Too little, or too lopsided, for anything it calls to mean much yet. Use its posts as examples."],
  usable: ["Usable", "Broad and deep enough that what it calls, or its saying nothing beats luck, can go in a brief."],
  proven: ["Proven", "A call has held through two refreshes with new posts in them."],
}
const GROW = [[0, "Refresh only"], [1, "Add up to 1 account a run"], [2, "Add up to 2 accounts a run"], [3, "Add up to 3 accounts a run"], [4, "Add up to 4 accounts a run"]]
const when = (t) => { const d = new Date(t); const today = new Date().toDateString() === d.toDateString(); return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) }
const STATE = { working: "Working", weak: "Falls short", crowded: "Most made, no call", steady: "No call", thin: "Too few to call", open: "Nobody does this" }
/** a cell's median as people say it */
const said = (g, s) => (s == null ? "" : g.kind === "ads" ? `outlasted ${Math.round(s * 100)}%` : `${s.toFixed(1)}× usual`)
/** where a post plays: the platform's own player, or the ad's video */
export function playerOf(i) {
  const id = i.id.slice(i.id.indexOf(":") + 1)
  if (i.platform === "tiktok") return { frame: `https://www.tiktok.com/player/v1/${encodeURIComponent(id)}?autoplay=1&rel=0&description=0&music_info=0` }
  if (i.platform === "instagram") return { frame: `https://www.instagram.com/reel/${encodeURIComponent(id)}/embed/` }
  if (i.platform === "youtube") return { frame: `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&rel=0` }
  return i.video ? { video: i.video } : {}
}

export function drawSwipe(host, g, o = {}) {
  css()
  const [F, S] = g.axes
  const m = g.map
  const item = new Map(g.items.map((i) => [i.id, i]))
  const name = (a, id) => a.labels.find((l) => l.id === id)?.name ?? id
  const used = g.brands.filter((b) => !b.flag)
  const out = g.brands.filter((b) => b.flag)
  const noun = g.kind === "ads" ? "ad" : "post"
  let view = o.view ?? "map"
  let adding = false // the "Add a post" form open
  let brandRows = null // Brands, once fetched
  const origin = (i) => (!i.added ? "pulled" : i.added.source === "ours" ? "ours" : "found")
  const ORIGIN = { ours: ["Ours", "A concept of ours, added by hand: on the map, never counted"], found: ["Found", "Found in the wild and added by hand: on the map, never counted"] }
  const badge = (i) => (origin(i) === "pulled" ? "" : `<span class="sg-orig sg-o-${origin(i)}" title="${esc(ORIGIN[origin(i)][1])}">${ORIGIN[origin(i)][0]}</span>`)
  const added = g.items.filter((i) => i.added)
  let open = null // { row, col } (a cell; a whole format or style when the other is "") or { item }
  /** a cell, or everything in one format or one style */
  const groupOf = (row, col) => (!m ? null : row && col ? m.cells.find((c) => c.row === row && c.col === col) : row ? m.by_row.find((l) => l.id === row) : m.by_col.find((l) => l.id === col)) ?? null
  const titleOf = (row, col) => (row && col ? `${name(F, row)} · ${name(S, col)}` : row ? `${name(F, row)}, any ${S.name.toLowerCase()}` : `${name(S, col)}, any ${F.name.toLowerCase()}`)
  const upOf = (x) => `${x.up} of ${x.n} ${g.kind === "ads" ? "outran their brand's middle ad" : "beat their account's middle post"}`

  const cover = (i, cls = "") => (i?.cover ? `<img class="sg-cv ${cls}" src="${esc(i.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="sg-cv sg-cv-none ${cls}"></span>`)
  const on = (o.fingerprints ?? []).find((f) => f.id === g.fingerprint)
  const moveHtml = () => !o.move ? "" : `<label class="sg-move">On <select data-move aria-label="The fingerprint it's a component of"><option value="">No fingerprint</option>${(o.fingerprints ?? []).map((f) => `<option value="${esc(f.id)}"${f.id === g.fingerprint ? " selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>`
  const head = () => `<header class="sg-head">
      <div class="sg-t">${o.embedded ? "" : on ? `<a class="sg-back" href="#/fingerprints/${encodeURIComponent(on.id)}">${esc(on.name)}</a>` : `<a class="sg-back" href="#/libraries" aria-label="Libraries">Libraries</a>`}${o.embedded ? `<h2>${esc(g.title)}</h2>` : `<h1>${esc(g.title)}</h1>`}
        <p>${m ? `${plural(m.n, noun)} from ${plural(used.length, "account")}` : `${plural(g.items.length, noun)}, still being read`} · ${g.kind === "ads" ? "each ad by how long it ran against its own brand's other ads" : "each post against its own account's usual, a week old or more"} · pulled ${esc(ago(pulledOf(g)))}${stale(pulledOf(g)) ? " (refreshed when an agent next uses it)" : ""}${added.length ? ` · ${esc(addedSaid(added))}, not counted` : ""}</p></div>
      <div class="sg-seg" role="tablist"><button type="button" role="tab" data-view="map" aria-selected="${view === "map"}">What works</button><button type="button" role="tab" data-view="meaning" aria-selected="${view === "meaning"}">By meaning</button>${o.brands ? `<button type="button" role="tab" data-view="brands" aria-selected="${view === "brands"}">Brands</button>` : ""}</div>
    </header>
    ${o.add || o.move ? `<div class="sg-tools">${moveHtml()}${o.add ? `<button type="button" class="sg-addb" data-adding aria-expanded="${adding}">Add a post</button>` : ""}${o.note ? `<span class="sg-up-s">${esc(o.note)}</span>` : ""}</div>` : ""}
    ${adding ? addForm() : ""}
    <div class="sg-accts">${used.map((b) => `<span class="sg-acct" title="${esc([b.industry, b.about].filter(Boolean).join(" · "))}"><b>${esc(b.name)}</b>${b.followers != null ? ` ${fmt(b.followers)}` : ""}<i>${esc(PLATFORM[b.platform] ?? b.platform)}${b.industry ? ` · ${esc(b.industry)}` : ""}</i></span>`).join("")}${out.map((b) => `<span class="sg-acct sg-out" title="${esc(b.flag)}"><b>${esc(b.handle)}</b><i>left out: ${esc(b.flag)}</i></span>`).join("")}</div>`

  // how far from usable, what it needs, and its upkeep
  const healthHtml = () => {
    const h = g.health
    if (!h) return ""
    const [word, line] = STAGE[h.stage] ?? STAGE.seeding
    const short = h.checks.filter((c) => !c.ok)
    const w = g.watch
    const busy = o.busy ? ` disabled` : ""
    return `<section class="sg-health" aria-label="How usable it is">
      <div class="sg-hl"><span class="sg-stage sg-st-${esc(h.stage)}">${esc(word)}</span><span class="sg-hl-t">${esc(line)} <i>${h.checks.length - short.length} of ${h.checks.length} checks pass.</i></span></div>
      ${short.length ? `<details class="sg-needs"${o.needsOpen ? " open" : ""}><summary>What it needs</summary><ul>${h.checks.map((c) => `<li class="${c.ok ? "ok" : ""}"><span class="sg-ck" aria-label="${c.ok ? "Passes" : "Short"}"></span><b>${esc(c.label)}</b><span>${esc(c.have)}</span><i>needs ${esc(c.want)}</i></li>`).join("")}</ul></details>` : ""}
      ${o.watch ? `<div class="sg-up"><span class="sg-up-l">Upkeep</span>
        <div class="sg-seg" role="radiogroup" aria-label="How often its agent keeps it up">${[["off", "Off"], ["day", "Daily"], ["week", "Weekly"]].map(([v, l]) => `<button type="button" role="radio" data-every="${v}" aria-checked="${(w?.every ?? "off") === v}"${busy}>${l}</button>`).join("")}</div>
        <select class="sg-grow" data-grow aria-label="Accounts one run may add"${!w || o.busy ? " disabled" : ""}>${GROW.map(([n, l]) => `<option value="${n}"${(w?.grow ?? 0) === n ? " selected" : ""}>${l}</option>`).join("")}</select>
        <button type="button" class="sg-run" data-run${busy}>Run now</button>
        <span class="sg-up-s">${w ? `Next ${esc(when(w.next))}` : "Not kept up: it changes only when an agent uses it"}${w?.last_response && w.last_bot ? ` · <a href="#/chats/${esc(w.last_bot)}~${esc(w.last_response)}">last run ${esc(ago(w.last_at))}</a>` : ""}${o.said ? ` · ${esc(o.said)}` : ""}</span></div>` : ""}
    </section>`
  }

  const picks = () => !m ? "" : `<section class="sg-picks" aria-label="Try first">${m.picks.length ? m.picks.map((p, k) => `<button type="button" class="sg-pick" data-row="${esc(p.row ?? "")}" data-col="${esc(p.col ?? "")}">
        <span class="sg-pk-n">${k + 1}</span><span class="sg-pk-t"><b>${esc(titleOf(p.row, p.col))}</b><em class="${p.kind === "working" ? "sg-ok" : ""}">${p.kind === "working" ? "Working" : "Open: hardly anyone does it yet"}</em><small>${esc(p.why)}</small></span>
        <span class="sg-pk-cv">${p.see.slice(0, 3).map((id) => cover(item.get(id))).join("")}</span></button>`).join("") : `<p class="sg-none">Nothing here is strong enough to recommend. No format, style or pairing beat its accounts' middle ${noun} more often than luck would. Use the ${noun}s as examples.</p>`}</section>`

  const grid = () => {
    if (!m) return `<p class="sg-none">This graph isn't mapped yet: ${plural(g.items.filter((i) => !i.read).length, noun)} still to read.</p>`
    const rows = F.labels.filter((l) => m.cells.some((c) => c.row === l.id))
    const cols = S.labels.filter((l) => m.cells.some((c) => c.col === l.id))
    const cell = (r, c) => m.cells.find((x) => x.row === r && x.col === c)
    const pick = (r, c) => m.picks.findIndex((p) => (p.row ?? "") === r && (p.col ?? "") === c)
    // a whole format or style: its name, and its call when it has one
    const line = (l, row) => {
      const x = groupOf(row ? l.id : "", row ? "" : l.id), k = pick(row ? l.id : "", row ? "" : l.id)
      const called = x.state === "working" || x.state === "weak"
      return `<button type="button" class="sg-h${called ? ` sg-${x.state}` : ""}" data-row="${row ? l.id : ""}" data-col="${row ? "" : l.id}" title="${esc(l.what)}" aria-label="${esc(`${l.name}: ${plural(x.n, noun)}, ${STATE[x.state]}`)}">${k >= 0 ? `<span class="sg-c-pk">${k + 1}</span>` : ""}${esc(l.name)}${called ? `<i>${x.up} of ${x.n}</i>` : ""}</button>`
    }
    return `<div class="sg-scroll"><table class="sg-grid"><thead><tr><th></th>${cols.map((c) => `<th scope="col">${line(c, false)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${line(r, true)}</th>${cols.map((c) => {
      const x = cell(r.id, c.id), k = pick(r.id, c.id)
      if (!x.n) return `<td><button type="button" class="sg-c sg-open${k >= 0 ? " sg-pick-c" : ""}" data-row="${r.id}" data-col="${c.id}" aria-label="${esc(`${r.name} in ${c.name}: nobody does this`)}">${k >= 0 ? `<span class="sg-c-pk">${k + 1}</span>` : ""}</button></td>`
      return `<td><button type="button" class="sg-c sg-${x.state}${k >= 0 ? " sg-pick-c" : ""}" data-row="${r.id}" data-col="${c.id}" aria-label="${esc(`${r.name} in ${c.name}: ${plural(x.n, noun)}, ${STATE[x.state]}`)}">
          ${k >= 0 ? `<span class="sg-c-pk">${k + 1}</span>` : ""}<span class="sg-c-n">${x.n}</span><span class="sg-c-s">${x.state === "thin" ? (x.n >= 3 ? "one account" : "too few") : esc(said(g, x.score))}</span><span class="sg-c-cv">${x.items.slice(0, 3).map((id) => cover(item.get(id))).join("")}</span></button></td>`
    }).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="sg-key"><span class="sg-k sg-working"></span>Working: its ${noun}s ${g.kind === "ads" ? "outran their own brand's middle ad" : "beat their own account's middle post"} more often than luck explains, in 2 or more accounts <span class="sg-k sg-weak"></span>Falls short, by the same test <span class="sg-k sg-crowded"></span>Most made, no call <span class="sg-k sg-thin"></span>Too few to call <span class="sg-k sg-open"></span>Nobody does this</p>
    <p class="sg-key">Anything without a call is no evidence either way. A format or style name is a call on all its ${noun}s.</p>`
  }

  const meaning = () => {
    const pts = g.items.filter((i) => i.at)
    if (!pts.length) return `<p class="sg-none">These ${noun}s aren't placed by meaning yet.</p>`
    const top = g.kind === "ads" ? 0.65 : 1.5
    const tip = (i) => `<title>${esc(`${i.by}${origin(i) === "pulled" ? "" : ` (${ORIGIN[origin(i)][0].toLowerCase()})`}: ${i.read?.hook || i.caption.slice(0, 80)} (${name(F, i.read?.labels.format)} · ${name(S, i.read?.labels.style)}, ${i.result.label})`)}</title>`
    const dot = (i) => {
      const x = (i.at[0] * 100).toFixed(1), y = (i.at[1] * 100).toFixed(1)
      // ours: a square; found by hand: a ring; pulled: a dot, filled green when it did well for its account
      if (origin(i) === "ours") return `<rect x="${(i.at[0] * 100 - 1.6).toFixed(1)}" y="${(i.at[1] * 100 - 1.6).toFixed(1)}" width="3.2" height="3.2" class="sg-dot-ours" data-item="${esc(i.id)}" tabindex="0">${tip(i)}</rect>`
      if (origin(i) === "found") return `<circle cx="${x}" cy="${y}" r="1.5" class="sg-dot-found" data-item="${esc(i.id)}" tabindex="0">${tip(i)}</circle>`
      return `<circle cx="${x}" cy="${y}" r="${(i.result.score ?? 0) >= top ? 1.7 : 1.2}" class="${(i.result.score ?? 0) >= top ? "sg-dot-ok" : "sg-dot"}" data-item="${esc(i.id)}" tabindex="0">${tip(i)}</circle>`
    }
    return `<div class="sg-mean"><svg viewBox="-4 -4 108 108" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(`${pts.length} ${noun}s placed by what they are`)}">${pts.map(dot).join("")}</svg>
      <p class="sg-key"><span class="sg-k sg-working sg-round"></span>Did well for its account.${added.some((i) => origin(i) === "ours") ? ` <span class="sg-k sg-k-ours"></span>Ours.` : ""}${added.some((i) => origin(i) === "found") ? ` <span class="sg-k sg-k-found sg-round"></span>Found by hand.` : ""} ${noun[0].toUpperCase() + noun.slice(1)}s near each other are alike in what they are, whoever made them. Nearness says nothing about what works.</p></div>`
  }

  // a post added by hand (swipe-store.ts POST /posts): found in the wild, or a concept of ours
  const addForm = () => `<form class="sg-add" data-addform>
      <input name="url" type="url" required placeholder="Its link: a TikTok, Reel, Short, Meta ad, or our own render" aria-label="Its link">
      <div class="sg-seg" role="radiogroup" aria-label="Where it's from"><label><input type="radio" name="source" value="wild" checked> Found in the wild</label><label><input type="radio" name="source" value="ours"> Ours</label></div>
      <input name="maker" placeholder="Its maker, if the link doesn't say (a handle or a brand)" aria-label="Its maker">
      <select name="format" aria-label="${esc(F.name)}"><option value="">${esc(F.name)}: read it for me</option>${F.labels.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join("")}</select>
      <select name="style" aria-label="${esc(S.name)}"><option value="">${esc(S.name)}: read it for me</option>${S.labels.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join("")}</select>
      <input name="hook" placeholder="Its hook, in a few words" aria-label="Its hook">
      <input name="note" placeholder="What it is, or why it's here" aria-label="What it is">
      <p class="sg-key">It goes on the map beside the posts it's like, marked where it came from. It's never counted in what works: only posts pulled from the graph's accounts are measured.</p>
      <div class="sg-add-b"><button type="submit" class="sg-run">Add</button><button type="button" class="sg-x2" data-adding>Cancel</button></div>
    </form>`

  const brandsView = () => {
    if (!brandRows) return `<p class="sg-none">Loading the brands…</p>`
    if (!brandRows.length) return `<p class="sg-none">No brands yet.</p>`
    return `<div class="sg-brands">${brandRows.map((b) => {
      const here = b.graphs.find((x) => x.id === g.id)
      return `<article class="sg-brand"><header><b>${esc(b.name)}</b>${b.ours ? `<span class="sg-orig sg-o-ours">Ours</span>` : ""}${here?.role ? `<i>${esc(here.role)}</i>` : ""}</header>
        <p>${b.site ? `<a href="${esc(/^https?:/.test(b.site) ? b.site : `https://${b.site}`)}" target="_blank" rel="noopener noreferrer">${esc(b.key)}</a>` : ""}${b.industry ? ` · ${esc(b.industry)}` : ""}</p>
        ${b.about ? `<p class="sg-why">${esc(b.about)}</p>` : ""}
        <p>${b.accounts.map((a) => `${esc(PLATFORM[a.platform] ?? a.platform)} @${esc(a.handle)}${a.followers != null ? ` ${fmt(a.followers)}` : ""}`).join(" · ") || "Known from posts added by hand"}</p>
        <p>${plural(b.posts, noun)} pulled${b.added ? ` · ${b.added} added by hand` : ""}${b.graphs.length > 1 ? ` · in ${plural(b.graphs.length, "graph")}` : ""}</p>
        ${b.makes.length ? `<p class="sg-makes">Makes: ${b.makes.map((x) => `${esc(x.format)} · ${esc(x.style)} (${x.posts})`).join(", ")}</p>` : ""}</article>`
    }).join("")}</div>`
  }

  const card = (i) => `<article class="sg-post" data-item="${esc(i.id)}"><button type="button" class="sg-play" data-play="${esc(i.id)}" aria-label="${esc(`Play ${i.by}'s ${noun}`)}">${cover(i, "sg-big")}<span class="sg-tri" aria-hidden="true"></span></button>
      <div class="sg-pt"><b>${esc(i.by)}</b>${badge(i)}<em class="${(i.result.score ?? 0) >= (g.kind === "ads" ? 0.65 : 1.5) ? "sg-ok" : ""}">${esc(i.result.label)}</em>${i.metrics.views ? `<i>${fmt(i.metrics.views)} views</i>` : ""}
        ${i.read?.hook ? `<q>${esc(i.read.hook)}</q>` : ""}<p>${esc(i.read?.summary ?? i.caption.slice(0, 160))}</p>
        <a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">Open on ${esc(PLATFORM[i.platform] ?? "its site")}</a>${i.added && o.remove ? ` <button type="button" class="sg-x2" data-remove="${esc(i.id)}">Take out</button>` : ""}</div></article>`

  const side = () => {
    if (!open) return ""
    const x = !open.item && groupOf(open.row, open.col)
    const items = open.item ? [item.get(open.item)].filter(Boolean) : (x?.items ?? []).map((id) => item.get(id))
    const p = x && m.picks.find((q) => (q.row ?? "") === open.row && (q.col ?? "") === open.col)
    const title = x ? titleOf(open.row, open.col) : items[0] ? `${name(F, items[0].read?.labels.format)} · ${name(S, items[0].read?.labels.style)}` : ""
    const tone = x && (x.state === "working" ? "sg-ok" : x.state === "weak" ? "sg-bad" : "")
    return `<section class="sg-side" aria-label="${esc(title)}"><header><div><h2>${esc(title)}</h2>${x ? `<p><b class="${tone}">${STATE[x.state]}</b>${x.n ? ` · ${plural(x.n, noun)} from ${plural(x.accounts, "account")}${x.state !== "thin" ? ` · ${esc(upOf(x))}` : ""}` : ""}</p>${p && p.kind === "open" ? `<p class="sg-why">${esc(p.why)}</p>` : x.state === "thin" ? `<p class="sg-why">Under 3 ${noun}s, or all from one account: examples, not evidence.</p>` : x.state === "steady" || x.state === "crowded" ? `<p class="sg-why">No evidence either way: about as many beat their account's middle ${noun} as missed it.</p>` : ""}` : ""}</div>
        <button type="button" class="sg-x" data-close aria-label="Close">×</button></header>
      ${x && x.n && open.row && open.col && o.fingerprint ? `<button type="button" class="sg-fp" data-fp>Save as fingerprint</button>` : ""}
      <div class="sg-posts">${items.length ? items.map(card).join("") : p ? p.see.map((id) => item.get(id)).filter(Boolean).map(card).join("") : `<p class="sg-none">No ${noun}s here.</p>`}</div></section>`
  }

  const draw = () => {
    host.innerHTML = `<div class="sg${open ? " sg-has-side" : ""}${o.embedded ? " sg-in" : ""}"><div class="sg-main">${head()}${healthHtml()}${view === "map" ? picks() + grid() : view === "brands" ? brandsView() : meaning()}</div>${side()}</div>`
  }
  // the upkeep's controls: set, changed and run here, the page redrawn with what the API says
  const upkeep = async (go) => {
    o.needsOpen = !!host.querySelector(".sg-needs[open]")
    o.busy = true
    draw()
    try { o.said = (await go()) ?? "" } catch (err) { o.said = `That didn't work: ${err.message}` }
    o.busy = false
    draw()
  }
  // the graph changed through the API (a post added or taken out, moved): drawn again from what it says
  const again = async (go, said) => {
    try {
      const ng = await go()
      drawSwipe(host, ng ?? g, { ...o, view, note: said, said: "" })
    } catch (err) {
      o.note = `That didn't work: ${err.message}`
      draw()
    }
  }
  host.onsubmit = (e) => {
    if (!e.target.matches?.("[data-addform]") || !o.add) return
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.target))
    const labels = f.format && f.style ? { [F.id]: f.format, [S.id]: f.style } : undefined
    e.target.querySelector("[type=submit]").disabled = true
    again(() => o.add({ url: f.url, source: f.source, maker: f.maker || undefined, hook: f.hook || undefined, note: f.note || undefined, summary: f.note || undefined, labels }), labels ? "Added: it's on the map, marked, and not counted" : "Added: it's read the next time the graph's agent works on it")
  }
  host.onchange = (e) => {
    if (e.target.matches?.("[data-move]") && o.move) return again(() => o.move(e.target.value || null), e.target.value ? "Moved" : "It's on no fingerprint now")
    if (!e.target.matches?.("[data-grow]") || !o.watch) return
    upkeep(async () => { g.watch = await o.watch(g.watch?.every ?? "week", Number(e.target.value)); return "Saved" })
  }
  host.onclick = async (e) => {
    const u = e.target.closest("[data-every],[data-run]")
    if (u && host.contains(u) && !u.disabled) {
      if (u.dataset.every) return upkeep(async () => { g.watch = await o.watch(u.dataset.every, g.watch?.grow ?? 0); return u.dataset.every === "off" ? "" : "Its first run starts in a minute" })
      return upkeep(async () => { const r = await o.run(); g.watch = g.watch ? { ...g.watch, last_at: Date.now(), last_response: r.response, last_bot: r.bot } : g.watch; return `Started: it's in Chat under the agent's work` })
    }
    const a = e.target.closest("[data-adding],[data-remove]")
    if (a && host.contains(a)) {
      if (a.dataset.remove) return again(() => o.remove(a.dataset.remove), "Taken out")
      adding = !adding
      draw()
      if (adding) host.querySelector("[data-addform] [name=url]")?.focus()
      return
    }
    const t = e.target.closest("[data-view],[data-row],[data-item],[data-close],[data-play],[data-fp]")
    if (!t || !host.contains(t)) return
    if (t.dataset.play) {
      const i = item.get(t.dataset.play), p = playerOf(i)
      if (p.frame) t.outerHTML = `<iframe class="sg-frame" src="${esc(p.frame)}" title="${esc(`${i.by}'s ${noun}`)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
      else if (p.video) {
        const v = Object.assign(document.createElement("video"), { className: "sg-frame", src: p.video, controls: true, autoplay: true, playsInline: true, poster: i.cover ?? "" })
        // an ad's own link stops working in days: then it's watched where Meta keeps it
        v.onerror = () => v.replaceWith(Object.assign(document.createElement("a"), { className: "sg-frame sg-gone", href: i.url, target: "_blank", rel: "noopener noreferrer", textContent: "This ad's video link has expired. Watch it in Meta's Ad Library" }))
        t.replaceWith(v)
      } else window.open(i.url, "_blank", "noopener")
      return
    }
    if (t.dataset.fp !== undefined) {
      t.disabled = true
      t.textContent = "Saving…"
      const r = await o.fingerprint(open.row, open.col).catch((err) => ({ error: err.message }))
      t.outerHTML = r?.id ? `<a class="sg-fp sg-fp-done" href="#/fingerprints/${encodeURIComponent(r.id)}">Saved as “${esc(r.name)}”. Open it</a>` : `<p class="sg-none">${esc(r?.error ?? "That didn't save.")}</p>`
      return
    }
    if (t.dataset.view) {
      view = t.dataset.view
      if (view === "brands" && !brandRows && o.brands) o.brands().then((r) => { brandRows = r; if (view === "brands") draw() }, () => { brandRows = []; draw() })
    }
    else if (t.dataset.close !== undefined) open = null
    else if (t.dataset.row !== undefined) open = { row: t.dataset.row, col: t.dataset.col }
    else if (t.dataset.item && !t.closest(".sg-side")) open = { item: t.dataset.item }
    else return
    draw()
    // focus moves into the panel (the button clicked is gone after a redraw), so Escape and Tab carry on from it
    if (open) host.querySelector(".sg-side [data-close]")?.focus({ preventScroll: true })
    if (open) host.querySelector(".sg-side")?.scrollIntoView({ block: "nearest", behavior: "instant" })
  }
  host.onkeydown = (e) => {
    if (e.key === "Escape" && open) { open = null; draw() }
    if (e.key === "Enter" && e.target.matches?.("circle[data-item], rect[data-item]")) { open = { item: e.target.dataset.item }; draw() }
  }
  draw()
  return { open: (row, col) => { open = { row, col }; draw() } }
}

/** the graphs kept, newest first, each under its client */
function drawList(host, graphs, clients) {
  css()
  const who = (id) => (id ? (clients.find((c) => c.id === id)?.name ?? "A client") : "The workspace")
  host.innerHTML = `<div class="sg sg-list"><div class="sg-main"><header class="sg-head"><div class="sg-t"><h1>Swipe graphs</h1><p>What other accounts post, measured against themselves and mapped by format and style. An agent makes one when you ask it to map a client's competitors or a niche; it's kept for that client and used on every project for them.</p></div></header>
    ${graphs.length ? `<div class="sg-rows">${graphs.map((g) => `<a class="sg-row" href="#/swipe/${encodeURIComponent(g.id)}"><b>${esc(g.title)}</b><span>${esc(who(g.client))}</span><span>${plural(g.posts, g.kind === "ads" ? "ad" : "post")} · ${plural(g.accounts, "account")}</span><span>${g.stage ? `<em class="sg-stage sg-st-${esc(g.stage)}">${esc(STAGE[g.stage]?.[0] ?? g.stage)}</em>` : ""}${g.picks ? ` ${g.picks} to try first` : ""}</span><i title="when its accounts were last pulled">${g.watch ? `kept up ${g.watch.every === "day" ? "daily" : "weekly"} · ` : ""}pulled ${esc(ago(g.pulled ?? g.updated))}</i></a>`).join("")}</div>` : `<p class="sg-none">None yet. Ask an agent: “Map what Mewlington's competitors post on TikTok.”</p>`}</div></div>`
}

/** one graph fetched and drawn, with its fingerprint and upkeep wired to the API (Libraries and the Chat page's dock) */
export async function showGraph(host, id, api, extra = {}) {
  const g = await api(`/v1/swipe/${encodeURIComponent(id)}`)
  const at = `/v1/swipe/${encodeURIComponent(g.id)}`
  const fresh = () => api(at)
  // the fingerprints it can sit on (docs/fingerprints.md): a client's graph on that client's or a concept, never another client's
  const fps = extra.fingerprints ?? (await api("/v1/references/boards").then((j) => j.data ?? []).catch(() => [])).filter((b) => !b.client || b.client === g.client).map((b) => ({ id: b.id, name: b.name }))
  const view = drawSwipe(host, g, {
    fingerprint: (format, style) => api(`${at}/fingerprint`, { method: "POST", body: JSON.stringify({ format, style }) }),
    watch: async (every, grow) => (await api(`${at}/watch`, { method: "PUT", body: JSON.stringify({ every, grow }) })).watch,
    run: () => api(`${at}/watch/run`, { method: "POST" }),
    add: async (post) => (await api(`${at}/posts`, { method: "POST", body: JSON.stringify(post) }), fresh()),
    remove: async (item) => (await api(`${at}/posts/${encodeURIComponent(item)}`, { method: "DELETE" }), fresh()),
    move: async (fingerprint) => (await api(at, { method: "PUT", body: JSON.stringify({ fingerprint }) }), extra.moved?.(fingerprint), fresh()),
    brands: async () => (await api(`/v1/swipe/brands${g.client ? `?client=${encodeURIComponent(g.client)}` : ""}`)).data.filter((b) => b.graphs.some((x) => x.id === g.id)),
    fingerprints: fps,
    embedded: !!extra.embedded,
  })
  // a concept cut from a cell opens on that cell (fingerprints.js)
  if (extra.open && g.map) view.open(extra.open.row, extra.open.col)
  return g
}
export { drawList }

const page = {
  title: "Swipe graphs",
  open(arg) { if (this.el) this.mount(this.el, arg) },
  async mount(el, arg) {
    this.el = el
    const { api } = await import("/app.js")
    el.innerHTML = `<div class="sg"><p class="sg-none">Loading…</p></div>`
    css()
    try {
      if (arg) {
        await showGraph(el, arg, api)
      } else {
        const [graphs, clients] = await Promise.all([api("/v1/swipe").then((j) => j.data ?? []), api("/v1/clients").then((j) => j.data ?? []).catch(() => [])])
        drawList(el, graphs, clients)
      }
    } catch (e) {
      el.innerHTML = `<div class="sg"><p class="sg-none">${esc(e.status === 404 ? "There's no swipe graph at this address." : `This didn't load: ${e.message}`)} <a href="#/swipe">All swipe graphs</a></p></div>`
    }
  },
  unmount() { if (this.el) { this.el.onclick = null; this.el.onkeydown = null; this.el = null } },
}
export default page

function css() {
  if (document.getElementById("sg-css")) return
  const s = document.createElement("style")
  s.id = "sg-css"
  s.textContent = `
.sg { display: flex; height: 100%; min-height: 0; color: var(--ink); }
.sg-main { flex: 1; min-width: 0; overflow: auto; padding: 24px 28px 40px; }
.sg-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 0; margin: 0; height: auto; border: 0; background: none; position: static; }
.sg-back { font-size: 12px; color: var(--ink-3); }
.sg-back:hover { color: var(--ink); }
.sg-t h1 { margin: 2px 0 4px; font: 600 22px/1.2 var(--sans); letter-spacing: -.01em; }
.sg-t p { margin: 0; max-width: 72ch; font-size: 13px; color: var(--ink-3); }
.sg-seg { display: inline-flex; padding: 2px; border-radius: 9px; background: var(--col); }
.sg-seg button { height: 28px; padding: 0 12px; border: 0; border-radius: 7px; background: none; font-size: 13px; color: var(--ink-3); }
.sg-seg button[aria-checked="true"], .sg-seg button[aria-selected="true"] { background: var(--card); color: var(--ink); box-shadow: 0 0 0 1px var(--line); }
.sg-accts { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 20px; }
.sg-acct { display: inline-flex; align-items: baseline; gap: 5px; padding: 3px 9px; border-radius: 99px; background: var(--card); box-shadow: 0 0 0 1px var(--line); font-size: 12px; color: var(--ink-2); }
.sg-acct b { font-weight: 600; color: var(--ink); }
.sg-acct i { font-style: normal; color: var(--ink-4); }
.sg-out { background: none; box-shadow: 0 0 0 1px var(--line) inset; }
.sg-out b { color: var(--ink-3); font-weight: 500; text-decoration: line-through; }
.sg-ok { color: var(--ok); }
.sg-picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; margin-bottom: 22px; }
.sg-pick { display: flex; align-items: flex-start; gap: 10px; padding: 12px; border: 0; border-radius: 12px; background: var(--card); box-shadow: 0 0 0 1px var(--line); text-align: left; }
.sg-pick:hover { box-shadow: 0 0 0 1px var(--line-2), var(--shadow); }
.sg-pk-n, .sg-c-pk { flex: none; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 99px; background: var(--ink); color: #fff; font: 600 11px var(--sans); }
.sg-pk-t { flex: 1; min-width: 0; display: grid; gap: 2px; }
.sg-pk-t b { font-weight: 600; }
.sg-pk-t em { font-style: normal; font-size: 12px; color: var(--ink-3); }
.sg-pk-t em.sg-ok { color: var(--ok); }
.sg-pk-t small { font-size: 12px; line-height: 1.4; color: var(--ink-3); }
.sg-pk-cv { flex: none; display: flex; gap: 3px; }
.sg-cv { display: block; width: 27px; height: 48px; border-radius: 4px; object-fit: cover; background: var(--col); }
.sg-scroll { overflow-x: auto; margin: 0 -28px; padding: 0 28px 6px; }
.sg-grid { border-collapse: separate; border-spacing: 4px; }
.sg-grid th { font: 500 12px var(--sans); color: var(--ink-3); white-space: nowrap; }
.sg-grid thead th { padding: 0 2px 4px; text-align: left; }
.sg-grid tbody th { position: sticky; left: -28px; z-index: 1; padding: 0 10px 0 28px; text-align: right; background: var(--page); }
.sg-grid td { padding: 0; }
.sg-c { position: relative; display: grid; grid-template: "n cv" auto "s cv" 1fr / 1fr auto; column-gap: 6px; width: 132px; height: 64px; padding: 7px 8px; border: 0; border-radius: 9px; background: var(--card); box-shadow: 0 0 0 1px var(--line); text-align: left; }
.sg-c:hover { box-shadow: 0 0 0 1px var(--line-2), var(--shadow); }
.sg-c-n { grid-area: n; font: 600 16px/1 var(--sans); }
.sg-c-s { grid-area: s; align-self: end; font-size: 11px; color: var(--ink-3); white-space: nowrap; }
.sg-c-cv { grid-area: cv; display: flex; gap: 2px; align-items: center; }
.sg-c-cv .sg-cv { width: 18px; height: 32px; border-radius: 3px; }
.sg-c-cv .sg-cv:nth-child(n+3) { display: none; }
.sg-c-pk { position: absolute; top: -6px; right: -6px; width: 18px; height: 18px; font-size: 10px; box-shadow: 0 0 0 2px var(--page); }
.sg-working { background: var(--ok-soft); box-shadow: 0 0 0 1px color-mix(in srgb, var(--ok) 35%, transparent); }
.sg-working .sg-c-s, .sg-working .sg-c-n { color: var(--ok); }
.sg-weak { background: var(--bad-soft); box-shadow: 0 0 0 1px color-mix(in srgb, var(--bad) 30%, transparent); }
.sg-weak .sg-c-s, .sg-weak .sg-c-n { color: var(--bad); }
.sg-bad { color: var(--bad); }
.sg-h { position: relative; display: inline-flex; align-items: baseline; gap: 6px; padding: 4px 8px; border: 0; border-radius: 7px; background: none; font: inherit; color: inherit; white-space: nowrap; cursor: pointer; }
.sg-h:hover { background: var(--col); }
.sg-h i { font-style: normal; font-size: 11px; }
.sg-h.sg-working { color: var(--ok); } .sg-h.sg-weak { color: var(--bad); }
.sg-h.sg-working:hover { background: var(--ok-soft); } .sg-h.sg-weak:hover { background: var(--bad-soft); }
.sg-crowded { background: var(--col); }
.sg-thin { background: none; box-shadow: 0 0 0 1px var(--line) inset; }
.sg-thin .sg-c-n, .sg-thin .sg-c-s { color: var(--ink-4); }
.sg-thin .sg-cv { opacity: .55; }
.sg-open { background: none; box-shadow: none; outline: 1px dashed var(--line-2); outline-offset: -1px; }
.sg-open.sg-pick-c { outline-color: var(--ink); }
.sg-key { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: 12px 0 0; font-size: 12px; color: var(--ink-3); }
.sg-k { display: inline-block; width: 12px; height: 12px; margin-left: 10px; border-radius: 3px; }
.sg-k:first-child { margin-left: 0; }
.sg-k.sg-round { border-radius: 99px; }
.sg-none { margin: 18px 0; font-size: 13px; color: var(--ink-3); }
.sg-none a { color: var(--ink); text-decoration: underline; }
.sg-mean svg { display: block; width: min(100%, 720px); aspect-ratio: 1; border-radius: 14px; background: var(--card); box-shadow: 0 0 0 1px var(--line); }
.sg-dot { fill: var(--ink-4); cursor: pointer; }
/* where a post came from (12-04): ours a dark square, found by hand a ring; neither is a result, so neither is green */
.sg-dot-ours { fill: var(--ink); cursor: pointer; }
.sg-dot-found { fill: none; stroke: var(--ink-2); stroke-width: .5; cursor: pointer; }
.sg-k.sg-k-ours { background: var(--ink); border-radius: 2px; }
.sg-k.sg-k-found { background: none; box-shadow: 0 0 0 1.5px var(--ink-2) inset; }
.sg-orig { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 99px; font: 500 11px/18px var(--sans); color: var(--ink-2); box-shadow: 0 0 0 1px var(--line) inset; vertical-align: 1px; }
.sg-o-ours { background: var(--ink); color: var(--card); box-shadow: none; }
.sg-in { height: auto; }
.sg-in .sg-main { overflow: visible; padding: 0; }
.sg-in .sg-t h2 { margin: 0 0 4px; font: 600 17px/1.25 var(--sans); }
.sg-tools { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin: 12px 0 0; font-size: 13px; color: var(--ink-3); }
.sg-move select { margin-left: 6px; height: 28px; border-radius: 7px; }
.sg-addb, .sg-x2 { height: 28px; padding: 0 12px; border: 0; border-radius: 7px; background: var(--card); box-shadow: 0 0 0 1px var(--line); font-size: 13px; color: var(--ink); cursor: pointer; }
.sg-x2 { height: 24px; padding: 0 9px; font-size: 12px; color: var(--ink-3); }
.sg-add { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; max-width: 760px; margin: 12px 0 4px; padding: 14px; border-radius: 12px; background: var(--card); box-shadow: 0 0 0 1px var(--line); }
.sg-add input[name=url], .sg-add .sg-key, .sg-add .sg-add-b, .sg-add > .sg-seg { grid-column: 1 / -1; }
.sg-add input, .sg-add select { height: 32px; padding: 0 10px; border-radius: 8px; border: 0; box-shadow: 0 0 0 1px var(--line) inset; background: var(--bg, var(--card)); font-size: 13px; color: var(--ink); }
.sg-add .sg-seg label { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; font-size: 13px; color: var(--ink-2); }
.sg-add-b { display: flex; gap: 8px; }
.sg-brands { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; margin-top: 16px; }
.sg-brand { padding: 12px 14px; border-radius: 12px; background: var(--card); box-shadow: 0 0 0 1px var(--line); font-size: 13px; color: var(--ink-2); }
.sg-brand header { display: flex; align-items: baseline; gap: 6px; padding: 0; border: 0; background: none; height: auto; }
.sg-brand header b { color: var(--ink); font-weight: 600; }
.sg-brand header i { margin-left: auto; font-style: normal; font-size: 12px; color: var(--ink-4); }
.sg-brand p { margin: 4px 0 0; }
.sg-brand a { color: var(--ink-2); text-decoration: underline; }
.sg-makes { color: var(--ink-3); }
.sg-dot-ok { fill: var(--ok); cursor: pointer; }
.sg-mean circle:hover, .sg-mean circle:focus { stroke: var(--ink); stroke-width: .5; outline: none; }
.sg-side { flex: none; width: 400px; display: flex; flex-direction: column; min-height: 0; background: var(--card); box-shadow: -1px 0 0 var(--line); }
.sg-side > header { display: flex; justify-content: space-between; gap: 10px; padding: 18px 18px 12px; }
.sg-side h2 { margin: 0 0 2px; font: 600 16px/1.25 var(--sans); }
.sg-side header p { margin: 0; font-size: 12px; color: var(--ink-3); }
.sg-side header p b { font-weight: 600; color: var(--ink-2); }
.sg-side header p b.sg-ok { color: var(--ok); }
.sg-side .sg-why { margin-top: 6px; line-height: 1.45; }
.sg-x { flex: none; width: 28px; height: 28px; border: 0; border-radius: 8px; background: none; font-size: 20px; line-height: 1; color: var(--ink-3); }
.sg-x:hover { background: var(--col); color: var(--ink); }
.sg-fp { display: block; margin: 0 18px 12px; height: 34px; padding: 0 14px; border: 0; border-radius: 9px; background: var(--brand-fill, var(--ink)); color: var(--on-brand, #fff); font: 600 13px/34px var(--sans); text-align: center; }
.sg-fp:disabled { opacity: .6; }
.sg-fp-done { background: var(--ok-soft); color: var(--ok); }
.sg-posts { flex: 1; overflow: auto; padding: 0 18px 24px; display: grid; gap: 14px; align-content: start; }
.sg-post { display: grid; grid-template-columns: 132px 1fr; gap: 12px; }
.sg-play { position: relative; padding: 0; border: 0; border-radius: 10px; overflow: hidden; background: var(--col); aspect-ratio: 9 / 16; }
.sg-big { width: 100%; height: 100%; border-radius: 0; }
.sg-tri { position: absolute; left: 50%; top: 50%; width: 34px; height: 34px; margin: -17px; border-radius: 99px; background: rgba(20,20,22,.6); }
.sg-tri::after { content: ""; position: absolute; left: 13px; top: 10px; border: 7px solid transparent; border-left: 11px solid #fff; border-right: 0; }
.sg-frame { display: block; width: 132px; aspect-ratio: 9 / 16; border: 0; border-radius: 10px; background: #000; }
.sg-post:has(.sg-frame) { grid-template-columns: 1fr; }
.sg-post:has(.sg-frame) .sg-frame { width: 100%; max-width: 330px; margin: 0 auto; }
.sg-gone { display: grid; place-items: center; padding: 16px; color: #fff; font-size: 13px; text-align: center; text-decoration: underline; }
.sg-pt { min-width: 0; display: grid; gap: 3px; align-content: start; font-size: 13px; }
.sg-pt b { font-weight: 600; }
.sg-pt em { font-style: normal; font-size: 12px; color: var(--ink-3); }
.sg-pt em.sg-ok { color: var(--ok); }
.sg-pt i { font-style: normal; font-size: 12px; color: var(--ink-4); }
.sg-pt q { margin-top: 4px; font-weight: 500; quotes: "“" "”"; }
.sg-pt p { margin: 0; color: var(--ink-3); line-height: 1.45; }
.sg-pt a { margin-top: 4px; font-size: 12px; color: var(--ink-3); text-decoration: underline; }
.sg-rows { display: grid; margin-top: 18px; border-radius: 12px; background: var(--card); box-shadow: 0 0 0 1px var(--line); }
.sg-row { display: grid; grid-template-columns: minmax(0, 2fr) 1fr 1.2fr 1fr auto; gap: 12px; align-items: baseline; padding: 12px 16px; font-size: 13px; color: var(--ink-3); }
.sg-row + .sg-row { box-shadow: 0 -1px 0 var(--line); }
.sg-row:hover { background: var(--page); }
.sg-row b { font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sg-row i { font-style: normal; color: var(--ink-4); }
.sg-health { margin: -6px 0 22px; padding: 12px 14px; border-radius: 12px; background: var(--card); box-shadow: 0 0 0 1px var(--line); display: grid; gap: 10px; font-size: 13px; }
.sg-hl { display: flex; align-items: baseline; gap: 10px; }
.sg-hl-t { color: var(--ink-2); line-height: 1.45; }
.sg-hl-t i { font-style: normal; color: var(--ink-4); }
.sg-stage { flex: none; display: inline-block; padding: 1px 8px; border-radius: 99px; font: 600 11.5px/18px var(--sans); font-style: normal; background: var(--col); color: var(--ink-2); }
.sg-st-usable { background: color-mix(in srgb, var(--ok) 12%, transparent); color: var(--ok); }
.sg-st-proven { background: var(--ok); color: #fff; }
.sg-needs summary { cursor: pointer; width: max-content; font-size: 12.5px; color: var(--ink-3); }
.sg-needs summary:hover { color: var(--ink); }
.sg-needs ul { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 4px; }
.sg-needs li { display: grid; grid-template-columns: 14px minmax(120px, max-content) minmax(0, 1fr); column-gap: 10px; align-items: baseline; font-size: 12.5px; }
.sg-needs li b { font-weight: 500; }
.sg-needs li span { color: var(--ink-2); }
.sg-needs li i { grid-column: 3; font-style: normal; font-size: 12px; color: var(--ink-4); }
.sg-needs li.ok b, .sg-needs li.ok span { color: var(--ink-3); }
.sg-needs li.ok i { display: none; }
.sg-ck { width: 10px; height: 10px; border-radius: 99px; box-shadow: inset 0 0 0 1.5px var(--ink-4); align-self: center; }
li.ok .sg-ck { background: var(--ok); box-shadow: none; }
.sg-up { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 10px; box-shadow: 0 -1px 0 var(--line); }
.sg-up-l { font-weight: 500; margin-right: 2px; }
.sg-grow { height: 32px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-size: 13px; }
.sg-grow:disabled { color: var(--ink-4); }
.sg-run { height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-size: 13px; }
.sg-run:hover:not(:disabled) { border-color: var(--line-2); }
.sg-up-s { font-size: 12px; color: var(--ink-3); }
.sg-up-s a { color: inherit; text-decoration: underline; }
.sg-row em { margin-right: 4px; }
@media (max-width: 860px) {
  .sg-main { padding: 16px 16px 32px; }
  .sg-scroll { margin: 0 -16px; padding: 0 16px 6px; }
  .sg-grid tbody th { left: -16px; padding-left: 16px; max-width: 92px; white-space: normal; }
  .sg-c { width: 96px; }
  .sg-c-cv .sg-cv:nth-child(n+2) { display: none; }
  .sg-has-side .sg-main { display: none; }
  .sg-side { width: 100%; box-shadow: none; }
  .sg-row { grid-template-columns: 1fr auto; }
  .sg-row span:nth-of-type(n+2) { display: none; }
  .sg-grid tbody .sg-h i { display: none; }
}
@media (prefers-reduced-motion: no-preference) { .sg-c, .sg-pick { transition: box-shadow .15s var(--ease); } }
`
  document.head.append(s)
}
