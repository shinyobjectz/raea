// A workflow's notes, under How it's worked on its page (wfpage.js): each person's note on one of
// its runs, kept on that run, split by raea cloud into pieces, each with its one owner (capability, check, strategy,
// function or taste), the step it blames and the draft it made. A note's draft (its strategy and taste) is replayed on
// saved briefs of the workflow, each run to its person stop and never delivered, and set beside the live runs of the
// same briefs: raea check at the stop, the run audit, cost and time. Make live saves it as the workflow's next version
// (and the client's rules), only once a replay reached its stop. A check's, a capability's or a function's draft row is
// kept by raea cloud, open until a person or an agent writes it where it goes with its probe (GET /v1/notes/drafts) and
// marks it promoted here, with what it became.
// The API: GET /v1/notes?workflow=, POST /v1/notes/:id/route, …/replay {n}, …/live, …/promote {kind, i, as}
// (raea cloud's notes.ts).
import { esc, api, ago } from "/app.js"
import { STATUS } from "/base.js"
import { toast, ask, icon, copy } from "/ui.js"

const OWNER = {
  capability: ["Capability", "raea can't do it yet: a code change"],
  check: ["Check", "raea check let it pass: a check that fails it"],
  strategy: ["Strategy", "how the agent is told to work: a draft of this workflow's method"],
  function: ["Function", "a one-shot model call answered wrong: a row for its eval set"],
  taste: ["Taste", "the client's own: a draft rule"],
}
const WHERE = { decision: "at its stop", comment: "on the review page", working: "while it worked" }
const money = (n) => (n === null || n === undefined ? "–" : `$${n.toFixed(2)}`)
const count = (e, w) => (e === null || e === undefined ? "no check yet" : `${e} error${e === 1 ? "" : "s"} · ${w ?? 0} warning${w === 1 ? "" : "s"}`)

function pieceHtml(i) {
  const [name, hint] = OWNER[i.owner] ?? [i.owner, ""]
  return `<li class="wfn-piece"><span class="wfn-owner wfn-${esc(i.owner)}" title="${esc(hint)}">${esc(name)}</span>
    <div><q>${esc(i.quote)}</q><p>${esc(i.change)}</p>${i.words ? `<p class="wfn-words">“${esc(i.words)}”</p>` : ""}<small>${esc(i.target)}${i.step ? ` · blames “${esc(i.step)}”` : ""}</small></div></li>`
}

function draftsHtml(n) {
  const d = n.drafts
  if (!d) return ""
  const out = []
  if (d.strategy) out.push("error" in d.strategy
    ? `<div class="wfn-draft"><b>Strategy draft</b><p class="wfn-quiet">Couldn't be written: ${esc(d.strategy.error)}</p></div>`
    : `<div class="wfn-draft"><b>Strategy draft</b> <small>over version ${esc(d.strategy.over ?? "–")}, changes ${esc(d.strategy.parts.join(", ") || "nothing")}</small><p>${esc(d.strategy.say)}</p>
        <details><summary>Its words</summary>${Object.entries({ ...(d.strategy.method.text !== undefined ? { text: d.strategy.method.text } : {}), ...(d.strategy.method.strategy ?? {}) }).map(([k, v]) => `<h4>${esc(k)}</h4><pre>${esc(v ?? "(raea's)")}</pre>`).join("")}</details></div>`)
  if (d.taste) out.push(`<div class="wfn-draft"><b>Taste draft</b> <small>the client's rules</small><ul>${d.taste.rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>`)
  // a draft row: open (copy it, then mark it promoted with what it became) or promoted
  const row = (kind, i, text, x) => x.promoted
    ? `<span class="wfn-live">${icon("check", 13)}Promoted as ${esc(x.promoted.as)} · ${esc(ago(x.promoted.at))}</span>`
    : `<button class="wfn-copy" data-copy="${esc(text)}">${icon("link", 12)}Copy the row</button><button class="wfn-copy" data-act="promote" data-id="${esc(n.id)}" data-kind="${kind}" data-i="${i}">Promoted…</button>`
  ;(d.function ?? []).forEach((f, i) => out.push(`<div class="wfn-draft"><b>${esc(f.fn)}</b> <small>a row for its failures (tuned offline)</small> ${row("function", i, JSON.stringify(f.row), f)}</div>`))
  ;(d.register ?? []).forEach((r, i) => out.push(`<div class="wfn-draft"><b>${esc(OWNER[r.owner][0])}</b> <small>a register row, open until it's written with its probe</small><p>${esc(r.what)}</p>${row("register", i, r.row, r)}</div>`))
  return out.join("")
}

