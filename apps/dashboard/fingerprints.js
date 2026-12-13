// Fingerprints: taste as one thing (docs/fingerprints.md, 12-04): a brand's card and kit, its Good and Bad references,
// its rules and skills, and its swipe graph, drawn inside its page (swipegraph.js). Its model and the count toward
// training it are experimental: shown only while the API says fingerprints' models are on (fingerprint_models). 11-23 (Shane): no sidebar; #/fingerprints is a feed of cards under
// the search at the top, the first card making a new one: a brand, looked up by name or site (context.dev through the API,
// which brings its logo, colours and description, and makes it a client if it isn't one), or a content type. One can sit
// inside another (a brand > a game > a campaign); work held to one is held to everything above it (references.ts
// boardsFor). #/fingerprints/<id> is one: where it sits, the brand it is, a milestone card for how far it is from
// post-training, Good and Bad (a dropped file, a pasted link or Add), what it's made of, and the fingerprints inside it.
import { ask, form, choose, flow, toast, dropdown, contextMenu, icon } from "/ui.js"
import { step, release } from "/sheet.js"
import { api, esc, ago, panel, drawActions } from "/app.js"
import * as B from "/boards.js"
import { details, pill } from "/details.js"
import { empty } from "/empty.js"
import * as Mac from "/macfp.js"
import { thisMachine } from "/base.js"

// the first fine-tune's bar, as the API states it (references.ts training); used until the API reports its own
const NEED = 200, NEED_EACH = 40

let root = null, boards = [], refs = [], rules = [], skills = [], clients = [], agents = [], cur = null, q = "", want = null
let loading = null // mount's load(), which the rail's + waits for
let libItems = [] // the open brand's client's library items, for its kit's files
let models = false // fingerprints' models on (experimental, the boards list's fingerprint_models)
let graphs = [] // the swipe graphs kept (GET /v1/swipe), each on a fingerprint or none
let sgShown = null // the graph drawn in the open fingerprint's page: { id, fp, el }, kept across a redraw
let sgTab = null // which of the open fingerprint's graphs is shown
let dragged = null // the fingerprint being dragged on the cards
// fingerprints are a category of Libraries (11-24): their way back is Libraries (11-26, Shane: the crumbs went to the
// old cards page)
const fpHref = (b) => (b ? `#/fingerprints/${encodeURIComponent(b.id)}` : "#/libraries")
// one of this Mac's own (macfp.js): #/fingerprints/mac~<name>
const macName = (id) => (id && id.startsWith("mac~") ? id.slice(4) : null)
let macCur = null
const byId = (id) => boards.find((b) => b.id === id) ?? null
const kids = (id) => boards.filter((b) => (b.parent ?? null) === id)
/** one level (11-23, Shane: "only limit to one layer of parent/child hierarchy"): one that stands alone holds others,
 *  one holding none goes inside; the API refuses anything deeper (references.ts parentOf) */
const canHold = (b) => !!b && !b.parent
const canMove = (b) => !!b && !kids(b.id).length
/** the top of its line; and everything under one, at any depth (fingerprints nested deeper before 11-23 still show) */
const rootOf = (b) => line(b).at(-1) ?? b
const under = (id) => boards.filter((b) => b.id !== id && rootOf(b).id === id)
/** the fingerprints one can go inside, as choices, leaving out those skip() says */
const pathChoices = (skip = () => false) => boards.filter((b) => canHold(b) && !skip(b)).map((b) => ({ value: b.id, label: b.name })).sort((a, b) => a.label.localeCompare(b.label))
/** its line upward, nearest first */
const line = (b) => { const out = []; for (let at = byId(b?.parent); at && !out.includes(at) && out.length < 8; at = byId(at.parent)) out.push(at); return out }
const isBad = (r) => r.verdict === "bad" || (r.tags ?? []).includes("bad")
const clientName = (id) => clients.find((c) => c.id === id)?.name ?? null
const fpName = (b) => b?.name ?? "Fingerprints"

/** how far a fingerprint is from its first post-training: the API's numbers when it has them, else counted here */
function training(b) {
  // the API's (references.ts training): good and bad there include judged renders (people's labels on its rules and
  // approve/send-back decisions on projects that used it, once a render), which the bar shows as their own part
  const T = b?.training
  if (T) return { examples: T.examples, good: T.from?.references_good ?? T.good, bad: T.from?.references_bad ?? T.bad, verdicts: T.verdicts ?? 0, need: T.need?.examples ?? T.need ?? NEED, ready: T.ready, next: T.next ? T.next[0].toUpperCase() + T.next.slice(1) : "" }
  const good = refs.filter((r) => !isBad(r)).length, bad = refs.filter(isBad).length, verdicts = 0
  const examples = good + bad + verdicts
  const short = [examples < NEED && `${NEED - examples} more examples`, bad < NEED_EACH && `${NEED_EACH - bad} more bad`, good < NEED_EACH && `${NEED_EACH - good} more good`].filter(Boolean)
  return { examples, good, bad, verdicts, need: NEED, ready: !short.length, next: short.length ? `${short[0][0].toUpperCase()}${short[0].slice(1)}${short[1] ? `, ${short[1]}` : ""}` : "Ready to train" }
}

async function load() {
  const get = (p) => api(p).then((j) => j.data ?? j).catch(() => [])
  const bl = await api("/v1/references/boards").catch(() => ({ data: [] }))
  boards = bl.data ?? []
  models = !!bl.fingerprint_models
  Mac.allow(models)
  ;[skills, clients, graphs] = await Promise.all([get("/v1/skills"), get("/v1/clients"), get("/v1/swipe")])
  agents = (await B.load()).agents
  // an old link (an agent's chip set this before 11-23) still opens its fingerprint
  const ws = localStorage.getItem("board-ws") || "", old = localStorage.getItem(`fp-on:${ws}`)
  if (old && !want) { want = old; localStorage.removeItem(`fp-on:${ws}`) }
  await go(want)
  // the fingerprints this Mac learned, under the cards (raea.app only: macfp.js; experimental, with models on)
  if (models) Mac.load(() => !cur && render())
}
/** show one fingerprint (by id), or the cards (null) */
async function go(id) {
  want = id
  macCur = macName(id)
  if (macCur) {
    cur = null
    await Mac.show(macCur)
    drawActions()
    return render()
  }
  cur = id ? byId(id) : null
  if (id && !cur && boards.length) toast("That fingerprint isn't here any more")
  drawActions()
  await loadOne()
}
async function loadOne() {
  if (root) root.scrollTop = 0
  if (cur) [refs, rules, libItems] = await Promise.all([api(`/v1/references?board=${cur.id}`).then((j) => j.data).catch(() => []), api(`/v1/rules?on=${cur.id}`).then((j) => j.data).catch(() => []), cur.kind === "brand" && cur.client ? api(`/v1/library?client=${encodeURIComponent(cur.client)}`).then((j) => j.data).catch(() => []) : []])
  else (refs = []), (rules = []), (libItems = [])
  render()
}

/* ---------- drawing ---------- */

const thumb = (r) => r.thumb || (r.type === "image" ? r.src : null)
const tile = (r) => `<button class="fp-ref" data-ref="${r.id}" title="${esc(r.note || r.name)}">
  ${thumb(r) ? `<img src="${esc(thumb(r))}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'fp-ph',textContent:'${esc(r.type ?? "link")}'}))">` : `<span class="fp-ph">${icon(r.type === "video" ? "play" : r.type === "image" ? "image" : r.kind === "upload" ? "file" : "link", 18)}</span>`}
  <span class="fp-rn">${esc(r.name)}</span></button>`

function column(verdict) {
  const mine = refs.filter((r) => (verdict === "bad" ? isBad(r) : !isBad(r))).filter((r) => !q || `${r.name} ${r.note}`.toLowerCase().includes(q))
  const say = verdict === "bad" ? ["Bad", "What to avoid: off-brand, weak hooks, the look it should never have"] : ["Good", "What it should feel like: the work you'd hold everything to"]
  return `<section class="fp-col" data-col="${verdict}">
    <header><span class="fp-dot ${verdict}"></span><b>${say[0]}</b><small>${mine.length}</small><span class="grow"></span><button class="fp-add" data-add="${verdict}">${icon("plus", 14)}Add</button></header>
    <div class="fp-grid">${mine.map(tile).join("") || `<div class="fp-empty">${q ? `<p>No matches</p>` : empty({ art: "drop", size: "small", line: verdict === "bad" ? "Drop what it should never look like, or paste a link" : "Drop work you'd hold everything to, or paste a link" })}</div>`}</div>
  </section>`
}

function milestone(b) {
  // experimental (docs/fingerprints.md): nothing counts toward a model unless the API says models are on
  if (!models) return ""
  const t = training(b)
  const pct = Math.min(100, Math.round((t.examples / t.need) * 100))
  const who = clientName(b.client) ?? b.name
  return `<div class="fp-mile${t.ready ? " ready" : ""}">
    <div class="fp-mh"><span class="fp-mi">${icon(t.ready ? "sparkles" : "gauge", 18)}</span><div><b>${t.ready ? `${esc(who)}'s model is ready to train` : `${t.examples} of ${t.need} examples to train ${esc(who)}'s model`}</b><span>${esc(t.next)}${t.verdicts ? ` · ${t.verdicts} verdicts on renders count too` : " · approvals and edits on renders count too"}</span></div><b class="fp-pct">${pct}%</b></div>
    <div class="fp-bar" role="progressbar" aria-valuenow="${t.examples}" aria-valuemax="${t.need}"><i class="g" style="width:${Math.min(100, (t.good / t.need) * 100)}%"></i><i class="b" style="width:${Math.min(100 - Math.min(100, (t.good / t.need) * 100), (t.bad / t.need) * 100)}%"></i><i class="v" style="width:${Math.max(0, Math.min(100, (t.verdicts / t.need) * 100))}%"></i></div>
    <div class="fp-legend"><span><i class="g"></i>${t.good} good</span><span><i class="b"></i>${t.bad} bad</span><span><i class="v"></i>${t.verdicts} verdicts</span><span class="grow"></span><span>When it's full, raea post-trains an embedding model on this taste, and every render is checked against it.</span></div>
  </div>`
}

