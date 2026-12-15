// Projects: the board. Four columns, every project state lands in one; Needs you is the only place a person acts.
// Moving a project is the decision (Needs you -> Done approves, -> Working sends it back); a card opens into its
// review (review.js), a page of its own where a person sends edits or approves. The board is ReUI's Kanban and its
// cards shadcn's (12-04, Shane), drawn by vendor/ai-pages/board.js (ai/src/pages/board.tsx) from the model this page
// builds; this page keeps what's read and what a click or a move does.
import * as OS from "/outside.js"
import { ask, form, toast, copy, dropdown, openMenu, icon } from "/ui.js"
import { empty } from "/empty.js"
import { $, esc, ago, api, panel, runSearch, visit, leave, setDocTitle, state } from "/app.js"
import * as ST from "/store.js"
import { DESKTOP, STATUS, STATUS_GROUP, boardGroup, request } from "/base.js"
import * as B from "/boards.js"
import * as BL from "/boardlist.js"
import * as BF from "/boardfeed.js"
import * as V from "/views.js"
import { projectKey, filterProjects, savePrivateZip } from "/project-mode.js"
import { newProject as startProject, projectOn } from "/newproject.js"
import { portrait } from "/portraits.js"
import { small, still } from "/feedcard.js"
import { thumbable, thumbImg } from "/thumbs.js"
import * as PUB from "/publishcard.js"
import { refused } from "/plan.js"
import * as SL from "/sharelink.js"
import { pickParty, pickLoop, partyName } from "/whopick.js"
import { openReview, updateReview, closeReview, reviewing, reviewMenu, kindOf, kindNow } from "/review.js"
import { showFiles } from "/sessionfiles.js"
import { openMedia } from "/chats.js"

// which column a status falls in (base.js STATUS_GROUP): a stopped project is a folded group at the foot of To do
// (11-28: it had no column, so stopping a project took it off the board)
const COL = STATUS_GROUP
let stoppedOpen = false
const groupOf = boardGroup
const COL_NAME = { todo: "To do", working: "Working", you: "Waiting", done: "Done" }
const EMPTY = { todo: "Nothing waiting", working: "No agent at work", you: "Nothing needs you", done: "Nothing delivered yet" }

let root = null
let testsIn = null
const testing = () => testsIn != null && testsIn === state.ws
const showTests = (on) => { testsIn = on ? state.ws : null; matches = null; projects = []; render(); load() }
let projects = []
let moreProjects = false
let boards = [] // the workspace's workflows (boards.js)
let views = [] // its boards: saved views of the projects (views.js); the one shown is B.current(), a board's id or a workflow's
let agents = []
let matches = null // id -> score while searching
let seq = 0, timer
let want = null // a project to open once loaded (#/projects/<id>)
let dataWs = null // the workspace `projects` is of: another's are never drawn or opened
let partial = false // only the one project an address named could be read (the list failed)
let loadSeq = 0 // only the newest read is drawn (a slow older one used to draw over it, and open its project over another page)
const live = new Map()

const clean = (t) => String(t).replace(/^Game:\s*/i, "")
const shortStep = (s) => ({ "Approve before it spends on generation": "Approve spend", "Review the first cut": "Review the cut", "Approve before it delivers": "Approve delivery" })[s] || s || "Your turn"
const lastNote = (p) => [...(p.events || [])].reverse().find((e) => e.kind !== "error")?.text
const videos = (p) => (p.waiting?.links || []).filter((u) => /\/f\/|\.mp4/.test(u))
const trello = (p) => { const l = (p.links || []).find((x) => x.startsWith("trello:")); return l ? `https://trello.com/c/${l.slice(7)}` : null }

/** a failure's first sentence, short enough for a card */
const whyShort = (e) => { const s = String(e || "").replace(/^(Gemini|Claude|Codex|OpenCode)\s*:\s*/i, "").split(/(?<=[.!?])\s/)[0].replace(/\.$/, "").trim(); return s.length > 90 ? `${s.slice(0, 88)}…` : s }
/** what it's at, in a line (board.tsx Line): a dot coloured only when it needs you; failed and stopped wear a tag
 *  (12-02, Shane: "a failed tag on project cards") with why */
function lineOf(p) {
  if (p.status === "working") return { kind: "working", text: live.get(p.id) || "Working…" }
  if (p.status === "queued") return { kind: "queued", text: "Waiting for the agent" }
  if (p.status === "needs_info") return { kind: "needs_info", text: "Needs a brief" }
  if (p.status === "failed") return { kind: "failed", text: whyShort(p.error) || "Start it again" }
  if (p.status === "stopped") return { kind: "stopped", text: "Start it again" }
  if (p.status === "needs_you") return { kind: "needs_you", text: shortStep(p.waiting?.step) }
  // a publishing workflow's Done says where its post stands (Published to..., Scheduled for...): publishcard.js
  if (p.status === "done" || p.status === "delivered") return { kind: "done", text: PUB.words(p) || lastNote(p) || "Delivered" }
  return null
}
/** who's on it: the project's agent, else its board's; its portrait, named on hover */
/** who a waiting project waits on (apps/dashboard/docs/home.feature HM4d: the board is everyone's, each waiting card with its face): an
 *  agent's portrait, a person's initial, You */