function sideCell(s) {
  if (!s) return `<td class="wfn-quiet">not yet</td>`
  return `<td><a href="#/projects/${esc(s.project)}">${esc(STATUS[s.status] ?? s.status)}</a><small>${esc(count(s.errors, s.warnings))}${s.failed.length ? ` · ${s.failed.length} audit fail${s.failed.length === 1 ? "" : "s"}` : ""}</small><small>${money(s.usd)}${s.api_usd !== null ? ` (API ${money(s.api_usd)})` : ""}${s.spent_usd ? ` + tools ${money(s.spent_usd)}` : ""}${s.minutes !== null ? ` · ${s.minutes} min` : ""}</small>${s.review_url ? `<a class="wfn-rv" href="${esc(s.review_url)}" target="_blank" rel="noopener">Review</a>` : ""}</td>`
}
function totalCell(t) {
  return `<td><b>${t.at_stop} of ${t.runs} at the stop</b><small>${esc(count(t.errors, t.warnings))}${t.failed ? ` · ${t.failed} audit fails` : ""}</small><small>${money(t.usd)}${t.api_usd !== null ? ` (API ${money(t.api_usd)})` : ""}</small></td>`
}
function compareHtml(n) {
  if (!n.replays.length) return ""
  const rows = n.compared.map((r) => `<tr><th>${esc(r.live.title)}</th>${sideCell(r.live)}${sideCell(r.draft)}</tr>`).join("")
  return `<table class="wfn-cmp"><thead><tr><th>Saved brief</th><th>Live</th><th>Draft (replay)</th></tr></thead><tbody>${rows}${n.totals ? `<tr class="wfn-tot"><th>All</th>${totalCell(n.totals.live)}${totalCell(n.totals.draft)}</tr>` : ""}</tbody></table>`
}

// an offline eval's scores of the run's pieces (posted from raea's tools/evals), read-only: each piece, the answer of
// each model the eval asked to each rubric item (dead_air is raea check's), and the one change it would make
const ANSWER = { yes: "wfn-yes", no: "wfn-no", "n/a": "wfn-na" }
function scoresHtml(n) {
  if (!n.scores?.length) return ""
  const rows = n.scores.map((s) => `<tr><th>${esc(s.piece)}<small>${esc(s.by)}</small></th><td>${Object.entries(s.items).map(([k, x]) => `<span class="wfn-score ${ANSWER[x.answer] ?? ""}" title="${esc(x.reason)}">${esc(k)} ${esc(x.answer)}</span>`).join("")}${s.worst ? `<small>${esc(s.worst)}</small>` : ""}</td></tr>`).join("")
  return `<details class="wfn-scores"><summary>The eval's scores of its pieces</summary><table class="wfn-cmp"><tbody>${rows}</tbody></table></details>`
}

function noteHtml(n) {
  const d = n.drafts
  const canDraft = !!(d && ((d.strategy && !("error" in d.strategy)) || d.taste))
  const atStop = n.compared.some((r) => r.draft?.status === "needs_you")
  const acts = n.live
    ? `<span class="wfn-live">${icon("check", 13)}Live${n.live.version ? ` as version ${esc(n.live.version)}` : ""}${n.live.rules ? `, ${n.live.rules} rule${n.live.rules === 1 ? "" : "s"}` : ""} · ${esc(ago(n.live.at))}</span>`
    : canDraft
      ? `<button class="ghost" data-act="replay" data-id="${esc(n.id)}">${n.replays.length ? "Replay on more" : "Replay on 2 saved briefs"}</button><button class="primary" data-act="live" data-id="${esc(n.id)}" ${atStop ? "" : `disabled title="Once a replay reaches its stop"`}>Make live</button>`
      : ""
  return `<article class="wfn-note">
    <header><q>${esc(n.text.length > 400 ? `${n.text.slice(0, 398)}…` : n.text)}</q>
      <small>${esc(n.by)} · ${esc(WHERE[n.source] ?? n.source)}${n.step ? ` “${esc(n.step)}”` : ""} · <a href="#/projects/${esc(n.project)}">its project</a> · ${esc(ago(n.at))}</small></header>
    ${n.route ? `<ol class="wfn-pieces">${n.route.items.map(pieceHtml).join("") || `<li class="wfn-quiet">Nothing to change in it.</li>`}</ol>` : `<p class="wfn-quiet">Not routed yet. <button class="wfn-copy" data-act="route" data-id="${esc(n.id)}">Route it</button></p>`}
    ${draftsHtml(n)}${compareHtml(n)}${scoresHtml(n)}
    ${acts ? `<div class="wfn-acts">${acts}</div>` : ""}</article>`
}

