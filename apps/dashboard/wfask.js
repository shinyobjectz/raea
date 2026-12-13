// A workflow changed by asking (11-25, Shane): a bar floating at the bottom of a workflow's page, looking at it or
// editing it. The person says what they want; the agent changes the workflow and says what it did, and the person
// keeps it (Approve), takes it back (Revert) or asks for more. When what was asked can go more than one way the
// agent asks first, as a short form of choices. A new workflow starts here too: with no steps yet the bar asks what
// the workflow should do, so nobody builds one from an empty page.
//   show({ el, id, name, empty, dirty(), reload() })   draws the bar for the workflow on the page `el`
//   hide()                                             takes it away (the page closed, or an old version is shown)
// The agent's answer is POST /v1/triggers/ID/revise (src/harness/workflow-revise.ts): a patch, checked as a save is
// and not saved. This file saves it, as the workflow's next version with what was asked as its note, so Revert is the
// version before it restored. What was said stays with the workflow while the dashboard is open.
import { esc, api } from "/app.js"
import { toast, icon } from "/ui.js"
import { refused } from "/plan.js"

/** per workflow: { talk: [{role, text}], questions, say, pending: {before, changed}, busy, draft, picks } */
const KEPT = new Map()
let B = null // the bar on the page: { el, o, off }