function waitsOf(p) {
  if (boardGroup(p) !== "you") return null
  const on = p.waiting?.on !== undefined ? p.waiting.on : p.assignee
  const me = String(state.settings?.you?.email ?? "").toLowerCase()
  if (!on) return { kind: "team", name: "Owners", hint: "Waits on the workspace's owners" }
  if (on.via === "agent") { const a = agents.find((x) => x.id === on.id); return { kind: "agent", name: a?.name ?? on.name ?? "Agent", hint: `Waits on ${a?.name ?? on.name ?? "an agent"}`, html: a?.look ? portrait(a.look, 20) : icon("bot", 12) } }
  if (on.via === "email" && on.id.toLowerCase() === me) return { kind: "you", name: "You", hint: "Waits on you" }
  const name = on.name || String(on.id).replace(/^.*:/, "").replace(/@.*/, "")
  return { kind: "person", name, hint: `Waits on ${name}`, letter: name[0]?.toUpperCase() ?? "?" }
}
function whoHtml(p) {
  const a = agents.find((x) => x.id === p.agent) ?? agents.find((x) => x.id === boards.find((b) => b.id === p.from)?.agent)
  if (p.poster) return `<span class="card-who" title="${esc(`Shown from ${p.poster}`)}">${B.posterIcon(p.poster, 22)}</span>`
  const look = a?.look ?? p.agent_look, name = a?.name ?? p.agent_name
  return look ? `<span class="card-who" title="${esc(name ?? "")}">${portrait(look, 22)}</span>` : ""
}
/** what a stop's link is (a /f/ link says nothing in its address: review.js reads its headers, once), then drawn */
const asked = new Set()
let asking = [], askRun = null
function kind(u) {
  const key = u.split("?")[0]
  // one draw when every answer of a batch is in (11-30: each answer drew the whole board again, so a board with eight
  // files to ask about rebuilt its title twelve times and its columns six)
  if (!kindNow(u) && !asked.has(key)) {
    asked.add(key)
    asking.push(kindOf(u).catch(() => null))
    askRun ??= Promise.resolve().then(async () => { while (asking.length) await Promise.all(asking.splice(0)); askRun = null; if (root) render() })
  }
  return kindNow(u)
}
/** one project as the board draws it (board.tsx ProjectCard): only one that waits on you moves */
function cardOf(p, top) {
  const pics = p.status === "needs_you" ? videos(p).filter((u) => ["video", "image"].includes(kind(u))).slice(0, 3) : []
  const n = (p.steps?.length ?? 0) + 1
  return {
    id: p.id, title: clean(p.title), top, selected: reviewing() === p.id, moves: p.status === "needs_you" && !p.private_review,
    pics: pics.length ? `<div class="thumb">${pics.map((u) => (kind(u) === "image" ? (thumbable(u) ? thumbImg(u) : `<img src="${esc(small(u, "thumb"))}" alt="" loading="lazy">`) : still(u, 1.2))).join("")}</div>` : "",
    line: lineOf(p), who: whoHtml(p), waits: waitsOf(p),
    steps: { n, passed: p.passed ?? 0, done: p.status === "done" || p.status === "delivered", now: p.status === "needs_you" },
    chip: (workflowOn() ? "" : boardChip(p)) + V.tagChip(p.tags), when: p.events?.length ? ago(p.events.at(-1).at) : "",
  }
}

const onBoard = () => { const id = B.current(); return id !== "all" && views.some((v) => v.id === id) ? id : null }
const viewOn = () => views.find((v) => v.id === onBoard()) ?? null
/** how the board that's on works: its workflow (what New project on it runs), else one it's narrowed to */
const workflowOn = () => { const v = viewOn(); return v ? (v.workflow ?? (v.tags.workflows.length === 1 ? v.tags.workflows[0] : null)) : null }
const listOf = (id) => V.listOf(id, projects, views)
function boardChip(p) { const b = boards.find((x) => x.id === p.from); return b ? `<span class="b-chip" title="${esc(b.name)}">${B.boardIcon(b, 13)}</span>` : "" }
const mine = () => listOf(onBoard())

function drawTitle() {
  const t = $("#title")
  if (!root || !t) return
  const v = viewOn(), b = v ? null : boards.find((x) => x.id === onBoard())
  const n = mine().length
  // written only when it reads differently: a draw that changed nothing leaves the picker (and a menu open from it) be
  const html = `${BL.toggleHtml()}<button class="board-pick" id="board-pick" aria-haspopup="menu" title="Switch board"><span class="bp-ic">${v ? V.boardIconHtml(v, { boards, agents }, 18) : B.boardIcon(b, 16)}</span><span>${testing() ? "Tests · " : ""}${esc(v ? v.name : b ? b.name : "All projects")}</span>${n ? `<small>${n}</small>` : ""}<svg width="10" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>`
  if (t.querySelector("#board-pick") && t.__html === html) return
  t.innerHTML = html
  t.__html = html
  dropdown(t.querySelector("#board-pick"), boardMenu)
  BL.wireToggle(t.querySelector("#bl-tog"), root.parentElement)
}
const boardMenu = () => V.boardMenu({ views, boards, agents, testing: testing(), showTests, current: onBoard(), switchBoard, newView, editView, afterBoard })
async function afterBoard(what) { boards = (await B.load(true)).boards; views = (await V.load(true)).views; if (what === "deleted" && !views.some((x) => x.id === B.current())) B.setCurrent("all"); render(); if (moreProjects) await load() }
/** a board row's ⋯ in the list: Edit and Delete for any board, on or not */
function viewMenu(id, at) { const v = views.find((x) => x.id === id); if (!v) return; openMenu(V.viewActions(v, editView, afterBoard), at, { keyboard: true }) }
async function newView() { const v = await V.editBoard(null, { boards, agents }); if (v) { views = (await V.load(true)).views; switchBoard(v.id) } }
async function editView(v) { if (await V.editBoard(v, { boards, agents })) await afterBoard() }
function switchBoard(id) { B.setCurrent(id); panel.close(); render(); if (moreProjects) load() }

/** New project: this board's workflow's form; on All projects, the pick of workflow first. One sheet from the pick to
 *  the start (newproject.js); there's no project without a workflow */
export async function newOnBoard() {
  const on = boards.find((x) => x.id === workflowOn())
  const options = { tags: viewOn()?.tags.project_tags, test: testing() }
  const p = on ? await projectOn(on, "", options) : await startProject(options)
  if (!p) return
  testsIn = p.mode === "test" ? state.ws : null
  await load()
  open(p.id)
}

/* the board (vendor/ai-pages/board.js): loaded at the first visit, shared by every draw after */
let BV = null, bvLoad = null
const boardView = () => (bvLoad ??= import("/vendor/ai-pages/board.js").then((m) => (BV = m)))
const viewEl = () => root?.querySelector(":scope > .kb-view")
/** what the board does with a move and with its folded group (board.tsx On) */
const onBoardView = {
  drop(id, to) { const p = projects.find((x) => x.id === id); if (p) to === "done" ? approveDrop(p) : sendBack(p) },
  stopped(open) { if (!matches) stoppedOpen = open; render() },
}