/** draws a workflow's notes into `el`, and draws them again after each action */
export async function workflowNotes(el, workflow) {
  css()
  const draw = async () => {
    let notes
    try { notes = (await api(`/v1/notes?workflow=${encodeURIComponent(workflow)}&limit=20`)).data ?? [] } catch (e) { el.innerHTML = `<p class="wfn-quiet">Couldn't read its notes: ${esc(e.message)}</p>`; return }
    el.innerHTML = notes.length ? notes.map(noteHtml).join("") : `<p class="wfn-quiet">A note on one of its runs (a change asked at a stop, a comment on the review page) is kept here, routed to what should change.</p>`
    el.querySelectorAll("[data-copy]").forEach((x) => x.addEventListener("click", () => copy(x.dataset.copy, "Row copied")))
    el.querySelectorAll("[data-act]").forEach((x) => x.addEventListener("click", () => (x.dataset.act === "promote" ? promote(x) : act(x.dataset.act, x.dataset.id, x))))
  }
  const act = async (what, id, btn) => {
    if (what === "replay" && !(await ask({ title: "Replay its draft?", body: "Two of this workflow's saved briefs run again with the draft, each to its person stop. No one is told and nothing is delivered. Each costs what a run costs.", ok: "Replay" }))) return
    if (what === "live" && !(await ask({ title: "Make its draft live?", body: "Its strategy becomes this workflow's next version and its rules the client's. Every new project is worked by it.", ok: "Make live" }))) return
    btn.disabled = true
    try {
      const at = encodeURIComponent(id)
      if (what === "replay") await api(`/v1/notes/${at}/replay`, { method: "POST", body: JSON.stringify({ n: 2 }) })
      else if (what === "live") await api(`/v1/notes/${at}/live`, { method: "POST", body: "{}" })
      else await api(`/v1/notes/${at}/route`, { method: "POST", body: "{}" })
      toast(what === "replay" ? "Replaying on saved briefs" : what === "live" ? "It's live" : "Routed")
    } catch (e) { toast(`Couldn't: ${e.message}`) }
    await draw()
  }
  // a draft row written where it goes (a register row with its probe, a failures row), marked with what it became
  const promote = async (btn) => {
    const register = btn.dataset.kind === "register"
    const as = await ask({ title: "Promoted as?", body: register ? "The row's id in docs/system/broken.tsv, once it's there with its probe." : "Where the row went: the function's failures.jsonl, its commit or its pull request.", input: "line", placeholder: register ? "B140" : "zoo/fns/…/failures.jsonl", ok: "Mark promoted" })
    if (!as) return
    try {
      await api(`/v1/notes/${encodeURIComponent(btn.dataset.id)}/promote`, { method: "POST", body: JSON.stringify({ kind: btn.dataset.kind, i: Number(btn.dataset.i), as }) })
      toast("Marked promoted")
    } catch (e) { toast(`Couldn't: ${e.message}`) }
    await draw()
  }
  await draw()
}

let styled = false
function css() {
  if (styled) return
  styled = true
  const s = document.createElement("style")
  s.textContent = `
.wfn-note { border-top: 1px solid var(--line); padding: 12px 0; display: flex; flex-direction: column; gap: 8px; }
.wfn-note:first-child { border-top: 0; padding-top: 0; }
.wfn-note header { display: flex; flex-direction: column; gap: 3px; }
.wfn-note q { font-size: 13.5px; color: var(--ink); }
.wfn-note small { color: var(--ink-3); font-size: 12px; }
.wfn-quiet { color: var(--ink-3) !important; font-size: 12.5px; }
.wfn-pieces { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.wfn-piece { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 10px; align-items: start; padding: 8px 10px; border-radius: 9px; background: var(--col); }
.wfn-piece q { font-size: 12.5px; color: var(--ink-2); }
.wfn-piece p { margin: 2px 0; font-size: 13px; } .wfn-words { color: var(--ink-2); font-style: italic; }
.wfn-owner { font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--card); border: 1px solid var(--line); text-align: center; }
.wfn-strategy { color: var(--accent-ink); }
.wfn-check, .wfn-capability { color: var(--ink); }
.wfn-taste { color: var(--ok); }
.wfn-draft { font-size: 13px; padding: 8px 10px; border: 1px dashed var(--line); border-radius: 9px; }
.wfn-draft p { margin: 4px 0; }
.wfn-draft ul { margin: 4px 0; padding-left: 18px; }
.wfn-draft pre { white-space: pre-wrap; font-size: 12px; max-height: 220px; overflow: auto; background: var(--col); padding: 8px; border-radius: 7px; }
.wfn-draft h4 { margin: 8px 0 4px; font-size: 12px; }
.wfn-copy { display: inline-flex; align-items: center; gap: 5px; border: 0; background: var(--col); border-radius: 7px; padding: 3px 8px; font: inherit; font-size: 12px; color: var(--ink-2); }
.wfn-cmp { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.wfn-cmp th, .wfn-cmp td { text-align: left; vertical-align: top; padding: 6px 8px; border-top: 1px solid var(--line); }
.wfn-cmp thead th { color: var(--ink-3); font-weight: 500; border-top: 0; }
.wfn-cmp td small { display: block; }
.wfn-cmp .wfn-tot th, .wfn-cmp .wfn-tot td { background: var(--col); }
.wfn-rv { font-size: 12px; }
.wfn-acts { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.wfn-live { display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; color: var(--ok); }
.wfn-scores summary { font-size: 12.5px; color: var(--ink-2); cursor: pointer; }
.wfn-cmp th small { display: block; color: var(--ink-3); font-weight: 400; }
.wfn-score { display: inline-block; margin: 0 4px 4px 0; padding: 1px 7px; border-radius: 999px; font-size: 11.5px; background: var(--col); }
.wfn-yes { color: var(--ok); } .wfn-no { color: var(--bad); font-weight: 600; } .wfn-na { color: var(--ink-3); }
`
  document.head.appendChild(s)
}
