// What Ideate's agent is doing, shown the way a chat shows tool calls (Shane 11-24: "custom components for toolcalls
// that stack like they do in the chat UI when tool calls are made in a row"), and the cards it asks with.
//   const st = toolStack(el)   st.start(id, name, args)   st.done(id, note)   st.fail(id, note)   st.turn()   st.clear()
//     Calls in one turn stack: the newest in front, the ones before it peeking out above, a count on the front one.
//     A tap opens them all as a list. A new turn clears the last one's once it starts calling again.
//   askCard(layer, ask) -> { done: Promise<boolean>, close }
//     make_media and pull_data: what it would do and its price, "Not now" or the yes; connect_app: a Connect button
//     that opens the app's sign-in in a new tab (the tap itself opens it, so no popup blocker stops it).
import { esc } from "/app.js"
import { icon } from "/ui.js"

/** each tool as it runs and once it's done ({q} is its query, when it has one) */
const LABELS = {
  search_workspace: ["Searching the workspace", "Searched the workspace", "search"],
  open_client: ["Opening the client", "Opened the client", "briefcase"],
  open_project: ["Opening the project", "Opened the project", "layers"],
  list_projects: ["Listing projects", "Listed projects", "layers"],
  browse_library: ["Browsing the library", "Browsed the library", "folder"],
  add_reference: ["Adding a reference", "Added a reference", "plus"],
  past_sessions: ["Looking back", "Looked back", "clock"],
  open_past_session: ["Reading a past session", "Read a past session", "clock"],
  connected_find: ["Looking in connected apps", "Looked in connected apps", "link"],
  connected_read: ["Reading a connected app", "Read a connected app", "link"],
  agent_tools: ["Checking the agents", "Checked the agents", "bot"],
  find_tools: ["Searching the tool market", "Searched the tool market", "sparkles"],
  inspect_data: ["Checking a data source", "Checked a data source", "gauge"],
  make_media: ["Pricing it", "Priced it", "sparkles"],
  pull_data: ["Pricing the data", "Priced the data", "gauge"],
  connect_app: ["Setting up a connection", "Connection ready", "link"],
  find_examples: ["Finding examples", "Found examples", "eye"],
  look_at: ["Looking at it", "Looked at it", "eye"],
  research: ["Researching", "Researched", "search"],
  social: ["Pulling their posts", "Started on their posts", "gauge"],
  comments: ["Reading the comments", "Started on the comments", "gauge"],
  tasks: ["Checking background work", "Checked background work", "clock"],
  cancel_task: ["Stopping a task", "Stopped a task", "clock"],
  read_page: ["Reading the page", "Read the page", "file"],
  deep_research: ["Starting research", "Research started", "search"],
  new_client: ["Setting up a client", "Client card ready", "briefcase"],
  watch: ["Starting to watch", "Watching in the background", "eye"],
  check: ["Checking what's in it", "Checked what's in it", "eye"],
  platform_specs: ["Checking the specs", "Checked the specs", "file"],
  save_rule: ["Writing the rule", "Rule card ready", "briefcase"],
  upload: ["Taking it in", "Took it in", "file"],
  run_ask: ["Making it", "Made it", "sparkles"],
  run_data: ["Pulling the data", "Pulled the data", "gauge"],
}
const ico = (n) => {
  try {
    return icon(n, 14) || icon("sparkles", 14)
  } catch {
    return ""
  }
}