function render() {
  // the project that's open hears of its new state whether or not the board is the page under it
  const open = reviewing() && projects.find((p) => p.id === reviewing())
  if (open) updateReview(open, live.get(open.id))
  if (!root) return
  if (!BV) { boardView().then(() => render(), (err) => { if (root) failed(err) }); return }
  drawTitle()
  BL.drawList(root.parentElement.querySelector(".bl"), { views, boards, agents, current: onBoard(), countOf: (id) => listOf(id).length, onPick: switchBoard, onNew: newView, onMore: viewMenu })
  BF.draw({ id: onBoard() ?? "all", title: viewOn()?.name ?? boards.find((x) => x.id === onBoard())?.name ?? "All projects", projects: mine() })
  const by = { todo: [], working: [], you: [], done: [], stopped: [] }
  const all = mine()
  const shown = matches ? all.filter((p) => matches.has(p.id)) : all.filter((p) => !cleared(p))
  for (const p of shown) by[groupOf(p)].push(p)
  if (matches) for (const k in by) by[k].sort((a, b) => matches.get(b.id) - matches.get(a.id))
  const best = matches && shown.length ? [...shown].sort((a, b) => matches.get(b.id) - matches.get(a.id))[0].id : null
  const none = !all.some((p) => !cleared(p)) && !matches
  BV.draw(viewEl(), { columns: Object.entries(COL_NAME).map(([k, name]) => {
    const list = by[k]
    // To do opens with a new project's card (11-23: no "New project" in the header); a board with nothing on it shows
    // how a project moves across it; the folded Stopped group keeps its place at the foot of To do, and opens by itself
    // when a search finds something in it
    const add = k === "todo" && !matches ? { hint: workflowOn() ? "Asks this workflow's questions" : "" } : null
    return {
      id: k, name, add, cards: list.map((p) => cardOf(p, p.id === best)),
      ...(list.length ? {} : k === "todo" && none ? { say: "A project starts here and moves across as its agent works" } : add ? {} : { empty: matches ? "No matches" : EMPTY[k] }),
      stopped: k === "todo" && by.stopped.length ? { open: stoppedOpen || !!matches, cards: by.stopped.map((p) => cardOf(p, p.id === best)) } : null,
    }
  }) }, onBoardView)
  ghosts(none)
}

/* ---------- an empty board: two projects looping across its real columns (11-23, Shane: "a couple cards moving across
   the kanban, simple but makes it clear"). Laid over the board, measured from its columns, and gone with the first
   real project. ---------- */
let ghostFit = null
function ghosts(on) {
  const layer = root?.querySelector(".kb-ghosts")
  if (!on) { layer?.remove(); ghostFit?.disconnect(); ghostFit = null; return }
  if (!layer) {
    root.insertAdjacentHTML("beforeend", `<div class="kb-ghosts" aria-hidden="true">${["a", "b"].map((k) => `<span class="kb-ghost ${k}"><b></b><i></i><i></i><em></em></span>`).join("")}</div>`)
    ghostFit = new ResizeObserver(() => fitGhosts())
    ghostFit.observe(root)
  }
  fitGhosts()
}
function fitGhosts() {
  const layer = root?.querySelector(".kb-ghosts")
  const cols = root?.querySelectorAll(".pj-col")
  if (!layer || cols?.length < 2) return
  const box = root.getBoundingClientRect(), a = cols[0].getBoundingClientRect(), b = cols[1].getBoundingClientRect()
  const made = cols[0].querySelector(".new-card")?.getBoundingClientRect()
  layer.style.setProperty("--x", `${a.left - box.left + root.scrollLeft + 8}px`)
  layer.style.setProperty("--w", `${a.width - 16}px`)
  layer.style.setProperty("--step", `${b.left - a.left}px`)
  layer.style.setProperty("--y", `${(made ? made.bottom : a.top + 90) - box.top + 10}px`)
}
if (!document.getElementById("kb-ghost-css")) document.head.insertAdjacentHTML("beforeend", `<style id="kb-ghost-css">
.board { position: relative; }
.kb-ghosts { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.kb-ghost { position: absolute; left: var(--x); top: var(--y); width: var(--w); height: 64px; box-sizing: border-box; padding: 14px 14px; border-radius: 12px; background: var(--card); box-shadow: 0 0 0 1px var(--line), 0 10px 22px -16px rgba(20,20,22,.45); display: flex; flex-direction: column; gap: 8px; animation: kb-go 7.2s cubic-bezier(.65,0,.35,1) infinite both; }
.kb-ghost.b { top: calc(var(--y) + 76px); animation-delay: -3.6s; }
.kb-ghost i { display: block; height: 6px; border-radius: 3px; background: var(--line); width: 58%; } .kb-ghost i + i { width: 34%; }
.kb-ghost b { position: absolute; right: 14px; top: 14px; width: 8px; height: 8px; border-radius: 50%; animation: kb-dot 7.2s steps(1, end) infinite both; animation-delay: inherit; }
.kb-ghost em { position: absolute; right: 12px; bottom: 12px; width: 18px; height: 18px; border-radius: 50%; background: var(--ink-2); opacity: 0; animation: kb-done 7.2s ease infinite both; animation-delay: inherit; }
.kb-ghost em::after { content: ""; position: absolute; left: 6px; top: 4px; width: 4px; height: 7px; border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
@keyframes kb-go { 0% { opacity: 0; transform: translateY(8px); } 5%, 18% { opacity: 1; transform: none; } 28%, 42% { transform: translateX(var(--step)); } 52%, 66% { transform: translateX(calc(var(--step) * 2)); } 76%, 93% { opacity: 1; transform: translateX(calc(var(--step) * 3)); } 100% { opacity: 0; transform: translateX(calc(var(--step) * 3)); } }
@keyframes kb-dot { 0% { background: var(--line-2); } 26% { background: var(--ink); } 50% { background: var(--accent); } 74% { background: transparent; } }
@keyframes kb-done { 0%, 76% { opacity: 0; transform: scale(.6); } 80%, 93% { opacity: 1; transform: none; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .kb-ghost { animation: none; } .kb-ghost.b { transform: translateX(calc(var(--step) * 2)); } .kb-ghost b { animation: none; background: var(--ink); } .kb-ghost.b b { background: var(--accent); } .kb-ghost em { display: none; } }
</style>`)

/** each working project's line; resolves whether any of them reads differently now */
async function refreshLive() {
  let changed = false
  await Promise.all(projects.filter((p) => p.status === "working" && p.bot && p.responses?.length).map(async (p) => {
    const t = await liveOf(p)
    if (t && live.get(p.id) !== t) { live.set(p.id, t); changed = true }
  }))
  return changed
}
/** what the agent is doing now, in a line: its last words, or the tool it's using */
async function liveOf(p) {
  try {
    const r = await api(`/v1/bots/${p.bot}/responses/${p.responses.at(-1)}`)
    const out = r.output || []
    for (let i = out.length - 1; i >= 0; i--) {
      const o = out[i]
      if (o.type === "message") { const t = (o.content || []).map((c) => c.text || "").join(" ").trim(); if (t) return t.split(/(?<=[.!?])\s/).at(-1).slice(0, 140) }
      if (o.type === "mcp_call" || o.type === "function_call") return toolLine(o)
    }
  } catch {}
  return ""
}
function toolLine(o) {
  let a = {}
  try { a = JSON.parse(o.arguments || "{}") } catch {}
  const n = o.name || "a tool"
  if (n === "Bash") return `Running ${String(a.description || a.command || "a command").slice(0, 90)}`
  if (/render/i.test(n)) return "Rendering"
  if (/publish/i.test(n)) return "Publishing a file"
  if (n === "Read") return `Reading ${String(a.file_path || "").split("/").pop()}`
  if (n === "Write" || n === "Edit") return `Writing ${String(a.file_path || "").split("/").pop()}`
  if (/web/i.test(n)) return "Looking something up"
  return `Using ${n}`
}