function madeOf(b) {
  const sk = (b.skills ?? []).map((id) => skills.find((s) => s.id === id)?.name ?? id)
  const using = agents.filter((a) => (a.fingerprints ?? []).includes(b.id))
  return `<div class="fp-made">
    <button class="fp-part" data-part="skills">${icon("sparkles", 15)}<b>Skills</b><span>${sk.length ? esc(sk.join(", ")) : "Any project's"}</span></button>
    <button class="fp-part" data-part="agents">${icon("bot", 15)}<b>Agents</b><span class="fp-heads">${using.length ? using.map((a) => B.headIcon(a.look, 14)).join("") + `<em>${using.length === 1 ? esc(using[0].name) : `${using.length} agents`}</em>` : "None assigned"}</span></button>
  </div>`
}

const swatches = (cs) => (cs?.length ? `<span class="fp-sw">${cs.slice(0, 5).map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</span>` : "")
const mark = (b, size = 15) => (b.brand?.icon || b.brand?.logo ? `<img class="fp-mark" src="${esc(b.brand.icon || b.brand.logo)}" alt="" style="width:${size}px;height:${size}px">` : icon(b.kind === "brand" ? "briefcase" : "sparkles", size))
/** what a card says under its name: whose, or what kind, and where it sits */
function subOf(b, grouped = false) {
  const parent = grouped ? null : byId(b.parent)
  const what = b.kind === "brand" ? (clientName(b.client) && clientName(b.client) !== b.name ? clientName(b.client) : b.brand?.domain ?? "Brand") : "Content type"
  return parent ? `${what} · inside ${parent.name}` : what
}

/** one card in the feed: its Good work as a picture (else the brand's logo), its name, whose, how far it is */
function card(b, grouped = false) {
  const T = models ? b.training : null, n = T?.examples ?? b.references ?? 0, need = T?.need?.examples ?? T?.need ?? NEED
  const gs = graphsOf(b)
  const logo = b.brand?.logo || b.brand?.icon
  const art = b.covers?.length
    ? `<span class="fp-art n${Math.min(4, b.covers.length)}">${b.covers.slice(0, 4).map((u) => `<img src="${esc(u)}" alt="" loading="lazy">`).join("")}</span>`
    : logo
      ? `<span class="fp-art brand"><img class="fp-logo" src="${esc(logo)}" alt="" loading="lazy">${swatches(b.brand.colors)}</span>`
      : `<span class="fp-art none">${icon(b.kind === "brand" ? "briefcase" : "sparkles", 22)}</span>`
  const ch = kids(b.id).length
  return `<a class="fp-card" href="${fpHref(b)}" data-node="${b.id}" draggable="true">${art}<span class="fp-cbody">
    <span class="fp-ct">${mark(b)}<b>${esc(b.name)}</b></span>
    <span class="fp-cs">${esc(subOf(b, grouped))}${b.agents?.length ? ` · ${b.agents.length} agent${b.agents.length === 1 ? "" : "s"}` : ""}</span>
    ${models ? `<span class="fp-cb"><i style="width:${Math.min(100, (n / need) * 100)}%"></i></span>` : ""}
    <span class="fp-cs">${models ? (T?.ready ? "Ready to train" : `${n} of ${need} examples`) : `${b.references ?? 0} reference${b.references === 1 ? "" : "s"}${gs.length ? ` · ${gs.length === 1 ? `swipe graph, ${gs[0].stage ?? "seeding"}` : `${gs.length} swipe graphs`}` : ""}`}${ch ? ` · ${ch} inside` : ""}</span>
  </span></a>`
}

/** one that holds others, as an outline round them (11-23, Shane: "if a fingerprint is in another, have the parent be an
 *  outline around them"): its name and look along the top, opening it; what's inside as cards within */
function group(b, inside) {
  const T = training(b)
  const gs = graphsOf(b)
  const said = models ? (T.ready ? "Ready to train" : `${T.examples} of ${T.need}`) : `${b.references ?? 0} references${gs.length ? ` · ${gs.length} swipe graph${gs.length === 1 ? "" : "s"}` : ""}`
  return `<section class="fp-group" data-node="${b.id}" data-hold="${b.id}">
    <a class="fp-gh" href="${fpHref(b)}" data-node="${b.id}">${mark(b, 18)}<b>${esc(b.name)}</b><span class="fp-cs">${esc(subOf(b))} · ${under(b.id).length} inside · ${said}</span><span class="grow"></span>${swatches(b.brand?.kit?.colors?.map(hexOf).filter(Boolean).length ? b.brand.kit.colors.map(hexOf) : b.brand?.colors)}</a>
    <div class="fp-gcards">${inside.map((x) => card(x, true)).join("")}</div>
  </section>`
}

/** the feed: a card that makes one, then every fingerprint, newest first, those inside another within its outline,
 *  narrowed by the search at the top. Cards drag: onto one standing alone (or into an outline) to go inside it, onto
 *  the strip at the top to stand alone again */
function overview() {
  const hit = (b) => !q || `${b.name} ${clientName(b.client) ?? ""} ${b.brand?.domain ?? ""} ${b.kind === "concept" ? "content type" : "brand"}`.toLowerCase().includes(q)
  const newest = (a, b) => b.created_at - a.created_at
  const top = boards.filter((b) => !byId(b.parent)).filter((b) => hit(b) || under(b.id).some(hit)).sort(newest)
  const make = `<button class="fp-card fp-make" data-new><span class="fp-art none"><i class="nc-plus">${icon("plus", 18)}</i></span><span class="fp-cbody"><span class="fp-ct"><b>New fingerprint</b></span><span class="fp-cs">A brand, looked up by name, or a content type</span></span></button>`
  const out = `<div class="fp-out" data-out>${icon("arrow", 14)}<span>Drop here to stand alone</span></div>`
  const items = top.map((b) => (under(b.id).length ? group(b, (hit(b) ? under(b.id) : under(b.id).filter(hit)).sort(newest)) : card(b))).join("")
  return `${out}<div class="fp-feed">${q ? "" : make}${items}</div>${q && !top.length ? `<p class="fp-none">No fingerprint matches “${esc(q)}”.</p>` : ""}${q ? "" : Mac.macSection()}`
}

/** a card dropped: inside the one it landed on (or the outline it's in), or out to stand alone; one level only */
async function nest(b, into) {
  const was = b.parent ?? null, to = into?.id ?? null
  if (to === was || to === b.id) return
  if (into && !canHold(into)) return toast(`${into.name} is inside ${byId(into.parent)?.name}: fingerprints go one level deep`)
  if (into && !canMove(b)) return toast(`${b.name} has fingerprints inside it, so it can't go inside another`)
  b.parent = to
  render()
  try {
    Object.assign(b, await api(`/v1/references/boards/${b.id}`, { method: "PATCH", body: JSON.stringify({ parent: to }) }))
    toast(into ? `${b.name} is inside ${into.name}` : `${b.name} stands alone`)
  } catch (e) {
    b.parent = was
    render()
    toast(`Couldn't: ${e.message}`)
  }
}
/** drag and drop on the cards: a card is picked up; what's under it lights when it can take it */
function wireDrag(el) {
  // on the page's element, once: the cards are drawn (and redrawn) after this, so what's under the pointer is looked up
  const out = () => el.querySelector("[data-out]")
  const targetOf = (t) => {
    if (t.closest("[data-out]")) return { out: true }
    const g = t.closest(".fp-group"), c = t.closest(".fp-card[data-node]")
    const into = byId(g?.dataset.hold ?? c?.dataset.node)
    return into && dragged && into.id !== dragged.id && into.id !== dragged.parent && canHold(into) && canMove(dragged) ? { into, el: g ?? c } : null
  }
  let lit = null
  const light = (x) => { if (lit !== x) { lit?.classList.remove("fp-drop"); lit = x; lit?.classList.add("fp-drop") } }
  el.addEventListener("dragstart", (e) => {
    const n = e.target.closest?.("[data-node]")
    dragged = byId(n?.dataset.node)
    if (!dragged) return
    e.dataTransfer.effectAllowed = "move"
    e.dataTransfer.setData("text/x-fingerprint", dragged.id)
    // standing alone is only an offer for one that's inside another
    requestAnimationFrame(() => { el.classList.add("fp-dragging"); if (dragged?.parent) out()?.classList.add("on") })
  })
  el.addEventListener("dragover", (e) => {
    if (!dragged) return
    const t = targetOf(e.target)
    if (t?.out && dragged.parent) { e.preventDefault(); light(out()) } else if (t?.into) { e.preventDefault(); light(t.el) } else light(null)
  })
  el.addEventListener("drop", (e) => {
    if (!dragged) return
    e.preventDefault()
    const t = targetOf(e.target), b = dragged
    light(null)
    if (t?.out) nest(b, null)
    else if (t?.into) nest(b, t.into)
  })
  el.addEventListener("dragend", () => { dragged = null; light(null); el.classList.remove("fp-dragging"); out()?.classList.remove("on") })
}