const stateOf = (id) => KEPT.get(id) ?? (KEPT.set(id, { talk: [], questions: null, say: "", pending: null, busy: false, draft: "", picks: {} }), KEPT.get(id))
const WORDS = { name: "its name", note: "what projects are told", input: "the questions", steps: "the steps", deliver: "where it's delivered", at_once: "how many run at once", voice: "talking the brief through" }
const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`)

export function hide() {
  B?.off()
  B?.el.remove()
  B = null
}

export function show(o) {
  if (B && B.o.id === o.id && B.el.isConnected) { B.o = o; draw(); return }
  hide()
  style()
  const el = document.createElement("section")
  el.className = "wfa"
  el.setAttribute("aria-label", "Ask for a change to this workflow")
  document.body.append(el)
  // centred under the page it belongs to, whatever the rail takes
  const place = () => { const r = o.el.getBoundingClientRect(); el.style.left = `${r.left + r.width / 2}px`; el.style.maxWidth = `${Math.max(280, Math.min(680, r.width - 32))}px` }
  const ro = new ResizeObserver(place)
  ro.observe(o.el)
  addEventListener("resize", place)
  // it belongs to the workflow's page alone: when that page is no longer what its element shows (a project opened
  // while the page was still loading, 12-01: the bar sat over a project's own note box), it goes
  const gone = () => { if (B?.el === el && (!o.el.isConnected || !o.el.querySelector(".wfp"))) hide() }
  const mo = new MutationObserver(gone)
  mo.observe(o.el, { childList: true })
  addEventListener("hashchange", gone)
  B = { el, o, off: () => { ro.disconnect(); mo.disconnect(); removeEventListener("resize", place); removeEventListener("hashchange", gone) } }
  place()
  draw()
}

function draw() {
  if (!B) return
  const { el, o } = B
  const s = stateOf(o.id)
  const q = s.questions
  const head = s.busy
    ? `<p class="wfa-say"><i class="wfa-dot"></i>${q ? "Reading your answers…" : "Changing the workflow…"}</p>`
    : q
      ? `<p class="wfa-say">${esc(s.say)}</p><div class="wfa-qs">${q.map((x) => `<fieldset class="wfa-q" data-q="${esc(x.id)}"><legend>${esc(x.label)}${x.multi ? ` <small>Pick any</small>` : ""}</legend><div class="wfa-opts">${x.options.map((opt) => `<button type="button" class="wfa-opt" data-opt="${esc(opt)}" aria-pressed="${[].concat(s.picks[x.id] ?? []).includes(opt)}">${esc(opt)}</button>`).join("")}</div></fieldset>`).join("")}</div>
         <div class="wfa-acts"><button type="button" class="wfa-btn solid" id="wfa-answer" ${q.every((x) => [].concat(s.picks[x.id] ?? []).length) ? "" : "disabled"}>Send answers</button><button type="button" class="wfa-btn" id="wfa-skip">Never mind</button></div>`
      : s.pending
        ? `<p class="wfa-say">${esc(s.say)}</p><div class="wfa-acts"><span class="wfa-what">Changed ${esc(list(s.pending.changed.map((k) => WORDS[k] ?? k)))}</span><span class="wfa-grow"></span><button type="button" class="wfa-btn" id="wfa-revert" title="The workflow goes back to how it was before this change">Revert</button><button type="button" class="wfa-btn solid" id="wfa-approve" title="Keep the change">Approve</button></div>`
        : s.say
          ? `<p class="wfa-say">${esc(s.say)}</p>`
          : ""
  const hint = q ? "Or say it in your own words" : s.pending ? "Ask for more changes" : o.empty ? "Describe the workflow you want: what it makes, who checks it, where it goes" : "Ask for a change to this workflow"
  el.innerHTML = `${head ? `<div class="wfa-head">${head}</div>` : ""}
    <form class="wfa-row" id="wfa-form"><textarea id="wfa-text" rows="1" placeholder="${esc(hint)}" aria-label="${esc(hint)}" ${s.busy ? "disabled" : ""}>${esc(s.draft)}</textarea>
      <button class="wfa-send" id="wfa-send" type="submit" aria-label="Send" title="Send (Enter)" ${s.busy ? "disabled" : ""}>${icon("send", 15)}</button></form>`
  const text = el.querySelector("#wfa-text")
  const fit = () => { text.style.height = "auto"; text.style.height = `${Math.min(140, text.scrollHeight)}px` }
  fit()
  text.addEventListener("input", () => { s.draft = text.value; fit() })
  text.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(text.value) } })
  el.querySelector("#wfa-form").addEventListener("submit", (e) => { e.preventDefault(); send(text.value) })
  el.querySelectorAll(".wfa-opt").forEach((b) => b.addEventListener("click", () => {
    const x = q.find((y) => y.id === b.closest("[data-q]").dataset.q), opt = b.dataset.opt
    const had = [].concat(s.picks[x.id] ?? [])
    s.picks[x.id] = x.multi ? (had.includes(opt) ? had.filter((v) => v !== opt) : [...had, opt]) : opt
    draw()
  }))
  el.querySelector("#wfa-answer")?.addEventListener("click", () => send("", true))
  el.querySelector("#wfa-skip")?.addEventListener("click", () => { s.questions = null; s.say = ""; s.picks = {}; draw() })
  el.querySelector("#wfa-approve")?.addEventListener("click", () => { s.pending = null; s.say = ""; toast("Kept"); draw() })
  el.querySelector("#wfa-revert")?.addEventListener("click", revert)
}

/** what the person typed, or their answers to the agent's questions, sent; a change is saved as the next version */
async function send(typed, answering = false) {
  if (!B) return
  const o = B.o, s = stateOf(o.id)
  const ask = String(typed ?? "").trim()
  if (s.busy || (!ask && !answering)) return
  // the page's own edits not saved yet would be lost under the agent's: said, not done
  if (o.dirty?.()) return void toast("Save or discard your edits first, then ask")
  const q = s.questions
  // answers go by the question's own words, so the agent reads them without its ids
  const answers = answering && q ? Object.fromEntries(q.map((x) => [x.label, s.picks[x.id]]).filter(([, v]) => [].concat(v ?? []).length)) : {}
  const history = s.talk.slice(-12)
  if (ask) s.talk.push({ role: "you", text: ask })
  else if (answering) s.talk.push({ role: "you", text: Object.entries(answers).map(([k, v]) => `${k} ${[].concat(v).join(", ")}`).join("; ") })
  s.busy = true
  s.draft = ""
  draw()
  let r
  try {
    r = await api(`/v1/triggers/${encodeURIComponent(o.id)}/revise`, { method: "POST", body: JSON.stringify({ ask, history, answers }) })
  } catch (e) {
    s.busy = false
    s.talk.pop()
    s.draft = ask
    draw()
    return void refused(e, "workflow", "ask for that")
  }
  s.talk.push({ role: "agent", text: r.say })
  s.say = r.say
  if (r.kind === "questions") {
    s.busy = false
    s.questions = r.questions
    s.picks = {}
    return void draw()
  }
  s.questions = null
  s.picks = {}
  try {
    const saved = await api(`/v1/triggers/${encodeURIComponent(o.id)}`, { method: "PATCH", body: JSON.stringify({ ...r.patch, version_note: `Asked: ${(ask || "answered its questions").slice(0, 160)}` }) })
    // the first change since it was last approved is what Revert goes back to; more changes keep that same point
    s.pending = { before: s.pending?.before ?? (saved.version ? saved.version - 1 : null), changed: [...new Set([...(s.pending?.changed ?? []), ...r.changed])] }
  } catch (e) {
    s.say = `I couldn't save that change: ${e.message}`
  }
  s.busy = false
  draw()
  await o.reload?.()
}