/** what the last reads brought is drawn at once (a page come back to shows as it was, then checks): true when it was all there */
function drawKnown() {
  const j = ST.cached(projectKey(testing())), c = B.known(), w = V.known()
  if (!j || !c || !w) return false
  take(j, c, w)
  render()
  return true
}
function take(j, c, w) {
  boards = c.boards
  views = w.views
  agents = c.agents ?? agents
  projects = filterProjects(j.data || [], testing())
  moreProjects = !!j.has_more
  dataWs = state.ws
}
/** read it all again and draw what's different. The board is drawn as soon as the projects are in; each working
 *  project's line (one request each) follows, where before the whole board waited for the slowest of them */
async function load({ light = false } = {}) {
  const mine = ++loadSeq, ws = state.ws
  // light (the 20 s look at running work): only the projects are read; boards and views are as they were
  const kb = light && B.known(), kv = light && V.known()
  let got
  try {
    got = await Promise.all([ST.load(projectKey(testing()), { force: true }), kb || B.load().catch(() => ({ boards, agents })), kv || V.load().catch(() => ({ views }))])
    if (mine === loadSeq && ws === state.ws) got[0] = await V.pageFor(got[0], got[2].views, B.current(), testing())
  } catch (err) {
    // the read failed. With nothing to show, the board says so and offers to ask again; with what was read before on
    // screen, a word once (not on the 20 s look at running work), and the next read mends it
    if (mine !== loadSeq || ws !== state.ws) return
    // a project was waiting on this read to open: it's read by itself, so its address still opens it; when that fails
    // too, a word, and back to the page it was opened from (11-30: the address stayed on a project that never drew)
    if (want && dataWs !== state.ws) {
      const arg = want, { id, from } = parseArg(arg)
      want = null
      const one = await fetchOne(id)
      if (mine !== loadSeq || ws !== state.ws) return
      if (one) { projects = [one]; dataWs = state.ws; partial = true; open(arg) }
      else { toast(`Couldn't open that project: ${err.message}`); if (location.hash.startsWith("#/projects/")) leave(from === "inbox" ? "#/inbox" : "#/projects") }
    }
    if (root && (dataWs !== state.ws || partial)) failed(err)
    else if (!light) toast(`Couldn't refresh the projects: ${err.message}`)
    return
  }
  const [j, c, w] = got
  partial = false
  root?.parentElement?.querySelector(".pj-fail")?.remove()
  // a newer read, another workspace: this one is no longer what's wanted
  if (mine !== loadSeq || ws !== state.ws) return
  take(j, c, w)
  render()
  if (want) { const arg = want; want = null; open(arg) }
  refreshLive().then((changed) => { if (changed && mine === loadSeq) render() })
}
function failed(err) {
  const box = root?.parentElement
  if (!box) return
  box.querySelector(".pj-fail")?.remove()
  box.insertAdjacentHTML("afterbegin", `<div class="pj-fail" role="alert" style="position:absolute;left:0;right:0;top:14vh;z-index:1;display:grid;justify-content:center"><div style="background:var(--page);border-radius:18px;padding:4px 36px 24px;box-shadow:0 1px 2px rgba(0,0,0,.06)">${empty({ art: "board", title: "Couldn't load the projects", line: err.message, action: { label: "Try again", attr: "data-again", icon: "refresh" } })}</div></div>`)
  box.querySelector("[data-again]").onclick = () => { box.querySelector(".pj-fail")?.remove(); load() }
}
/** a project the list doesn't hold (it shows the newest hundred): read by itself, so its address still opens it */
async function fetchOne(id) {
  try { const p = await api(`/v1/projects/${encodeURIComponent(id)}`); return p?.id ? p : null } catch { return null }
}

/* ---------- actions ---------- */

async function decide(p, approve, note) {
  // a step with questions is approved on its review, where they're answered
  if (approve && p.waiting?.questions?.some((q) => q.required)) { toast("Answer its questions first"); return open(p.id) }
  if (await send(p, approve, note)) { toast(approve ? `Approved: ${clean(p.title)}` : `Sent back: ${clean(p.title)}`); load() }
}
/** a card dropped on Done: the move is an approval, so it asks first, as Stop does (11-28: it approved at once, with
 *  no way back) */
async function approveDrop(p) {
  if (p.waiting?.questions?.some((q) => q.required)) return decide(p, true, "")
  // nothing is sent for 6 s, and Undo puts the card back (apps/dashboard/docs/home.feature HM5a: the same as Approve on an Inbox card)
  const card = () => root?.querySelector(`.pj-card[data-id="${globalThis.CSS.escape(p.id)}"]`)
  card()?.classList.add("going")
  const t = setTimeout(() => decide(p, true, ""), 6000)
  toast(`Approving “${clean(p.title)}”: the agent carries on`, () => { clearTimeout(t); card()?.classList.remove("going"); load() })
}
/** the decision itself; the review shows its own moment, so this only says when it fails */
async function send(p, approve, note, answers, publish) {
  // (at a Publish stop the post goes with the decision; a plan that doesn't publish answers with its card: plan.js)
  try { await api(`/v1/projects/${p.id}/decide`, { method: "POST", body: JSON.stringify({ approve, note: note || "", ...(answers && Object.keys(answers).length ? { answers } : {}), ...(publish ? { publish } : {}) }) })
    // notes to a session outside raea that has closed: they wait for it, or the work moves into raea (outside.js)
    if (!approve && note) OS.afterNotes(p, note).catch(() => {})
    return true
  } catch (e) { refused(e, publish ? "publish" : "workflow"); return false }
}
/** Got it at a stop shown only to be looked at: seen, and its agent (or the session that showed it) is told */
async function ack(p) {
  try { await api(`/v1/projects/${p.id}/decide`, { method: "POST", body: JSON.stringify({ ack: true }) }); toast(`Got it: ${p.poster || "the agent"} is told you've seen it`); await load(); return true } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}
/** the project's conversation: the session outside raea that showed it (chats.js draws it from this computer), else
 *  its own agent's session */