export function toolStack(el) {
  /** this turn's calls, oldest first */
  let calls = []
  let fresh = true
  function draw() {
    const n = calls.length
    el.classList.toggle("on", n > 0)
    el.classList.toggle("many", n > 1)
    el.innerHTML = calls.map((c, i) => {
      const depth = n - 1 - i
      const [doing, did, ic] = LABELS[c.name] ?? ["Working", "Done", "sparkles"]
      const text = c.state === "run" ? doing : c.note || did
      const q = c.q && c.state === "run" ? ` <i>${esc(c.q)}</i>` : ""
      return `<div class="vt" data-state="${c.state}" data-depth="${Math.min(depth, 3)}" style="--d:${depth}">
        <span class="vt-ic">${ico(ic)}</span><span class="vt-t">${esc(text)}${q}</span>
        ${depth === 0 && n > 1 ? `<span class="vt-n">${n} steps</span>` : ""}<span class="vt-st" aria-hidden="true"></span></div>`
    }).join("")
  }
  el.onclick = () => {
    if (calls.length > 1) el.classList.toggle("open")
  }
  return {
    start(id, name, args = {}) {
      // the first call of a turn starts a new stack
      if (fresh) { calls = []; el.classList.remove("open"); fresh = false }
      const q = String(args.query ?? args.question ?? args.handle ?? args.app ?? args.client ?? args.agent ?? args.platform ?? args.title ?? "").trim().slice(0, 48)
      calls = [...calls.filter((c) => c.id !== id), { id, name, state: "run", q, note: "" }].slice(-8)
      draw()
    },
    done(id, note = "") {
      const c = calls.find((x) => x.id === id)
      if (!c) return
      c.state = "done"
      c.note = note
      draw()
    },
    fail(id, note = "") {
      const c = calls.find((x) => x.id === id)
      if (!c) return
      c.state = "fail"
      c.note = note
      draw()
    },
    /** a turn began: its first call replaces the last turn's stack */
    turn() { fresh = true },
    clear() { calls = []; draw() },
    get size() { return calls.length },
  }
}

export function askCard(layer, ask) {
  const el = document.createElement("div")
  el.className = "ch vb-ask"
  const connect = ask.kind === "connect"
  const yes = connect ? `Open the sign-in` : ask.kind === "data" ? "Run it" : ask.kind === "client" ? "Add client" : ask.kind === "rule" ? "Keep it" : "Make it"
  const free = ask.kind === "client" || ask.kind === "rule"
  el.innerHTML = `
    <div class="ch-q"><b>${esc(ask.title)}</b><button type="button" class="ch-x" aria-label="Not now">${ico("close")}</button></div>
    ${ask.price && !free ? `<p class="vb-ask-price">${esc(ask.price)}<span>charged to the workspace</span></p>` : ""}
    ${ask.kind === "client" ? `<p class="vb-ask-price"><span>${esc(ask.price || "Added to the workspace's clients")}</span></p>` : ""}
    ${ask.kind === "rule" ? `<p class="vb-ask-price">${esc(ask.price)}<span>held to on every later project for them</span></p>` : ""}
    ${connect ? `<p class="vb-ask-price"><span>Signs in on their page, in a new tab. Nothing is posted.</span></p>` : ""}
    <div class="vb-ask-go"><button type="button" class="vb-ask-no">Not now</button>
    ${connect ? `<a class="vb-ask-yes" href="${esc(ask.url ?? "#")}" target="_blank" rel="noopener">${yes}</a>` : `<button type="button" class="vb-ask-yes">${yes}</button>`}</div>`
  layer.append(el)
  let settle
  const done = new Promise((r) => (settle = r))
  const close = (v = false) => {
    if (el.classList.contains("out")) return
    settle(v)
    el.classList.add("out")
    setTimeout(() => el.remove(), 220)
  }
  el.querySelector(".ch-x").onclick = () => close(false)
  el.querySelector(".vb-ask-no").onclick = () => close(false)
  el.querySelector(".vb-ask-yes").addEventListener("click", () => close(true))
  return { el, done, close, answer: (t) => (/^(yes|yeah|yep|sure|ok(ay)?|do it|go( ahead)?|make it|run it|keep it|add (it|them))\b/i.test(t.trim()) && !connect ? (close(true), true) : /^(no|nope|not now|skip)\b/i.test(t.trim()) ? (close(false), true) : false) }
}