const hexOf = (c) => (String(c).match(/#(?:[0-9a-f]{3}|[0-9a-f]{6})\b/i) ?? [""])[0]
const kitOf = (b) => b?.brand?.kit ?? null
const kitEmpty = (k) => !k || (!k.colors.length && !k.fonts.length && !k.voice && !k.files.length)
/** a brand's kit (11-23): the colours, type, voice and files its agents are given, with its parent's beside it. Rules
 *  aren't in it (Shane, 11-23: "i dont want rules to be in the brand kit"): they're their own list under Good and Bad */
const nameOfColour = (c) => String(c).replace(/#(?:[0-9a-f]{3}|[0-9a-f]{6})\b/i, "").replace(/\s+/g, " ").trim()
let fontsLoaded = new Set()
/** a kit's font files, loaded so its type is shown in itself */
function loadKitFonts(files) {
  for (const i of files) {
    if (!/\.(ttf|otf|woff2?)$/i.test(i.name) || !i.src || fontsLoaded.has(i.id)) continue
    fontsLoaded.add(i.id)
    const fam = `kit-${i.id}`
    new FontFace(fam, `url(${i.src})`).load().then((f) => { document.fonts.add(f); root?.querySelectorAll(`[data-font="${i.id}"]`).forEach((e) => (e.style.fontFamily = `"${fam}", var(--sans)`)) }).catch(() => {})
  }
}
function kitSec(b) {
  if (b.kind !== "brand") return ""
  const k = kitOf(b), up = byId(b.parent)
  const also = !kitEmpty(kitOf(up)) ? `<p class="fp-inh">${icon("arrow", 13)} Work for ${esc(b.name)} also gets <a href="${fpHref(up)}">${esc(up.name)}</a>'s kit.</p>` : ""
  if (kitEmpty(k)) return `<section class="fp-kit none"><span class="fp-mi">${icon("palette", 17)}</span><div><b>Kit</b><span>The colours, type, voice and files agents use for ${esc(b.name)}.</span></div><button class="fp-add" data-kit>${icon("plus", 14)}Add a kit</button></section>${also}`
  const files = k.files.map((id) => libItems.find((i) => i.id === id)).filter(Boolean)
  const font = files.find((i) => /\.(ttf|otf|woff2?)$/i.test(i.name))
  loadKitFonts(files)
  const fam = font && fontsLoaded.has(font.id) && [...document.fonts].some((f) => f.family === `kit-${font.id}` && f.status === "loaded") ? `font-family:"kit-${font.id}", var(--sans)` : ""
  const colours = k.colors.length ? `<div class="fp-kpal">${k.colors.map((c) => `<div class="fp-ktile"><i style="background:${esc(hexOf(c) || "#ddd")}"></i><b>${esc(nameOfColour(c) || hexOf(c))}</b><code>${esc(hexOf(c))}</code></div>`).join("")}</div>` : ""
  const type = k.fonts.length ? `<div class="fp-ktype">${k.fonts.map((f, n) => `<div class="fp-kspec"><span class="fp-kaa"${n === 0 && font ? ` data-font="${font.id}" style="${fam}"` : ""}>Aa</span><div><b${n === 0 && font ? ` data-font="${font.id}" style="${fam}"` : ""}>${esc(f)}</b><small>${n === 0 ? "Headlines" : "Also"}</small></div></div>`).join("")}</div>` : ""
  const block = (label, body) => (body ? `<div class="fp-kb"><h4>${label}</h4>${body}</div>` : "")
  return `<section class="fp-kit"><header><span class="fp-mi">${icon("palette", 17)}</span><b>Kit</b><small>Given to every project held to ${esc(b.name)}</small><span class="grow"></span><button class="fp-add" data-kit>${icon("edit", 14)}Edit</button></header>
    ${block("Colours", colours)}
    <div class="fp-krow">${block("Type", type)}${block("Voice", k.voice ? `<p class="fp-kvoice">${esc(k.voice)}</p>` : "")}</div>
    ${block("Files", files.length ? `<div class="fp-kfiles">${files.map((i) => `<a class="fp-kfile" href="${esc(i.src ?? "#")}" target="_blank" rel="noopener">${icon("file", 13)}${esc(i.name)}</a>`).join("")}</div>` : "")}
  </section>${also}`
}

/* its rules, a list under Good and Bad (11-23, Shane: "rules are below the good bad in a list we can click into to see
   more"): each opens its own panel with everything known about it */
const LEVEL = { error: ["Must", "bad"], warn: ["Should", "wait"], note: ["Note", ""] }
const SOURCE = { review: "From a review note", person: "Added by a person", agent: "Learned by an agent", references: "Read from its references" }
function rulesSec(b) {
  const rows = rules.map((r) => {
    const [lv] = LEVEL[r.level] ?? [""]
    const cal = r.calibration?.status === "calibrated" ? "Calibrated" : r.calibration?.n ? `${r.calibration.n} judged` : ""
    return `<button type="button" class="fp-rule" data-rule="${r.id}">${rules.some((x) => LEVEL[x.level]) ? `<span class="fp-rl ${r.level ?? ""}">${esc(lv)}</span>` : ""}<span class="fp-rt">${esc(r.text)}</span><small>${esc([cal, SOURCE[r.source]?.split(" ").slice(-1)[0] === "note" ? "Review" : ""].filter(Boolean).join(" · "))}</small>${icon("arrow", 13)}</button>`
  }).join("")
  return `<section class="fp-sec fp-rules-sec"><h3>Rules <small>${rules.length || ""}</small><span class="grow"></span><button class="fp-add" data-rule-add>${icon("plus", 14)}Add</button></h3>
    ${rules.length ? `<div class="fp-rlist">${rows}</div>` : `<p class="fp-none">No rules yet. A rule is one thing its work always or never does: “Logo in the last 2 seconds”. Agents are held to it and judged against it.</p>`}</section>`
}
function showRule(id) {
  const r = rules.find((x) => x.id === id)
  if (!r) return
  const [lv, tone] = LEVEL[r.level] ?? ["", ""]
  const c = r.calibration
  const d = details({
    kind: `Rule · ${cur.name}`, icon: icon("check", 20), name: "",
    status: `${lv ? pill(lv, tone) : ""}<span>${esc(SOURCE[r.source] ?? "")}${r.by ? ` · ${esc(r.by)}` : ""}</span>`,
    top: `<p class="fp-rfull">${esc(r.text)}</p>`,
    facts: [
      ["How strict", `<div class="seg">${Object.entries(LEVEL).map(([k, [w]]) => `<button data-level="${k}" aria-pressed="${r.level === k}">${w}</button>`).join("")}</div>`],
      ["Added", esc(new Date(r.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }))],
      r.project ? ["From", `<a class="linkish" href="#/projects/${esc(r.project)}">The project it came from</a>`] : null,
      ["Checked", c?.n ? `${c.n} render${c.n === 1 ? "" : "s"} judged against it${c.status === "calibrated" ? `, calibrated${c.auc != null ? ` (AUC ${c.auc.toFixed(2)})` : ""}` : ", not calibrated yet"}` : "Not judged yet: its first projects will be"],
      r.label_words?.length ? ["Reviewers' words", esc(r.label_words.join(", "))] : null,
    ],
    foot: { danger: { label: "Delete", attr: "data-rdel" }, buttons: [{ label: "Edit words", icon: "edit", attr: "data-redit", primary: true }] },
  })
  panel.show({ id: `rule:${r.id}`, key: `${r.text}${r.level}`, ...d, wire: (el) => {
    el.querySelectorAll("[data-level]").forEach((b) => (b.onclick = () => patchRule(r, { level: b.dataset.level })))
    el.querySelector("[data-redit]").onclick = async () => { const t = await ask({ title: "The rule", input: "text", value: r.text, ok: "Save" }); if (t && t !== r.text) patchRule(r, { text: t }) }
    el.querySelector("[data-rdel]").onclick = async () => {
      if (!(await ask({ title: "Delete this rule?", body: r.text, ok: "Delete", danger: true }))) return
      await api(`/v1/rules/${r.id}`, { method: "DELETE" }).catch((e) => toast(e.message))
      rules = rules.filter((x) => x.id !== r.id); panel.close?.(); render()
    }
  } })
}
async function patchRule(r, body) {
  try { Object.assign(r, await api(`/v1/rules/${r.id}`, { method: "PATCH", body: JSON.stringify(body) })); render(); showRule(r.id) } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function addRule() {
  const t = await ask({ title: `A rule for ${cur.name}`, input: "line", placeholder: "Logo in the last 2 seconds", ok: "Add" })
  if (!t) return
  try { const r = await api("/v1/rules", { method: "POST", body: JSON.stringify({ on: cur.id, text: t }) }); rules.unshift(r); render(); showRule(r.id) } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function editKit() {
  const b = cur, k = kitOf(b) ?? { colors: [], fonts: [], voice: "", files: [] }
  const usable = libItems.filter((i) => /\.(ttf|otf|woff2?|png|jpe?g|svg|webp|gif|mp4|mov|wav|mp3)$/i.test(i.name ?? "")).slice(0, 60)
  const v = await form({
    title: `${b.name}'s kit`, kicker: "Kit", ok: "Save kit",
    body: "Agents get it with every project held to this fingerprint.",
    fields: [
      { key: "colors", label: "Colours", type: "text", required: false, value: k.colors.join("\n"), placeholder: "Buttons gold #f5b729\nDanger red #c8231b", hint: "One a line: what it's for and its hex" },
      { key: "fonts", label: "Type", type: "text", required: false, value: k.fonts.join("\n"), placeholder: "Lilita One\nInter", hint: "One typeface a line, the headline face first" },
      { key: "voice", label: "Voice", type: "text", required: false, value: k.voice, placeholder: "How it talks: loud, short, numbers over words" },
      usable.length ? { key: "files", label: "Files", type: "multi", value: k.files.filter((id) => usable.some((i) => i.id === id)), options: usable.map((i) => ({ value: i.id, label: i.name, icon: icon("file") })) } : null,
    ],
    submit: async (x) => {
      const kit = { colors: String(x.colors ?? "").split("\n").map((s) => s.trim()).filter(Boolean), fonts: String(x.fonts ?? "").split("\n").map((s) => s.trim()).filter(Boolean), voice: x.voice ?? "", ...(usable.length ? { files: x.files ?? [] } : {}) }
      return api(`/v1/references/boards/${b.id}`, { method: "PATCH", body: JSON.stringify({ kit }) })
    },
  })
  if (!v) return
  Object.assign(b, v)
  render()
  toast("Kit saved")
}

/** one fingerprint: where it sits, then its milestone, Good and Bad, what it's made of and what's inside it */
function one(b) {
  const up = line(b).reverse()
  const ch = kids(b.id)
  const crumbs = `<div class="fp-crumbs"><a href="#/libraries">Libraries</a>${up.map((a) => `<span>›</span><a href="${fpHref(a)}">${esc(a.name)}</a>`).join("")}<span>›</span><b>${esc(b.name)}</b><span class="grow"></span><button class="fp-more" id="fp-more" aria-label="More">${icon("more", 16)}</button></div>`
  const inherits = up.length ? `<p class="fp-inh">${icon("arrow", 13)} Work held to ${esc(b.name)} is held to ${up.map((a) => `<a href="${fpHref(a)}">${esc(a.name)}</a>`).reverse().join(", ")} too.</p>` : ""
  const inside = !canHold(b) ? "" : `<section class="fp-sec"><h3>Inside ${esc(b.name)}</h3><div class="fp-cards">${ch.map(card).join("")}<button class="fp-card ghost" data-inside="${b.id}">${icon("plus", 15)}<b>New inside</b><span class="fp-cs">Builds on ${esc(b.name)}: a campaign, a game, a format</span></button></div></section>`
  const brand = b.brand ? `<div class="fp-brand">${b.brand.icon || b.brand.logo ? `<img src="${esc(b.brand.icon || b.brand.logo)}" alt="">` : ""}<div><a href="https://${esc(b.brand.domain)}" target="_blank" rel="noopener">${esc(b.brand.domain)}</a>${b.brand.industry ? ` · ${esc(b.brand.industry)}` : ""}<p>${esc(b.brand.slogan || b.brand.description.slice(0, 240))}</p></div>${swatches(b.brand.colors)}</div>` : ""
  return `${crumbs}${inherits}${brand}${kitSec(b)}${swipeSec(b)}${milestone(b)}<div class="fp-cols">${column("good")}${column("bad")}</div>${rulesSec(b)}${madeOf(b)}${inside}`
}

/* ---------- its swipe graph (12-04, docs/fingerprints.md): a component of the fingerprint, drawn in its page ---------- */

/** the graphs a fingerprint holds; then those a concept of it was cut from (a cell saved as it) */
const graphsOf = (b) => graphs.filter((g) => g.fingerprint === b.id)
const cutFrom = (b) => graphs.filter((g) => g.fingerprint !== b.id && (g.slices ?? []).some((x) => x.id === b.id))
/** the graph shown: the one picked, else its first, else the one it was cut from */
const shownGraph = (b) => graphsOf(b).find((g) => g.id === sgTab) ?? graphsOf(b)[0] ?? cutFrom(b)[0] ?? null
function swipeSec(b) {
  const mine = graphsOf(b), cut = cutFrom(b)
  // graphs on no fingerprint that could be put here: the same client's, or the workspace's own
  const loose = graphs.filter((g) => (!g.fingerprint || !byId(g.fingerprint)) && (!g.client || !b.client || g.client === b.client))
  const ask = b.kind === "brand" ? `Ask an agent to “map what ${b.name}'s competitors post on TikTok”: the graph is made here, and every project held to ${b.name} gets what it finds.` : `Save a cell of a brand's swipe graph as this, or ask an agent to map the accounts that make it.`
  if (!mine.length && !cut.length)
    return `<section class="fp-sec fp-swipe"><h3>Swipe graph</h3><p class="fp-sg-none">${esc(ask)}</p>${loose.length ? `<div class="fp-made">${loose.map((g) => `<button class="fp-part" data-sg-here="${esc(g.id)}">${icon("layers", 15)}<b>${esc(g.title)}</b><span>Put it on ${esc(b.name)}</span></button>`).join("")}</div>` : ""}</section>`
  const tabs = mine.length > 1 ? `<div class="sg-seg fp-sg-tabs" role="tablist">${mine.map((g) => `<button type="button" role="tab" data-sg-tab="${esc(g.id)}" aria-selected="${g.id === shownGraph(b)?.id}">${esc(g.title)}</button>`).join("")}</div>` : ""
  const cutSaid = cut.length ? `<p class="fp-inh">${icon("arrow", 13)} Cut from ${cut.map((g) => `<a href="#/swipe/${encodeURIComponent(g.id)}">${esc(g.title)}</a>`).join(", ")}: a refresh there brings its new strongest posts here.</p>` : ""
  return `<section class="fp-sec fp-swipe"><h3>Swipe graph</h3>${tabs}${mine.length ? "" : cutSaid}<div class="fp-sg" id="fp-sg"></div></section>`
}
/** the shown graph drawn into its section, fetched once a visit (kept across a redraw of the page) */
async function mountSwipe() {
  const host = root?.querySelector("#fp-sg")
  const g = cur && shownGraph(cur)
  if (!host || !g) return
  if (sgShown?.id === g.id && sgShown.fp === cur.id) return host.replaceWith(sgShown.el)
  sgShown = { id: g.id, fp: cur.id, el: host }
  const { showGraph } = await import("/swipegraph.js")
  const slice = !graphsOf(cur).length ? (g.slices ?? []).find((x) => x.id === cur.id) : null
  try {
    const fingerprints = boards.filter((b) => !b.client || !g.client || b.client === g.client).map((b) => ({ id: b.id, name: b.name }))
    await showGraph(host, g.id, api, { embedded: true, fingerprints, open: slice ? { row: slice.format, col: slice.style } : null, moved: async () => { graphs = await api("/v1/swipe").then((j) => j.data ?? []).catch(() => graphs); sgShown = null; render() } })
  } catch (e) {
    host.innerHTML = `<p class="fp-sg-none">${esc(`This swipe graph didn't load: ${e.message}`)}</p>`
  }
}
function wireSwipe() {
  root.querySelectorAll("[data-sg-tab]").forEach((t) => (t.onclick = () => { sgTab = t.dataset.sgTab; sgShown = null; render() }))
  root.querySelectorAll("[data-sg-here]").forEach((t) => (t.onclick = async () => {
    t.disabled = true
    try {
      await api(`/v1/swipe/${encodeURIComponent(t.dataset.sgHere)}`, { method: "PUT", body: JSON.stringify({ fingerprint: cur.id }) })
      graphs = await api("/v1/swipe").then((j) => j.data ?? []).catch(() => graphs)
      toast(`It's on ${cur.name} now`)
      render()
    } catch (e) { t.disabled = false; toast(e.message) }
  }))
  mountSwipe()
}

function render() {
  if (!root) return
  document.getElementById("title").textContent = cur ? cur.name : macCur ?? "Fingerprints"
  if (macCur) {
    root.innerHTML = `<div class="page fp"><div class="fp-crumbs"><a href="#/libraries">Libraries</a><span>›</span><b>${esc(macCur)}</b><span class="mfp-where">On ${thisMachine}</span></div>${Mac.onePage()}</div>`
    Mac.wire(root, render)
    return
  }
  if (!boards.length && !cur && !Mac.macSection()) {
    root.innerHTML = `<div class="page fp">${empty({ art: "fingerprint", title: "Teach raea your taste", line: "Mark work good and bad for a brand or a content type. Agents are held to it.", action: { label: "New fingerprint" } })}</div>`
    root.querySelector("[data-new]").onclick = () => newFingerprint()
    return
  }
  root.innerHTML = `<div class="page fp">${cur ? one(cur) : overview()}</div>`
  if (cur) wireSwipe()
  root.querySelectorAll("[data-new]").forEach((b) => (b.onclick = () => newFingerprint()))
  if (!cur) Mac.wire(root, render)
  root.querySelectorAll("[data-inside]").forEach((b) => (b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const p = byId(b.dataset.inside); newFingerprint({ parent: p.id, kind: p.kind, client: p.client }) }))
  if (!cur) return
  root.querySelectorAll("[data-kit]").forEach((b) => (b.onclick = editKit))
  root.querySelectorAll("[data-rule]").forEach((b) => (b.onclick = () => showRule(b.dataset.rule)))
  root.querySelector("[data-rule-add]")?.addEventListener("click", addRule)
  dropdown(root.querySelector("#fp-more"), fpMenu, { align: "end" })
  root.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => addTo(b.dataset.add)))
  root.querySelectorAll("[data-part]").forEach((b) => (b.onclick = () => ({ skills: editSkills, rules: showRules, agents: assign })[b.dataset.part]()))
  root.querySelectorAll(".fp-col").forEach((col) => {
    col.ondragover = (e) => { e.preventDefault(); col.classList.add("over") }
    col.ondragleave = () => col.classList.remove("over")
    col.ondrop = (e) => { e.preventDefault(); col.classList.remove("over"); const fs = [...(e.dataTransfer?.files ?? [])]; if (fs.length) upload(fs, col.dataset.col); else { const u = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain"); if (/^https?:\/\//.test(u)) addLink(u.trim(), col.dataset.col) } }
  })
}
const fpMenu = () => [
  { label: "Edit…", onSelect: () => showFp(cur) },
  cur.kind === "brand" ? { label: kitEmpty(kitOf(cur)) ? "Add a kit…" : "Edit kit…", onSelect: editKit } : null,
  { label: "Rename…", onSelect: renameFp },
  canMove(cur) ? { label: cur.parent ? "Move…" : "Move inside…", onSelect: moveFp } : null,
  canHold(cur) ? { label: "New fingerprint inside…", onSelect: () => newFingerprint({ parent: cur.id, kind: cur.kind, client: cur.client }) } : null,
  "-",
  { label: "Delete fingerprint…", danger: true, onSelect: deleteFp },
].filter(Boolean)

/* ---------- collecting ---------- */

async function addLink(url, verdict) {
  try {
    const r = await api("/v1/references", { method: "POST", body: JSON.stringify({ url, boards: [cur.id], client: cur.client ?? null, verdict, tags: verdict === "bad" ? ["bad"] : [] }) })
    refs.unshift(r); toast(verdict === "bad" ? "Added to Bad" : "Added to Good"); render(); refreshCounts()
  } catch (e) { toast(`Couldn't add it: ${e.message}`) }
}
async function upload(files, verdict) {
  for (const f of files) {
    const fd = new FormData()
    fd.set("file", f); fd.set("board", cur.id); fd.set("verdict", verdict)
    if (cur.client) fd.set("client", cur.client)
    try {
      let r = await api("/v1/references/upload", { method: "POST", body: fd })
      if (verdict === "bad" && !isBad(r)) r = await api(`/v1/references/${r.id}`, { method: "PATCH", body: JSON.stringify({ verdict: "bad", tags: [...(r.tags ?? []), "bad"] }) })
      refs.unshift(r)
    } catch (e) { toast(`Couldn't upload ${f.name}: ${e.message}`) }
  }
  render(); refreshCounts()
}
/** a link or a file, on one sheet: the link is asked as its next step; a file closes it for the computer's own picker */
function addTo(verdict) {
  return flow(async () => {
    const how = await choose({ title: verdict === "bad" ? "Add to Bad" : "Add to Good", options: [
      { value: "link", icon: icon("link"), label: "A link", hint: "An ad, a site, an image" },
      { value: "file", icon: icon("file"), label: "A file", hint: "A video or image" },
    ] })
    if (how === "link") { const u = await ask({ title: "A link", input: "line", placeholder: "https://www.tiktok.com/@…", ok: "Add" }); if (u && /^https?:\/\//.test(u.trim())) addLink(u.trim(), verdict); else if (u) toast("That isn't a link") }
    if (how === "file") { release(); const i = Object.assign(document.createElement("input"), { type: "file", multiple: true, accept: "video/*,image/*" }); i.onchange = () => i.files.length && upload([...i.files], verdict); i.click() }
  })
}
/** a pasted link lands in Good unless it's said otherwise */
function onPaste(e) {
  if (!cur || e.target.closest("input, textarea, [contenteditable]")) return
  const u = (e.clipboardData?.getData("text") ?? "").trim()
  if (!/^https?:\/\/\S+$/.test(u)) return
  e.preventDefault()
  choose({ title: "Is it good or bad?", body: u, options: [{ value: "good", icon: icon("check"), label: "Good", hint: "Hold work to it" }, { value: "bad", icon: icon("stop"), label: "Bad", hint: "Never make this" }] }).then((v) => v && addLink(u, v))
}
async function refreshCounts() { boards = await api("/v1/references/boards").then((j) => j.data).catch(() => boards); cur = boards.find((b) => b.id === cur?.id) ?? cur; render() }

/* ---------- one reference ---------- */

function showRef(r) {
  const bad = isBad(r)
  const d = details({
    kind: `Reference · ${bad ? "Bad" : "Good"}`,
    icon: thumb(r) ? `<img src="${esc(thumb(r))}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">` : icon(r.type === "video" ? "play" : "link", 18),
    name: r.name, edit: true,
    status: `${pill(bad ? "Bad" : "Good", bad ? "bad" : "ok")} added ${ago(r.created_at)}`,
    sections: [{ title: bad ? "What's wrong with it" : "What makes it good", html: `<textarea class="fp-note" id="fp-note" rows="4" placeholder="${bad ? "The pacing drags, the logo is late, the colours are off-brand" : "The hook lands in the first second, the type is big and the pace never lets up"}">${esc(r.note)}</textarea>` }],
    foot: { danger: { label: "Delete", attr: "data-del" }, buttons: [r.url || r.src ? { label: "Open", icon: "external", attr: "data-open" } : null, { label: bad ? "Move to Good" : "Move to Bad", icon: bad ? "check" : "stop", attr: "data-move" }] },
  })
  panel.show({ id: `ref:${r.id}`, ...d, wire: (el) => {
    const save = (body, said) => api(`/v1/references/${r.id}`, { method: "PATCH", body: JSON.stringify(body) }).then((n) => { Object.assign(r, n); if (said) toast(said); render() }).catch((e) => toast(`Couldn't save: ${e.message}`))
    const nm = el.querySelector("#dt-name"); nm.onchange = () => nm.value.trim() && save({ name: nm.value.trim() }, "Renamed")
    el.querySelector("#fp-note").onchange = (e) => save({ note: e.target.value }, "Saved")
    el.querySelector("[data-open]")?.addEventListener("click", () => window.open(r.url || r.src, "_blank", "noopener"))
    el.querySelector("[data-move]").onclick = () => save(bad ? { verdict: "good", tags: (r.tags ?? []).filter((t) => t !== "bad") } : { verdict: "bad", tags: [...new Set([...(r.tags ?? []), "bad"])] }, bad ? "Moved to Good" : "Moved to Bad").then(() => showRef(r))
    el.querySelector("[data-del]").onclick = async () => { if (!(await ask({ title: "Delete this reference?", ok: "Delete", danger: true }))) return; await api(`/v1/references/${r.id}`, { method: "DELETE" }).catch((e) => toast(e.message)); refs = refs.filter((x) => x.id !== r.id); panel.close(); render(); refreshCounts() }
  } })
}
function refMenu(r) {
  const bad = isBad(r)
  return [
    { label: "Open", icon: "panel", onSelect: () => showRef(r) },
    { label: "Open the link", icon: "external", hidden: !(r.url || r.src), onSelect: () => window.open(r.url || r.src, "_blank", "noopener") },
    "-",
    { label: bad ? "Move to Good" : "Move to Bad", icon: bad ? "check" : "stop", onSelect: () => api(`/v1/references/${r.id}`, { method: "PATCH", body: JSON.stringify(bad ? { verdict: "good", tags: (r.tags ?? []).filter((t) => t !== "bad") } : { verdict: "bad", tags: [...new Set([...(r.tags ?? []), "bad"])] }) }).then((n) => { Object.assign(r, n); render() }) },
    "-",
    { label: "Delete…", danger: true, onSelect: async () => { if (await ask({ title: "Delete this reference?", ok: "Delete", danger: true })) { await api(`/v1/references/${r.id}`, { method: "DELETE" }); refs = refs.filter((x) => x.id !== r.id); render() } } },
  ]
}

/* ---------- the fingerprint itself ---------- */

/** a new fingerprint: a brand (looked up) or a content type. o presets it: inside one (named by hand, its kind and
 *  client carried down), or its kind */
export function newFingerprint(o = {}) {
  return flow(() => makeFingerprint(o))
}
async function makeFingerprint(o) {
  if (loading) await loading
  if (o.parent) return byHand(o)
  const what = o.kind ?? (await choose({ title: "New fingerprint", options: [
    { value: "brand", icon: icon("briefcase"), label: "A brand", hint: "Looked up by name or site" },
    { value: "concept", icon: icon("sparkles"), label: "A content type", hint: "UGC testimonials, unboxings…" },
  ] }))
  if (what === "brand") return lookupBrand()
  if (what === "concept") return byHand({ kind: "concept" })
}

/** the brand lookup: results as it's typed (the API's /v1/brands/search, free), each with its logo; one picked makes
 *  the fingerprint while the sheet waits */
async function lookupBrand() {
  const picked = await step({
    title: "Which brand?", lede: "Logo and colours come with it", pick: true,
    alt: { label: "Not online? Name it by hand", value: "hand" },
    build(body, ctx) {
      body.innerHTML = `<div class="fp-find"><span>${icon("search", 15)}</span><input placeholder="Cogwhimsy, bramblesole.com…" autocomplete="off" spellcheck="false" aria-label="A brand's name or site" role="combobox" aria-expanded="false" aria-controls="fp-hits"></div><div class="fp-hits" id="fp-hits" role="listbox"></div>`
      const input = body.querySelector("input"), hits = body.querySelector(".fp-hits")
      let rows = [], on = 0, timer = 0, seq = 0
      const domainish = (v) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, ""))
      const mark = (r) => { const l = esc((r.name || r.domain).slice(0, 1).toUpperCase()); return `<span class="fp-av">${r.domain ? `<img src="${esc(`${window.RAEA_API ?? ""}/logo/${r.domain}`)}" alt="" onerror="this.replaceWith(document.createTextNode('${l}'))">` : l}</span>` }
      const draw = (said) => {
        input.setAttribute("aria-expanded", String(!said && rows.length > 0))
        hits.innerHTML = said ? `<p class="fp-wait">${esc(said)}</p>` : rows.map((r, i) => `<div class="fp-hit" data-i="${i}" role="option" aria-selected="${i === on}">${mark(r)}<span><b>${esc(r.name)}</b><small>${esc(r.domain)}${r.country ? ` · ${esc(r.country)}` : ""}</small>${r.description ? `<em>${esc(r.description)}</em>` : ""}</span><kbd class="sh-kbd">↵</kbd></div>`).join("")
      }
      hits.addEventListener("pointerdown", (e) => e.preventDefault())
      hits.addEventListener("click", (e) => { const r = e.target.closest("[data-i]"); if (r) ctx.answer(rows[+r.dataset.i]) })
      hits.addEventListener("pointermove", (e) => { const r = e.target.closest("[data-i]"); if (r && +r.dataset.i !== on) { on = +r.dataset.i; hits.querySelectorAll("[data-i]").forEach((x) => x.setAttribute("aria-selected", String(+x.dataset.i === on))) } })
      input.oninput = () => {
        clearTimeout(timer)
        const v = input.value.trim()
        if (v.length < 2) { seq++; rows = []; return draw() }
        timer = setTimeout(async () => {
          const my = ++seq
          if (!rows.length) draw("Looking…")
          const r = await api(`/v1/brands/search?q=${encodeURIComponent(v)}`).catch((e) => ({ error: e.message }))
          if (my !== seq) return
          rows = r.data ?? []
          const typed = v.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").toLowerCase()
          if (domainish(v) && !rows.some((x) => x.domain === typed)) rows.push({ domain: typed, name: typed, description: "Use this site", country: null })
          on = 0
          draw(r.error ? `Couldn't search: ${r.error}` : rows.length ? "" : `Nothing called “${v}”. Type their site (brand.com), or name it by hand.`)
        }, 220)
      }
      input.onkeydown = (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); on = Math.max(0, Math.min(rows.length - 1, on + (e.key === "ArrowDown" ? 1 : -1))); draw(); hits.querySelector(`[data-i="${on}"]`)?.scrollIntoView({ block: "nearest" }) }
        if (e.key === "Enter") { e.preventDefault(); if (rows[on]) ctx.answer(rows[on]) }
      }
      return { focus: () => input }
    },
  })
  if (picked === "hand") return byHand({ kind: "brand" })
  if (!picked) return
  try {
    const b = await api("/v1/fingerprints/brand", { method: "POST", body: JSON.stringify({ domain: picked.domain, name: picked.name }) })
    if (b.client_made) clients = await api("/v1/clients").then((j) => j.data ?? j).catch(() => clients)
    boards.push({ ...b, references: 0, covers: [] })
    toast(b.client_made ? `Made ${b.name}, and added ${clientName(b.client) ?? b.name} as a client` : `Made ${b.name}`)
    location.hash = fpHref(b)
  } catch (e) { toast(`Couldn't make it: ${e.message}`) }
}

/** named by hand: a content type, a brand that isn't online, or one inside another */
async function byHand(o = {}) {
  const parent = byId(o.parent)
  const concept = o.kind === "concept" && !parent
  const v = await form({ title: parent ? `New inside ${parent.name}` : concept ? "A content type" : "A brand", fields: [
    { key: "name", label: "Name", type: "line", placeholder: parent ? (parent.kind === "brand" ? "A game, a product, a campaign" : `${parent.name}: a variation`) : concept ? "UGC testimonial" : "Their name", value: o.name ?? "", required: true },
    parent ? { key: "kind", label: "It's", type: "choice", options: [{ value: "brand", icon: icon("briefcase"), label: "Part of a brand" }, { value: "concept", icon: icon("sparkles"), label: "A content type" }], value: o.kind ?? "brand" } : null,
    // nobody's client is assumed: one is picked, unless there's only one
    !concept && clients.length ? { key: "client", label: "Client", type: "choice", options: clients.map((c) => ({ value: c.id, label: c.name })), value: o.client ?? (clients.length === 1 ? clients[0].id : ""), required: !parent, hint: parent ? "Only for part of a brand" : "" } : null,
    boards.length ? { key: "parent", label: "Inside", type: "choice", options: [{ value: "", label: "Nothing: it stands alone" }, ...pathChoices()], value: o.parent ?? "" } : null,
  ].filter(Boolean), ok: "Make it" })
  if (!v) return
  const kind = parent ? v.kind : concept ? "concept" : "brand"
  if (kind === "brand" && !v.client) return toast("A brand needs a client: add one in Settings, or look the brand up")
  try {
    const b = await api("/v1/references/boards", { method: "POST", body: JSON.stringify({ name: v.name, kind, ...(kind === "brand" ? { client: v.client } : {}), ...(v.parent ? { parent: v.parent } : {}) }) })
    boards.push({ ...b, references: 0, covers: [] }); toast(`Made ${b.name}`); location.hash = fpHref(b)
  } catch (e) { toast(`Couldn't make it: ${e.message}`) }
}
async function moveFp() {
  if (!canMove(cur)) return toast(`${cur.name} has fingerprints inside it, so it can't go inside another`)
  const below = (b) => b.id === cur.id
  const v = await form({ title: `Move ${cur.name}`, fields: [{ key: "parent", label: "Inside", type: "choice", options: [{ value: "", label: "Nothing: it stands alone" }, ...pathChoices(below)], value: cur.parent ?? "" }], ok: "Move" })
  if (!v) return
  try { Object.assign(cur, await api(`/v1/references/boards/${cur.id}`, { method: "PATCH", body: JSON.stringify({ parent: v.parent || null }) })); render(); toast("Moved") } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function renameFp() {
  const n = await ask({ title: "Rename", input: "line", value: cur.name, ok: "Rename" })
  if (n && n.trim() !== cur.name) api(`/v1/references/boards/${cur.id}`, { method: "PATCH", body: JSON.stringify({ name: n.trim() }) }).then((b) => { Object.assign(cur, b); render() }).catch((e) => toast(e.message))
}
async function deleteFp() {
  const ch = kids(cur.id)
  if (!(await ask({ title: `Delete ${cur.name}?`, body: `Its rules go with it. The references stay in any other fingerprint they're in.${ch.length ? ` The ${ch.length === 1 ? "one" : ch.length} inside it move${ch.length === 1 ? "s" : ""} up to ${byId(cur.parent)?.name ?? "stand alone"}.` : ""}`, ok: "Delete", danger: true }))) return
  try { const up = cur.parent ?? null; await api(`/v1/references/boards/${cur.id}`, { method: "DELETE" }); for (const c of ch) c.parent = up; boards = boards.filter((b) => b.id !== cur.id); toast("Deleted"); location.hash = fpHref(byId(up)) } catch (e) { toast(e.message) }
}
function showFp(b) {
  const t = training(b)
  const gs = graphsOf(b)
  const d = details({
    kind: `Fingerprint · ${b.kind === "brand" ? "A client's look" : "A format or idea"}`, icon: icon(b.kind === "brand" ? "briefcase" : "sparkles", 18), name: b.name, edit: true,
    status: `${models ? `${pill(t.ready ? "Ready to train" : `${t.examples} of ${t.need}`, t.ready ? "ok" : "")} ` : gs.length ? `${pill(`${gs.length === 1 ? "Swipe graph" : `${gs.length} swipe graphs`}`, "")} ` : ""}${b.kind === "brand" ? esc(clientName(b.client) ?? "") : "Any client's project, when the brief fits"}`,
    facts: [["Good", String(t.good)], ["Bad", String(t.bad)], ["Rules", String(rules.length), { label: "Open", icon: "arrow", attr: "data-rules" }], ["Used", b.used ? `In ${b.used} brief${b.used === 1 ? "" : "s"}${b.last_used ? `, last ${ago(b.last_used)}` : ""}` : "Not yet"]],
    foot: { danger: { label: "Delete", attr: "data-del" }, buttons: [{ label: "Agents", icon: "bot", attr: "data-agents" }, { label: "Skills", icon: "sparkles", attr: "data-skills" }] },
  })
  panel.show({ id: `fp:${b.id}`, ...d, wire: (el) => {
    const nm = el.querySelector("#dt-name"); nm.onchange = () => nm.value.trim() && api(`/v1/references/boards/${b.id}`, { method: "PATCH", body: JSON.stringify({ name: nm.value.trim() }) }).then((n) => { Object.assign(b, n); render(); toast("Renamed") })
    el.querySelector("[data-rules]").onclick = showRules
    el.querySelector("[data-agents]").onclick = assign
    el.querySelector("[data-skills]").onclick = editSkills
    el.querySelector("[data-del]").onclick = () => { panel.close(); deleteFp() }
  } })
}
async function editSkills() {
  if (!skills.length) return toast("This workspace has no skills yet")
  const v = await form({ title: "Its skills", body: "Projects done with these skills get this fingerprint. None: any project's.", fields: [{ key: "skills", label: "Skills", type: "multi", options: skills.map((s) => ({ value: s.id, label: s.name, icon: icon("sparkles") })), value: cur.skills ?? [] }], ok: "Save" })
  if (v) api(`/v1/references/boards/${cur.id}`, { method: "PATCH", body: JSON.stringify({ skills: v.skills }) }).then((b) => { Object.assign(cur, b); render(); toast("Saved") }).catch((e) => toast(`Couldn't: ${e.message}`))
}
async function assign() {
  const v = await form({ title: `Agents held to ${cur.name}`, body: "Their projects get this fingerprint in every brief: its references, rules and skills.", fields: [{ key: "agents", label: "Agents", type: "multi", options: agents.map((a) => ({ value: a.id, label: a.name, icon: B.headIcon(a.look, 13) })), value: agents.filter((a) => (a.fingerprints ?? []).includes(cur.id)).map((a) => a.id) }], ok: "Save" })
  if (!v) return
  const changes = agents.filter((a) => v.agents.includes(a.id) !== (a.fingerprints ?? []).includes(cur.id))
  try {
    for (const a of changes) {
      const next = v.agents.includes(a.id) ? [...new Set([...(a.fingerprints ?? []), cur.id])] : (a.fingerprints ?? []).filter((x) => x !== cur.id)
      const r = await api(`/v1/agents/${a.id}`, { method: "PATCH", body: JSON.stringify({ fingerprints: next }) })
      if (!Array.isArray(r.fingerprints)) throw new Error("this API doesn't keep agents' fingerprints yet: it ships with the next update")
      a.fingerprints = r.fingerprints
    }
    B.forget(); render(); toast("Saved")
  } catch (e) { toast(`Couldn't: ${e.message}`) }
}
function showRules() {
  const d = details({
    kind: `Rules · ${cur.name}`, name: "", sections: [{ title: "What its work keeps to", count: rules.length || "", html: rules.length ? `<ul class="fp-rules">${rules.map((r) => `<li><span>${esc(r.text)}</span>${r.calibration?.agreement != null ? `<small>${Math.round(r.calibration.agreement * 100)}% agree</small>` : ""}<button class="r-x" data-x="${r.id}" aria-label="Remove" title="Remove">${icon("trash", 14)}</button></li>`).join("")}</ul>` : `<p class="muted">None yet. Write one the way you'd tell an editor: "Logo in the last 2 seconds", "No more than 3 words on screen".</p>` }],
    foot: { buttons: [{ label: "Add a rule", icon: "plus", attr: "data-add", primary: true }] },
  })
  panel.show({ id: `rules:${cur.id}`, key: rules.length, ...d, wire: (el) => {
    el.querySelector("[data-add]").onclick = async () => { const t = await ask({ title: "A rule", input: "line", placeholder: "Logo in the last 2 seconds", ok: "Add" }); if (!t) return; try { rules.unshift(await api("/v1/rules", { method: "POST", body: JSON.stringify({ on: cur.id, text: t }) })); render(); showRules() } catch (e) { toast(e.message) } }
    el.querySelectorAll("[data-x]").forEach((b) => (b.onclick = async () => { await api(`/v1/rules/${b.dataset.x}`, { method: "DELETE" }).catch((e) => toast(e.message)); rules = rules.filter((r) => r.id !== b.dataset.x); render(); showRules() }))
  } })
}

/* ---------- styles ---------- */

if (!document.getElementById("mfp-css")) document.head.insertAdjacentHTML("beforeend", `<style id="mfp-css">${Mac.MAC_FP_CSS}</style>`)
if (!document.getElementById("fp-css")) document.head.insertAdjacentHTML("beforeend", `<style id="fp-css">
.fp-feed { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
.fp-card { display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; text-decoration: none; color: var(--ink); text-align: left; font: inherit; padding: 0; cursor: pointer; transition: border-color .15s, transform .15s, box-shadow .15s; }
.fp-card:hover { border-color: var(--ink-3); transform: translateY(-2px); box-shadow: 0 10px 24px -16px rgba(0,0,0,.35); }
.fp-art { display: grid; aspect-ratio: 16 / 10; background: var(--col); overflow: hidden; }
.fp-art img { width: 100%; height: 100%; object-fit: cover; display: block; min-height: 0; }
.fp-art.n2 { grid-template-columns: 1fr 1fr; } .fp-art.n3 { grid-template-columns: 2fr 1fr 1fr; } .fp-art.n4 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.fp-art.brand { place-items: center; position: relative; } .fp-art .fp-logo { width: auto; height: auto; max-width: 56%; max-height: 46%; object-fit: contain; }
.fp-art.brand .fp-sw { position: absolute; left: 12px; bottom: 10px; }
.fp-art.none { place-items: center; color: var(--ink-3); }
.fp-make .fp-art { background: var(--col); }
.fp-make .nc-plus { width: 44px; height: 44px; border-radius: 13px; display: grid; place-items: center; background: var(--brand, #141416); color: var(--on-brand, #fff); box-shadow: 0 10px 22px -14px rgba(20,20,22,.6); transition: transform .18s; }
.fp-make:hover .nc-plus { transform: rotate(90deg); }
.fp-cbody { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px 14px; }
.fp-ct { display: flex; align-items: center; gap: 8px; min-width: 0; } .fp-ct .ui-ico { color: var(--ink-3); flex: none; } .fp-ct b { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fp-mark { flex: none; border-radius: 4px; object-fit: contain; }
.fp-cs { font-size: 12px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fp-cb { height: 4px; border-radius: 2px; background: var(--col); overflow: hidden; } .fp-cb i { display: block; height: 100%; background: var(--ok); }
.fp-sw { display: inline-flex; gap: 3px; } .fp-sw i { width: 12px; height: 12px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); }
.fp-none { color: var(--ink-3); font-size: 13.5px; text-align: center; padding: 40px 0; margin: 0; }
.fp-sec { display: flex; flex-direction: column; gap: 10px; } .fp-sec h3 { margin: 0; font: 600 13px var(--sans); color: var(--ink-2); }
.fp-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
.fp-cards .ghost { border-style: dashed; background: none; padding: 14px; gap: 6px; justify-content: center; min-height: 110px; }
.fp-brand { display: flex; align-items: center; gap: 14px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; }
.fp-brand > img { width: 44px; height: 44px; object-fit: contain; border-radius: 10px; background: var(--col); padding: 6px; flex: none; }
.fp-brand > div { flex: 1; min-width: 0; font-size: 12.5px; color: var(--ink-3); } .fp-brand a { color: var(--ink-2); font-weight: 600; }
.fp-brand p { margin: 3px 0 0; color: var(--ink-2); font-size: 13px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.fp-find { display: flex; align-items: center; gap: 9px; height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 11px; background: var(--card); color: var(--ink-3); transition: border-color .15s, box-shadow .15s; }
.fp-find:focus-within { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-ring); }
.fp-find input { flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: none; font: 400 15px var(--sans); color: var(--ink); }
.fp-find input::placeholder { color: #a9a8ae; }
.fp-hits { display: flex; flex-direction: column; gap: 2px; max-height: 340px; overflow: auto; margin: -8px -6px 0; }
.fp-hits:empty { display: none; }
.fp-hit { display: flex; gap: 12px; align-items: center; padding: 8px 10px; border-radius: 10px; cursor: pointer; color: var(--ink); }
.fp-hit[aria-selected="true"] { background: var(--col); }
.fp-hit .sh-kbd { opacity: 0; } .fp-hit[aria-selected="true"] .sh-kbd { opacity: 1; }
.fp-hit > span:nth-child(2) { flex: 1; display: flex; flex-direction: column; gap: 1px; min-width: 0; } .fp-hit b { font-size: 14px; font-weight: 550; } .fp-hit small { color: var(--ink-3); font-size: 12px; }
.fp-hit em { font-style: normal; color: var(--ink-3); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fp-hit .fp-av { overflow: hidden; } .fp-hit .fp-av img { width: 100%; height: 100%; object-fit: contain; background: var(--card); }
.fp-wait { margin: 0; padding: 10px 10px 4px; color: var(--ink-3); font-size: 13px; }
.fp-av { flex: none; width: 30px; height: 30px; border-radius: 8px; background: var(--card); box-shadow: 0 0 0 1px var(--line); display: grid; place-items: center; font-weight: 600; font-size: 13px; color: var(--ink-2); }
.fp-wait { color: var(--ink-3); font-size: 13px; margin: 10px 4px; }
.fp-crumbs { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-3); }
.fp-crumbs a { color: var(--ink-3); text-decoration: none; } .fp-crumbs a:hover { color: var(--ink); text-decoration: underline; } .fp-crumbs b { color: var(--ink); }
.fp-more { border: 0; background: none; padding: 5px; border-radius: 8px; color: var(--ink-3); } .fp-more:hover { background: var(--col); color: var(--ink); }
.fp-inh { margin: -8px 0 0; font-size: 12.5px; color: var(--ink-3); } .fp-inh .ui-ico { vertical-align: -2px; margin-right: 4px; } .fp-inh a { color: var(--ink-2); }
.fp { max-width: 1180px; margin: 0 auto; width: 100%; min-width: 0; display: flex; flex-direction: column; gap: 18px; }
.fp-swipe .fp-inh { margin: 0; }
.fp-sg { border: 1px solid var(--line); border-radius: 14px; background: var(--bg, transparent); padding: 16px 18px; }
.fp-sg-none { margin: 0; font-size: 13px; color: var(--ink-3); }
.fp-sg-tabs { align-self: flex-start; }
.fp-mile { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
.fp-mile.ready { border-color: color-mix(in srgb, var(--ok) 35%, var(--line)); }
.fp-mh { display: flex; align-items: center; gap: 12px; }
.fp-mh > div { flex: 1; display: flex; flex-direction: column; gap: 2px; } .fp-mh b { font-size: 14.5px; } .fp-mh span { color: var(--ink-3); font-size: 12.5px; }
.fp-mi { flex: none; width: 36px; height: 36px; border-radius: 10px; background: var(--col); display: grid; place-items: center; color: var(--ink-2); }
.fp-pct { font: 600 22px/1 var(--sans); font-variant-numeric: tabular-nums; }
.fp-bar { height: 8px; border-radius: 4px; background: var(--col); display: flex; overflow: hidden; }
.fp-bar i { display: block; height: 100%; transition: width .5s cubic-bezier(.16,1,.3,1); }
.fp-bar .g, .fp-legend .g { background: var(--ok); } .fp-bar .b, .fp-legend .b { background: var(--bad); } .fp-bar .v, .fp-legend .v { background: var(--ink-3); }
.fp-legend { display: flex; gap: 14px; align-items: center; font-size: 12px; color: var(--ink-3); flex-wrap: wrap; }
.fp-legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 6px; }
.fp-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
@media (max-width: 800px) { .fp-cols { grid-template-columns: 1fr; } }
.fp-col { background: var(--col); border-radius: 14px; padding: 12px; min-height: 260px; display: flex; flex-direction: column; gap: 10px; border: 1.5px dashed transparent; transition: border-color .15s, background .15s; }
.fp-col.over { border-color: var(--ink-3); background: var(--line); }
/* one inside another (11-23): the parent is an outline round its children, its name along the top */
.fp-group { grid-column: 1 / -1; border: 1px solid var(--line); border-radius: 18px; padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 10px; background: rgba(255,255,255,.45); transition: border-color .15s, background .15s, box-shadow .15s; }
.fp-gh { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 4px 4px 2px; color: var(--ink); text-decoration: none; border-radius: 10px; }
.fp-gh b { font-size: 14.5px; white-space: nowrap; } .fp-gh .fp-cs { flex: 0 1 auto; } .fp-gh:hover b { text-decoration: underline; }
.fp-gcards { display: grid; grid-template-columns: repeat(auto-fill, minmax(214px, 1fr)); gap: 12px; }
/* dragging: a card held, what can take it lit in the brand's colour, the strip to stand alone */
.fp-card[draggable="true"] { -webkit-user-drag: element; }
.fp-dragging .fp-card:not(.fp-make) { cursor: grabbing; }
.fp-drop.fp-card { border-color: var(--brand, #141416); box-shadow: 0 0 0 3px var(--brand-ring, rgba(20,20,22,.18)); transform: none; }
.fp-drop.fp-group { border-color: var(--brand, #141416); background: var(--brand-soft, var(--col)); box-shadow: 0 0 0 3px var(--brand-ring, rgba(20,20,22,.14)); }
.fp-out { display: none; align-items: center; justify-content: center; gap: 8px; height: 46px; border: 1.5px dashed var(--ink-3); border-radius: 14px; color: var(--ink-2); font-size: 13px; }
.fp-out.on { display: flex; } .fp-out .ui-ico { transform: rotate(-90deg); }
.fp-out.fp-drop { border-color: var(--brand, #141416); background: var(--brand-soft, var(--col)); color: var(--ink); }
/* a brand's kit */
.fp-kit { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
.fp-kit header { display: flex; align-items: center; gap: 10px; } .fp-kit header b { font-size: 14.5px; } .fp-kit header small { color: var(--ink-3); font-size: 12.5px; }
.fp-kit.none { flex-direction: row; align-items: center; gap: 12px; } .fp-kit.none > div { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; } .fp-kit.none > div span { color: var(--ink-3); font-size: 12.5px; }
/* the kit, cleaned up (11-23): colour tiles, a type specimen in its own font, voice, files */
.fp-kit { gap: 16px; padding: 16px 18px 18px; }
.fp-kb h4 { margin: 0 0 8px; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3); }
.fp-kpal { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; }
.fp-ktile { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.fp-ktile i { display: block; height: 44px; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); margin-bottom: 4px; }
.fp-ktile b { font-size: 12.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fp-ktile code { font: 11.5px/1.3 var(--mono); color: var(--ink-3); text-transform: uppercase; }
.fp-krow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 16px; }
.fp-ktype { display: flex; flex-direction: column; gap: 8px; }
.fp-kspec { display: flex; align-items: center; gap: 12px; }
.fp-kaa { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 12px; background: var(--col); font-size: 24px; color: var(--ink); flex: none; }
.fp-kspec b { display: block; font-size: 15px; font-weight: 500; } .fp-kspec small { color: var(--ink-3); font-size: 12px; }
.fp-kvoice { margin: 0; font-size: 14px; line-height: 1.5; color: var(--ink); padding-left: 12px; border-left: 2px solid var(--line); }
.fp-kfiles { display: flex; flex-wrap: wrap; gap: 6px; }
@media (max-width: 700px) { .fp-krow { grid-template-columns: 1fr; } }
/* its rules, under Good and Bad: rows that open */
.fp-rules-sec h3 { display: flex; align-items: center; gap: 8px; }
.fp-rlist { display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
.fp-rule { display: flex; align-items: center; gap: 12px; width: 100%; padding: 11px 14px; border: 0; border-top: 1px solid var(--line); background: none; font: inherit; text-align: left; cursor: pointer; color: var(--ink); }
.fp-rule:first-child { border-top: 0; } .fp-rule:hover { background: var(--col); }
.fp-rl { flex: none; min-width: 44px; font-size: 11.5px; font-weight: 500; color: var(--ink-3); }
.fp-rl.error { color: var(--bad, #c8231b); } .fp-rl.warn { color: var(--accent-ink); }
.fp-rt { flex: 1; min-width: 0; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fp-rule small { flex: none; color: var(--ink-3); font-size: 12px; } .fp-rule > .ui-ico { flex: none; color: var(--ink-3); }
.fp-rfull { margin: 0 0 4px; font-size: 16px; line-height: 1.45; color: var(--ink); }
.fp-kr { display: grid; grid-template-columns: 76px 1fr; gap: 12px; align-items: baseline; font-size: 13px; }
.fp-kr > span { color: var(--ink-3); font-size: 12px; }
.fp-kr > div { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; } .fp-kr p { margin: 0; color: var(--ink-2); line-height: 1.5; white-space: pre-line; }
.fp-kc, .fp-kf, .fp-kfile { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 9px 0 6px; border-radius: 8px; background: var(--col); color: var(--ink-2); font-size: 12.5px; text-decoration: none; }
.fp-kc i { width: 14px; height: 14px; border-radius: 4px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.1); }
.fp-kfile:hover { background: var(--line); color: var(--ink); }
@media (max-width: 560px) { .fp-kr { grid-template-columns: 1fr; gap: 4px; } }
.fp-col header { display: flex; align-items: center; gap: 8px; padding: 2px 4px; } .fp-col header small { color: var(--ink-3); }
.fp-dot { width: 8px; height: 8px; border-radius: 50%; } .fp-dot.good { background: var(--ok); } .fp-dot.bad { background: var(--bad); }
.fp-add { display: inline-flex; align-items: center; gap: 5px; border: 0; background: var(--card); border-radius: 8px; padding: 5px 10px; font: 500 12.5px var(--sans); color: var(--ink); box-shadow: 0 0 0 1px var(--line); }
.fp-add:hover { box-shadow: 0 0 0 1px var(--ink-3); }
.fp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 8px; }
.fp-ref { display: flex; flex-direction: column; gap: 6px; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; }
.fp-ref img, .fp-ph { width: 100%; aspect-ratio: 9/12; object-fit: cover; border-radius: 10px; background: var(--card); box-shadow: 0 0 0 1px var(--line); transition: transform .15s, box-shadow .15s; }
.fp-ph { display: grid; place-items: center; color: var(--ink-3); font-size: 11px; }
.fp-ref:hover img, .fp-ref:hover .fp-ph { transform: translateY(-2px); box-shadow: 0 0 0 1px var(--ink-3), 0 8px 18px -10px rgba(0,0,0,.35); }
.fp-rn { font-size: 12px; color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fp-empty { grid-column: 1 / -1; color: var(--ink-3); font-size: 13px; text-align: center; } .fp-empty > p { margin: 0; padding: 50px 20px; }
.fp-made { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
@media (max-width: 800px) { .fp-made { grid-template-columns: 1fr; } }
.fp-part { display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto; column-gap: 10px; align-items: center; text-align: left; padding: 12px 14px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; cursor: pointer; color: var(--ink); }
.fp-part:hover { border-color: var(--ink-3); } .fp-part .ui-ico { grid-row: 1 / 3; color: var(--ink-3); } .fp-part b { font-size: 13.5px; }
.fp-part span { font-size: 12.5px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 4px; }
.fp-heads em { font-style: normal; margin-left: 4px; }
.fp-start { max-width: 440px; margin: 12vh auto 0; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.fp-start h2 { margin: 6px 0 0; font: 600 20px var(--sans); } .fp-start p { margin: 0 0 6px; color: var(--ink-3); line-height: 1.5; }
.fp-note { width: 100%; border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; font: 13.5px/1.5 var(--sans); resize: vertical; }
.fp-rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.fp-rules li { display: flex; align-items: center; gap: 10px; padding: 9px 2px; border-bottom: 1px solid var(--line); font-size: 13.5px; }
.fp-rules li span { flex: 1; } .fp-rules small { color: var(--ink-3); }
.r-x { border: 0; background: none; color: var(--ink-3); padding: 4px; border-radius: 6px; } .r-x:hover { color: var(--bad); background: var(--bad-soft); }
</style>`)

export default {
  title: "Fingerprints",
  placeholder: "Search fingerprints",
  // nothing in the header: a new fingerprint is the first card, and each column has its own Add (11-23)
  actions: () => [],
  mount(el, arg) {
    root = el; q = ""; want = arg || null
    el.addEventListener("click", (e) => { const t = e.target.closest("[data-ref]"); if (t) showRef(refs.find((r) => r.id === t.dataset.ref)) })
    contextMenu(el, (t) => {
      const r = t.closest("[data-ref]")
      if (r) return refMenu(refs.find((x) => x.id === r.dataset.ref))
      const n = byId(t.closest("[data-node]")?.dataset.node)
      if (n) return [
        { label: "Open", onSelect: () => (location.hash = fpHref(n)) },
        canHold(n) ? { label: "New fingerprint inside…", onSelect: () => newFingerprint({ parent: n.id, kind: n.kind, client: n.client }) } : null,
        n.parent ? { label: `Take out of ${byId(n.parent)?.name ?? "its parent"}`, onSelect: () => nest(n, null) } : null,
      ].filter(Boolean)
      return t.closest(".fp-mile, .fp-made, .fp-crumbs") && cur ? fpMenu() : null
    })
    document.addEventListener("paste", onPaste)
    wireDrag(el)
    loading = load().then(drawActions)
  },
  // the router, staying on this page: #/fingerprints/<id> or back to the cards
  open(arg) { const id = arg || null; if (id !== (macCur ? `mac~${macCur}` : cur?.id ?? null)) loading = (loading ?? Promise.resolve()).then(() => go(id)) },
  ready: () => loading,
  unmount() { root = null; document.removeEventListener("paste", onPaste) },
  search(text, meta) { q = text.toLowerCase(); render(); if (text) meta(cur ? `${refs.filter((r) => `${r.name} ${r.note}`.toLowerCase().includes(q)).length} found` : `${boards.filter((b) => b.name.toLowerCase().includes(q)).length} found`) },
  refresh() { if (!document.querySelector(".ui-menu, dialog[open]")) return cur ? loadOne() : undefined },
}