async function revert() {
  if (!B) return
  const o = B.o, s = stateOf(o.id)
  if (!s.pending || s.busy) return
  if (!s.pending.before) return void toast("There's no earlier version to go back to: undo it by hand, or ask")
  s.busy = true
  draw()
  try {
    await api(`/v1/triggers/${encodeURIComponent(o.id)}/versions/${s.pending.before}/restore`, { method: "POST", body: "{}" })
    s.talk.push({ role: "you", text: "I reverted that change." })
    s.pending = null
    s.say = "Reverted: the workflow is as it was."
  } catch (e) {
    toast(`Couldn't revert: ${e.message}`)
  }
  s.busy = false
  draw()
  await o.reload?.()
}

let styled = false
function style() {
  if (styled) return
  styled = true
  const c = document.createElement("style")
  c.textContent = `
.wfa { position: fixed; bottom: 18px; transform: translateX(-50%); width: calc(100% - 32px); z-index: 40; display: grid; gap: 0; background: var(--bg); color: var(--ink); border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 1px 2px rgba(0,0,0,.06), 0 14px 34px -14px rgba(0,0,0,.28); font-size: 14px; }
.wfa-head { padding: 12px 14px 4px; display: grid; gap: 10px; max-height: 46vh; overflow-y: auto; }
.wfa-say { margin: 0; line-height: 1.45; display: flex; gap: 8px; align-items: baseline; }
.wfa-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: wfa-pulse 1.1s ease-in-out infinite; align-self: center; }
@keyframes wfa-pulse { 50% { opacity: .25; } }
.wfa-qs { display: grid; gap: 12px; }
.wfa-q { border: 0; margin: 0; padding: 0; min-width: 0; }
.wfa-q legend { padding: 0; margin-bottom: 6px; font-weight: 600; font-size: 13.5px; }
.wfa-q legend small { font-weight: 400; color: var(--ink-2); margin-left: 4px; }
.wfa-opts { display: flex; flex-wrap: wrap; gap: 6px; }
.wfa-opt { font: inherit; font-size: 13.5px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink); cursor: pointer; text-align: left; }
.wfa-opt[aria-pressed="true"] { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
.wfa-acts { display: flex; align-items: center; gap: 8px; }
.wfa-what { font-size: 13px; color: var(--ink-2); }
.wfa-grow { flex: 1; }
.wfa-btn { font: inherit; font-size: 13.5px; font-weight: 600; height: 32px; padding: 0 14px; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); cursor: pointer; }
.wfa-btn.solid { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.wfa-btn[disabled] { opacity: .4; cursor: default; }
.wfa-row { display: flex; align-items: flex-end; gap: 8px; padding: 8px 8px 8px 14px; margin: 0; }
.wfa-row textarea { flex: 1; min-width: 0; resize: none; border: 0; outline: 0; background: none; color: var(--ink); font: inherit; line-height: 1.45; padding: 7px 0; max-height: 140px; }
.wfa-row textarea::placeholder { color: var(--ink-3, var(--ink-2)); }
.wfa-send { flex: none; width: 34px; height: 34px; border-radius: 10px; border: 0; background: var(--ink); color: var(--bg); display: grid; place-items: center; cursor: pointer; }
.wfa-send[disabled] { opacity: .35; cursor: default; }
.wfp { padding-bottom: 150px !important; }
@media (prefers-reduced-motion: reduce) { .wfa-dot { animation: none; } }
`
  document.head.append(c)
}