async function openChat(p) {
  if (p.poster) { location.hash = `#/chats/outside~${encodeURIComponent(p.id)}`; return }
  const s = await api("/v1/chats").then((j) => (j.data ?? []).find((x) => x.project?.id === p.id || x.project === p.id)).catch(() => null)
  location.hash = s ? `#/chats/${s.bot}~${s.id}` : `#/chats/@${encodeURIComponent(p.agent)}`
}
/** Publish on a delivered project: it goes to Needs you at its Publish stop with the post drafted, and opens there */
async function publishNow(p) {
  const next = await PUB.draft(p)
  if (!next) return false
  await load()
  visit(`#/projects/${next.id}`)
  return true
}
async function sendBack(p) {
  const note = await ask({ title: `What should change in “${clean(p.title)}”?`, body: "Or open it to pin notes to frames.", input: "text", placeholder: "The board fills only the top of the frame: scale it to about 70% of the height.", ok: "Send edits" })
  if (note) decide(p, false, note)
}
async function stop(p) {
  if (!(await ask({ title: `Stop “${clean(p.title)}”?`, body: "The agent stops where it is. You can start it again later.", ok: "Stop it" }))) return
  try { await api(`/v1/projects/${p.id}/stop`, { method: "POST", body: "{}" }); toast("Stopped"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
/** a delivered project opened again for edits (11-23, Shane): back to Needs you at a "Reopened for edits" stop, where
 *  notes go to the same agent, which makes them and stops for you again (POST /v1/projects/:id/reopen) */
async function reopen(p) {
  // who makes the edits: the agent that made it, or another (11-23, Shane: given to an agent we made for the work)
  const agents = (await B.load().catch(() => ({ agents: [] }))).agents ?? []
  const v = await form({ title: `Reopen “${clean(p.title)}” for edits?`, body: "It goes back to Needs you. Leave notes on what it delivered, and the agent makes them and stops for you again.", fields: agents.length > 1 ? [{ key: "agent", label: "Who makes the edits", type: "select", options: agents.map((a) => ({ value: a.id, label: a.name, icon: B.headIcon(a.look, 15), hint: a.id === p.agent ? "Made it" : undefined })), value: p.agent }] : [], ok: "Reopen it" })
  if (!v) return false
  try { await api(`/v1/projects/${p.id}/reopen`, { method: "POST", body: JSON.stringify(v.agent && v.agent !== p.agent ? { agent: v.agent } : {}) }); toast("Reopened: leave your notes"); await load(); return true } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}
/** a new project from this one (11-23, Shane: "reopen or fork it as a new project from here"): its brief, what it
 *  delivered and what should be different, for this agent or another; this one stays as it is (POST …/fork) */
export async function forkProject(p) {
  return fork(p)
}
async function fork(p) {
  const agents = (await B.load().catch(() => ({ agents: [] }))).agents ?? []
  const v = await form({ title: "Fork as a new project", body: "A new project starts from this one's brief and what it delivered. This one stays as it is.", fields: [
    { key: "title", label: "Name", type: "line", value: `${clean(p.title)} (fork)`.slice(0, 120), required: true },
    { key: "note", label: "What should be different", type: "text", placeholder: "A 15-second cut for TikTok, the blue castle instead", required: false },
    ...(agents.length > 1 ? [{ key: "agent", label: "Who makes it", type: "select", options: agents.map((a) => ({ value: a.id, label: a.name, icon: B.headIcon(a.look, 15), hint: a.id === p.agent ? "Made this one" : undefined })), value: p.agent }] : []),
  ], ok: "Start it" })
  if (!v) return false
  try {
    const n = await api(`/v1/projects/${p.id}/fork`, { method: "POST", body: JSON.stringify({ title: v.title, note: v.note ?? "", ...(v.agent && v.agent !== p.agent ? { agent: v.agent } : {}) }) })
    toast("Forked: it's started")
    await load()
    visit(`#/projects/${n.id}`)
    return true
  } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}
async function again(p) {
  try { await api(`/v1/projects/${p.id}/again`, { method: "POST", body: "{}" }); toast("Started again"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
/** what it's called (PATCH title; 11-27: the app had no way to rename one, the API did since 11-23) */
async function rename(p) {
  const v = await form({ title: "Rename the project", fields: [{ key: "title", label: "Name", type: "line", value: clean(p.title).slice(0, 200), required: true }], ok: "Rename" })
  const title = String(v?.title ?? "").replace(/\s+/g, " ").trim()
  if (!title || title === clean(p.title)) return
  try { await api(`/v1/projects/${p.id}`, { method: "PATCH", body: JSON.stringify({ title }) }); toast("Renamed"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function remove(p) {
  // a working one is stopped first, in the same ask (11-27: Delete answered "this project is working: stop it first")
  const working = p.status === "working"
  if (!(await ask({ title: `Delete “${clean(p.title)}”?`, body: `${working ? "The agent is working on it: it stops first. " : ""}Its files and review link go with it. This can't be undone.`, ok: working ? "Stop and delete" : "Delete", danger: true }))) return
  try {
    if (working) await api(`/v1/projects/${p.id}/stop`, { method: "POST", body: "{}" })
    await api(`/v1/projects/${p.id}`, { method: "DELETE" }); toast("Deleted"); if (reviewing() === p.id) closeReview({ quiet: true }); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/* ---------- a project's review: its own page ---------- */

const DEMO_CHECKS = [
  { step: "Makes the cut", text: "3 videos, 9:16, under 30 s", passed: true, how: "measured", why: "3 videos: 3 videos; under 30 s: the longest is 24.0 s; 9:16: all 3 are 9:16" },
  { step: "Makes the cut", text: "brand logo in the last 2 s", passed: true, how: "asked", why: "clef: 91% it's kept" },
]
const DEMO_QUESTIONS = [
  { key: "which_hook", label: "Which hook?", type: "choice", options: ["A: the reaction", "B: the fail", "C: the level"], required: true, hint: "", needs: [] },
  { key: "end_card", label: "Where does the end card go?", type: "long", options: [], required: false, hint: "Say it in a sentence", needs: [] },
  { key: "reference", label: "A reference to match", type: "url", options: [], required: false, hint: "", needs: [] },
]
/** #/projects/<id>, or <id>?demo=needs_you|working|fill (a dev fixture: a project shown as if it were at that stop; the
 *  review never sends anything in demo mode) */
function parseArg(arg) {
  const [id, qs = ""] = String(arg).split("?")
  const q = new URLSearchParams(qs)
  const report = q.get("report")
  return { id, demo: q.get("demo"), from: q.get("from"), share: q.get("share") === "1", report: report != null && /^\d+$/.test(report) ? Number(report) : null }
}
const sameHash = (a, b) => { try { return decodeURIComponent(a) === decodeURIComponent(b) } catch { return a === b } }
let opening = 0 // only the newest open is drawn
async function open(arg, card = null) {
  const { id, demo, from, share, report } = parseArg(arg)
  const mine = ++opening
  const hash = `#/projects/${arg}`
  // its address first (a card clicked on the board: a new entry, so Back closes it), then the project
  if (!sameHash(location.hash, hash)) return visit(hash)
  let real = dataWs === state.ws ? projects.find((x) => x.id === id) : null
  if (!real) {
    // not read yet: it opens when the read lands
    if (dataWs !== state.ws) { want = arg; if (!root) load(); return }
    // read, and not among them (older than the newest hundred, or gone)
    real = await fetchOne(id)
    if (mine !== opening) return
    if (!real) { toast("That project isn't here any more"); if (location.hash === hash) leave(from === "inbox" ? "#/inbox" : "#/projects"); return }
    if ((real.mode === "test") !== testing()) showTests(real.mode === "test")
    projects = [...projects, real]
  }
  const p = demo ? await demoOf(real, demo) : real
  if (mine !== opening || !sameHash(location.hash, hash)) return
  setDocTitle(clean(p.title))
  const b = boards.find((x) => x.id === p.from)
  openReview({
    p, demo, openShare: share && !p.mode, report,
    from: card ?? root?.querySelector(`.pj-card[data-id="${CSS.escape(id)}"]`),
    // shown from outside: the tool that showed it is who it answers to, not the workspace's agent it's filed under
    board: b, agent: p.poster ? { id: null, name: p.poster, poster: true } : agents.find((x) => x.id === p.agent),
    live: live.get(p.id) || (demo === "working" ? await liveOf(real) : ""),
    // back is to the page it opened over
    back: from === "inbox" ? "Inbox" : root ? viewOn()?.name ?? "Projects" : underName(),
    items: () => projectItems(p, true, !!demo),
    act: demo
      ? { decide: async () => true, again: () => toast("Demo: nothing was sent"), signOff: () => toast("Demo: nothing was changed"), reopen: async () => (toast("Demo: nothing was changed"), false), fork: async () => (toast("Demo: nothing was changed"), false) }
      : actsOf(p),
    onClose: (decided) => {
      opening++
      setDocTitle()
      // back to the page it opened over: the entry under it, or its parent's address in its place (app.js leave).
      // Not when the address has already moved (Back, the rail): that is what closed it
      if (location.hash.startsWith("#/projects/")) leave(from === "inbox" ? "#/inbox" : "#/projects")
      // decided: the board and the Inbox both moved (the Inbox hears of its read through store.js)
      if (decided) { load(); ST.load("inbox", { force: true }).catch(() => {}) } else render()
    },
  })
  render()
}
/** what a person does to a project from its review */
const actsOf = (p, ws = state.ws) => ({
  archive: (key, save) => savePrivateZip(p, key, url => request(url, { ws }), save),
  promote: () => V.promote(p), decide: (approve, note, answers, publish) => send(p, approve, note, answers, publish), ack: () => ack(p), openChat: () => openChat(p), stop: () => stop(p), again: () => again(p), signOff: (at) => signOff(p, at), loop: (at) => loopOf(p, at), reopen: () => reopen(p), fork: () => fork(p), linkSettings: () => linkSettings(p), linkHere: () => SL.onlyHere(p), copyLink: () => SL.copyLink(p), openLink: () => SL.openLink(p), publish: () => publishNow(p), changed: () => load() })

/** a project's review docked in `host` (12-03, Shane: a chat's deliverables "to view and examine in chat and even leave
 *  feedback on like we do from inbox or within a project", the canvas "in a side window on the right"): the same
 *  review, comments, approve and canvas as from the Inbox, opened at `open` (one of its links) when that's given.
 *  Resolves with whether it opened (a project that's gone doesn't) */
export async function reviewIn(host, id, { open: at, onClose } = {}) {
  const p = (dataWs === state.ws && projects.find((x) => x.id === id)) || (await fetchOne(id))
  if (!p || !host.isConnected) return false
  const c = B.known() || (await B.load().catch(() => null)) || { boards, agents }
  const ags = c.agents?.length ? c.agents : agents
  openReview({
    p, host, open: at, from: null, back: "Chat",
    board: (c.boards ?? boards).find((x) => x.id === p.from),
    agent: p.poster ? { id: null, name: p.poster, poster: true } : ags.find((x) => x.id === p.agent),
    live: live.get(p.id) || "",
    items: () => projectItems(p, true, false),
    act: actsOf(p),
    // decided: the board and the Inbox both moved
    onClose: (decided) => { if (decided) { load(); ST.load("inbox", { force: true }).catch(() => {}) } onClose?.(decided) },
  })
  return true
}

/** the name of the page a project is open over, for its Back */
const underName = () => document.querySelector('.rail [aria-current="page"][data-view]')?.textContent?.trim() || "Projects"
/** a done project dressed as if it were at an earlier stop, from its own reports and files */
async function demoOf(p, kind) {
  const items = await api(`/v1/library?project=${p.id}`).then((j) => j.data || []).catch(() => [])
  const vids = items.filter((i) => i.type === "video" && i.src).map((i) => i.src)
  const reps = (p.reports || []).filter((r) => (r.links || []).length)
  const r = reps.at(-1) ?? p.reports?.at(-1) ?? {}
  const passed = Math.max(0, (p.steps || []).indexOf(r.step))
  if (kind === "working") return { ...p, status: "working", passed: Math.min(passed + 1, p.steps.length), waiting: null }
  // a person step that asks questions, with the checks raea ran on the cut before it (stepform.js)
  if (kind === "fill") return { ...p, status: "needs_you", passed, reports: [...(p.reports || []), { step: "Pick the hook", summary: "", links: [], at: Date.now(), checks: DEMO_CHECKS }], waiting: { step: "Pick the hook", summary: "Three hooks are cut. Pick the one to finish, and say where the end card goes.", links: vids.length ? vids : r.links || [], call_id: "demo-fill", step_id: "s-3", decides: "fill", questions: DEMO_QUESTIONS } }
  return { ...p, status: "needs_you", passed, waiting: { step: r.step || "Review the first cut", summary: r.summary || "", links: vids.length ? vids : r.links || [], call_id: "demo" } }
}

/** the client link's password and how long it works, or a new link (the old one stops at once): PATCH|POST
 *  /v1/projects/:id/review */
const DAY = 86400000
async function linkSettings(p) {
  let link
  try { link = await api(`/v1/projects/${p.id}/review`) } catch (e) { toast(`Couldn't read the link: ${e.message}`); return }
  const until = link.expires_at ? new Date(link.expires_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : ""
  const v = await form({
    title: "The client link",
    body: "Anyone with it sees the work and its comments, and can decide when it waits for someone. It works from the start, before anything is ready to look at.",
    ok: "Save",
    alt: { label: "Make a new link", value: { renew: true } },
    fields: [
      { key: "url", type: "copy", label: "Link", value: link.url },
      { key: "password", type: "line", label: "Password", value: "", placeholder: link.has_password ? "Unchanged (it has one)" : "None", hint: link.has_password ? "Type a new one to change it." : "Asked for once in each browser. 4 characters or more." },
      ...(link.has_password ? [{ key: "drop", type: "choice", segmented: true, label: "Keep the password", value: "keep", options: [{ value: "keep", label: "Keep it" }, { value: "drop", label: "Take it off" }] }] : []),
      { key: "work", type: "choice", segmented: true, label: "While it works", value: link.show_work ? "on" : "off", hint: "Showing the work lets the client watch the agent at it, step by step in plain words, between the stops they review.", options: [{ value: "off", label: "Show where it'll stop" }, { value: "on", label: "Show the work" }] },
      { key: "expires", type: "select", label: "Works until", value: "keep", options: [
        { value: "keep", label: until ? `${until} (as now)` : "Always (as now)" },
        ...(until ? [{ value: "never", label: "Always" }] : []),
        { value: "7", label: "A week from today" },
        { value: "30", label: "30 days from today" },
        { value: "90", label: "90 days from today" },
      ] },
    ],
  })
  if (!v) return
  try {
    if (v.renew) {
      const ok = await ask({ title: "Make a new link?", body: "The link you've sent stops working at once. Its comments stay with the project.", ok: "Make a new link" })
      if (!ok) return
      const n = await api(`/v1/projects/${p.id}/review`, { method: "POST" })
      await copy(n.url, "New link copied")
      load()
      return
    }
    const b = {}
    const pw = String(v.password ?? "").trim()
    if (pw) b.password = pw
    else if (v.drop === "drop") b.password = null
    if (v.work && (v.work === "on") !== !!link.show_work) b.show_work = v.work === "on"
    if (v.expires === "never") b.expires_at = null
    else if (v.expires && v.expires !== "keep") b.expires_at = Date.now() + Number(v.expires) * DAY
    if (!Object.keys(b).length) return
    const r = await api(`/v1/projects/${p.id}/review`, { method: "PATCH", body: JSON.stringify(b) })
    toast([r.has_password ? "It asks for a password" : "No password", r.show_work ? "shows the work" : "shows only its stops", r.expires_at ? `works until ${new Date(r.expires_at).toLocaleDateString()}` : "works until you change it"].join(", "))
  } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/** who signs it off, and who is in its loop: the same picker as the form (whopick.js), under what was pressed */
async function signOff(p, at = document.activeElement) {
  const v = await pickParty(at, { value: p.assignee, none: "Whoever started it" })
  if (v === null) return
  try { await api(`/v1/projects/${p.id}`, { method: "PATCH", body: JSON.stringify({ assignee: v || null }) }); toast(v ? `${partyName(v)} signs it off` : "Whoever started it signs it off"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function loopOf(p, at = document.activeElement) {
  const v = await pickLoop(at, p.loop ?? [])
  if (!Array.isArray(v)) return
  try { await api(`/v1/projects/${p.id}`, { method: "PATCH", body: JSON.stringify({ loop: v }) }); toast(v.length ? `${v.length} in the loop` : "No one else in the loop"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/* ---------- clearing: off the board, kept (search finds it; it's back when its status moves) ---------- */

/** off the board: cleared while at the status it has now (account.ts POST /v1/projects/clear) */
const cleared = (p) => !!p.cleared && p.cleared.status === p.status
/** projects taken off the board, or put back (on false); at once, mended if the server refuses */
async function clearProjects(list, on = true) {
  if (!list.length) return
  const was = new Map(list.map((p) => [p.id, p.cleared ?? null]))
  for (const p of list) p.cleared = on ? { at: Date.now(), status: p.status } : null
  render()
  try {
    await api("/v1/projects/clear", { method: "POST", body: JSON.stringify({ ids: list.map((p) => p.id), cleared: on }) })
    if (on) toast(list.length === 1 ? "Cleared from the board" : `Cleared ${list.length} from the board`, () => clearProjects(list, false))
  } catch (e) {
    for (const p of list) p.cleared = was.get(p.id)
    render()
    toast(`Couldn't ${on ? "clear" : "put back"} ${list.length === 1 ? "it" : "them"}: ${e.message}`)
  }
}
/** a column's right-click menu: Done and Waiting can be cleared whole (12-10, Shane: what's in them may or may not
 *  still make sense) */
function columnItems(k) {
  if (k !== "done" && k !== "you") return null
  const list = mine().filter((p) => !cleared(p) && groupOf(p) === k)
  return [{ label: list.length ? `Clear ${COL_NAME[k]} (${list.length})` : `${COL_NAME[k]} is clear`, icon: "archive", disabled: !list.length, onSelect: () => clearProjects(list) }]
}

/* ---------- menus ---------- */

const fileItems = (u) => [
  // raea's window has no tabs (Shane 11-28): the desktop leaves it out
  ...(DESKTOP ? [] : [{ label: "Open in a new tab", onSelect: () => window.open(u, "_blank", "noopener") }, "-"]),
  { label: "Copy link", onSelect: () => copy(u, "Link copied") },
]
/** a project's items, in ui.js's order: open; its decisions; edit; copy; go to; delete. inReview leaves out Open and
 *  what the review shows itself; demo leaves out everything that would change the real project */
/** the project's working folder: its session's Files (sessionfiles.js), found among the workspace's sessions */
async function workingFolder(p) {
  const list = await api("/v1/chats?limit=300").then((j) => j.data ?? []).catch(() => [])
  const s = list.find((x) => x.project?.id === p.id)
  if (!s) return toast("This project's agent hasn't started work in a folder yet")
  const v = { bot: s.bot, id: s.id }
  showFiles(v, (path) => openMedia(v, path))
}

function projectItems(p, inReview = false, demo = false) {
  const you = p.status === "needs_you", files = videos(p)
  return [
    { label: "Open", kbd: "↵", hidden: inReview, onSelect: () => open(p.id) },
    // in the project itself, Share holds these (share.js, 11-27)
    { label: "Open review link", hidden: !p.review_url || inReview, onSelect: () => SL.openLink(p) },
    { label: "Client link settings…", icon: "link", hidden: demo || !p.review_url || inReview, onSelect: () => linkSettings(p) },
    { label: "Open in Trello", hidden: !trello(p), onSelect: () => window.open(trello(p), "_blank", "noopener") },
    { label: "Working folder…", icon: "folder", hidden: demo, onSelect: () => workingFolder(p) },
    { label: "Files", icon: "file", hidden: !files.length || inReview, items: files.map((u, i) => ({ label: `File ${i + 1} of ${files.length}`, icon: "file", items: fileItems(u) })) },
    "-",
    { label: "Keep selected files…", icon: "copy", hidden: p.mode !== "test" || demo || !you, onSelect: () => V.promote(p) },
    { label: "Approve", hidden: p.private_review || !you || inReview, onSelect: () => decide(p, true, "") },
    { label: "Send edits…", icon: "send", hidden: !you || inReview, onSelect: () => sendBack(p) },
    { label: "Start it again", hidden: demo || !["failed", "stopped", "needs_info"].includes(p.status), onSelect: () => again(p) },
    { label: "Reopen for edits…", icon: "edit", hidden: demo || p.status !== "done", onSelect: () => reopen(p) },
    { label: "Fork as a new project…", icon: "copy", hidden: demo || !["done", "delivered", "failed", "stopped"].includes(p.status), onSelect: () => fork(p) },
    { label: "Stop", hidden: demo || !["working", "queued", "needs_you", "needs_info"].includes(p.status), onSelect: () => stop(p) },
    "-",
    { label: "Rename…", icon: "rename", hidden: demo, onSelect: () => rename(p) },
    { label: "Edit tags…", icon: "edit", hidden: demo, onSelect: async () => { if (await V.editTags(p)) await load() } },
    { label: "Change who signs off…", hidden: demo || !!p.mode, onSelect: () => signOff(p) },
    "-",
    { label: "Copy", icon: "copy", items: [
      { label: "Review link", icon: "link", hidden: !p.review_url, onSelect: () => SL.copyLink(p) },
      { label: "Title", icon: "rename", onSelect: () => copy(clean(p.title), "Title copied") },
      { label: "What it's asking", icon: "file", hidden: !p.waiting?.summary, onSelect: () => copy(p.waiting.summary, "Copied") },
      { label: "Project id", icon: "copy", onSelect: () => copy(p.id, "Id copied") },
    ] },
    "-",
    { label: "Show its workflow", hidden: !boards.some((b) => b.id === p.from), onSelect: () => { location.hash = `#/workflows/${encodeURIComponent(p.from)}` } },
    { label: "Find similar", hidden: inReview, onSelect: () => runSearch(clean(p.title)) },
    "-",
    { label: "Clear from the board", icon: "archive", hidden: demo || inReview || cleared(p) || ["working", "queued"].includes(p.status), onSelect: () => clearProjects([p]) },
    { label: "Put back on the board", icon: "undo", hidden: demo || inReview || !cleared(p), onSelect: () => clearProjects([p], false) },
    { label: "Delete…", danger: true, hidden: demo, onSelect: () => remove(p) },
  ]
}

/* ---------- a card opened (a move is the Kanban's: board.tsx, onBoardView) ---------- */

function wireCards() {
  root.addEventListener("click", (e) => { const c = e.target.closest(".pj-card"); if (c) open(c.dataset.id, c) })
  root.addEventListener("keydown", (e) => { const c = e.target.closest(".pj-card"); if (c && e.key === "Enter") { e.preventDefault(); open(c.dataset.id, c) } })
}

/* ---------- search: words at once, meaning a moment later ---------- */

function textOf(p) { return [p.title, STATUS[p.status], p.waiting?.step, p.waiting?.summary, p.input, p.error].join(" ").toLowerCase() }
function wordMatch(q) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean), m = new Map()
  for (const p of projects) { const t = textOf(p); if (w.every((x) => t.includes(x))) m.set(p.id, 1 + (clean(p.title).toLowerCase().includes(w[0]) ? 1 : 0)) }
  return m
}

export default {
  title: "Projects",
  placeholder: "Search projects",
  actions: () => [],
  mount(el, arg) {
    root = el
    if (!document.querySelector('link[href="/vendor/ai/ai.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/vendor/ai/ai.css" }))
    boardView().catch(() => {})
    el.innerHTML = BL.wrapHtml(`<div class="board"><div class="kb-view"></div></div>`)
    root = el.querySelector(".board")
    matches = null
    want = arg
    wireCards()
    root.addEventListener("click", (e) => { if (e.target.closest("[data-new]")) newOnBoard() })
    // what's known is on screen at once (and a project named in the address opens from it); the read then mends it
    if (drawKnown() && want) { const a = want; want = null; open(a) }
    load()
  },
  unmount() { opening++; want = null; loadSeq++; closeReview({ quiet: true }); ghostFit?.disconnect(); ghostFit = null; const v = viewEl(); if (v && BV) BV.unmount(v); root = null; matches = null },
  open(arg) { if (arg) open(arg); else closeReview() },
  /** a project opened while another page is the one shown (app.js route): its review covers that page */
  over(arg) {
    if (dataWs !== state.ws || partial) { projects = []; const j = ST.cached(projectKey(testing())), c = B.known(), w = V.known(); if (j && c && w) take(j, c, w) }
    open(arg)
    // what's known may be old: read again behind it (the review hears of a new state through render)
    if (ST.age("projects") > 5000) load()
  },
  /** the address moved off it */
  closeOver() { opening++; want = null; if (!root) closeReview({ quiet: true }) },
  reviewOpen: () => !!reviewing(),
  /** something of this workspace's is running where it can be seen: the board, or the project that's open */
  busy: () => dataWs === state.ws && (root ? projects.some((p) => p.status === "working" || p.status === "queued") : ["working", "queued"].includes(projects.find((p) => p.id === reviewing())?.status)),
  refresh: (o) => load(o),
  search(q, meta) {
    clearTimeout(timer)
    if (!q) { seq++; matches = null; render(); return }
    matches = wordMatch(q)
    meta("Searching", true)
    render()
    const mine = ++seq
    timer = setTimeout(async () => {
      try {
        const r = await api(`/v1/search?scope=projects&q=${encodeURIComponent(q)}`)
        if (mine !== seq) return
        const byWords = wordMatch(q), m = new Map()
        for (const h of r.data) if (h.match || byWords.has(h.id)) m.set(h.id, h.score + (byWords.has(h.id) ? 0.05 : 0))
        matches = m
        meta(m.size ? `${m.size} found` : "Nothing found")
        render()
      } catch { if (mine === seq) meta(matches.size ? `${matches.size} by words` : "Nothing found") }
    }, 220)
  },
  menu(t) {
    if (t.closest(".rv")) return reviewMenu(t)
    if (t.closest("#board-pick")) return boardMenu()
    const c = t.closest(".pj-card"); const p = c && projects.find((x) => x.id === c.dataset.id)
    if (p) return projectItems(p)
    const col = t.closest("[data-col]")
    return col ? columnItems(col.dataset.col) : null
  },
}
