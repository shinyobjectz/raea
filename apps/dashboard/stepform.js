// A review's stop as its workflow step says it (11-21): the checks raea ran on what the agent made (step-checks.ts on
// the stop's report), and, at a person step that asks questions, those questions as a form asks them, above Send edits
// and Approve. The required ones must be answered to approve; the answers go with the decision (POST
// /v1/projects/:id/decide {answers}) and wait in this browser, per project and stop, until they're sent.
//   checksBlock(p)                  the latest report's checks, or ""
//   checkRows(checks)               checks as rows with their marks (the workflow editor's tried checks too)
//   questionsBlock(p, key)          the waiting step's questions, or ""
//   wireQuestions(root, p, key, onChange) -> { answers(), missing(), flag(field), clear() }
import { esc } from "/base.js"
import { glyph } from "/glyphs.js"
import { select } from "/select.js"

const STYLE = `
.rv-checks ul { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
.rv-checks li { display: flex; gap: 10px; align-items: flex-start; padding: 7px 0; font-size: 13.5px; line-height: 1.4; }
.rv-checks li + li { border-top: 1px solid var(--line); }
.rv-checks .ck { flex: none; width: 18px; height: 18px; margin-top: 1px; border-radius: 50%; display: grid; place-items: center; }
.rv-checks .ck.ok { background: var(--col); color: var(--ink-2); }
.rv-checks .ck.bad { background: var(--accent-soft); color: var(--accent-ink); }
.rv-checks .ck.none { background: var(--col); color: var(--ink-3); }
.rv-checks li > span:last-child { min-width: 0; }
.rv-checks small { display: block; font-size: 12px; color: var(--ink-3); overflow-wrap: anywhere; }
.rv-ask { display: flex; flex-direction: column; gap: 14px; }
.rv-ask .rv-h { margin-bottom: -6px; }
.rv-q { display: flex; flex-direction: column; gap: 6px; }
.rv-q > b { font-size: 13.5px; font-weight: 550; color: var(--ink); }
.rv-q > b em { font-style: normal; font-weight: 500; font-size: 12px; color: var(--ink-3); margin-left: 6px; }
.rv-q > small { margin-top: -3px; font-size: 12.5px; color: var(--ink-3); }
.rv-q input, .rv-q textarea { width: 100%; font: inherit; font-size: 13.5px; line-height: 1.45; color: var(--ink); background: var(--card);
  border: 1px solid var(--line); border-radius: 10px; padding: 8px 11px; outline: none; resize: vertical; transition: border-color .15s, box-shadow .2s; }
.rv-q textarea { min-height: 64px; }
.rv-q input:focus, .rv-q textarea:focus { border-color: transparent; box-shadow: 0 0 0 2px var(--brand, #141416), 0 0 0 6px color-mix(in srgb, var(--brand, #141416) 10%, transparent); }
.rv-q .ui-sel { min-height: 38px; border-radius: 10px; font-size: 13.5px; }
.rv-opts { display: flex; flex-wrap: wrap; gap: 6px; }
.rv-opts button { height: 32px; padding: 0 12px; border: 1px solid var(--line); border-radius: 9px; background: var(--card); font: inherit; font-size: 13.5px; font-weight: 500; color: var(--ink-2); transition: border-color .15s, background .15s, color .15s; }
.rv-opts button:hover { border-color: var(--ink-3); color: var(--ink); }
.rv-opts button[aria-checked="true"] { border-color: var(--ink); background: var(--ink); color: #fff; }
.rv-q.want input, .rv-q.want textarea, .rv-q.want .rv-opts button, .rv-q.want .ui-sel { border-color: var(--accent); }
.rv-q.want > b { color: var(--accent-ink); }
`
let styled = false
const style = () => {
  if (styled) return
  styled = true
  const s = document.createElement("style")
  s.textContent = STYLE
  document.head.append(s)
}

/* ---------- what raea checked ---------- */

/** the checks raea ran on what this stop shows (the newest report's), each with what it found */
export function checksBlock(p) {
  const cs = p.reports?.at(-1)?.checks
  if (!cs?.length) return ""
  const ok = cs.filter((c) => c.passed === true).length
  return `<section class="rv-checks"><div class="rv-h">Checked by raea <small>${ok} of ${cs.length} passed</small></div>${checkRows(cs)}</section>`
}

/** checks as rows, each with its mark, how it was checked and what it found ({ text, passed, how, why }, as a stop's
 *  report keeps them); wrapped in .rv-checks by whoever shows them. The workflow editor's Try these checks uses it too. */
export function checkRows(cs) {
  style()
  const mark = (c) => (c.passed === true ? `<span class="ck ok">${glyph("check", 12)}</span>` : c.passed === false ? `<span class="ck bad">${glyph("x", 12)}</span>` : `<span class="ck none" title="Not checked">–</span>`)
  const how = (c) => (c.how === "measured" ? "Measured" : c.how === "asked" ? "Asked clef" : "Not checked")
  return `<ul>${cs.map((c) => `<li>${mark(c)}<span>${esc(c.text)}<small>${esc(how(c))}${c.why ? ` · ${esc(c.why)}` : ""}</small></span></li>`).join("")}</ul>`
}

/* ---------- what the step asks ---------- */

const drafts = (key) => {
  const k = `rv-answers:${key}`
  let data = {}
  try { data = JSON.parse(localStorage.getItem(k) || "{}") || {} } catch {}
  return {
    get: (q) => data[q] ?? "",
    set: (q, v) => { data[q] = v; try { localStorage.setItem(k, JSON.stringify(data)) } catch {} },
    all: () => data,
    clear: () => { data = {}; try { localStorage.removeItem(k) } catch {} },
  }
}
const questionsOf = (p) => (p.status === "needs_you" ? p.waiting?.questions ?? [] : [])
const INPUT = { email: ["email", "name@company.com"], url: ["url", "https://…"], file: ["url", "A link to the file"], date: ["date", ""] }

/** the questions the waiting step asks, as a form asks them; a choice of a few is a row of options, of more a dropdown */
export function questionsBlock(p, key) {
  const qs = questionsOf(p)
  if (!qs.length) return ""
  style()
  const d = drafts(key)
  const field = (q) => {
    const v = d.get(q.key)
    if (q.type === "long" || q.type === "document") return `<textarea data-q="${esc(q.key)}" rows="3" placeholder="${esc(q.hint || "")}">${esc(v)}</textarea>`
    if (q.type === "choice") return q.options.length <= 5 ? `<div class="rv-opts" role="radiogroup" aria-label="${esc(q.label)}" data-q="${esc(q.key)}">${q.options.map((o) => `<button type="button" role="radio" aria-checked="${o === v}" data-v="${esc(o)}">${esc(o)}</button>`).join("")}</div>` : `<div data-q="${esc(q.key)}" data-sel></div>`
    const [type, ph] = INPUT[q.type] ?? ["text", ""]
    return `<input type="${type}" data-q="${esc(q.key)}" value="${esc(v)}" placeholder="${esc(q.hint || ph)}" maxlength="4000">`
  }
  const required = qs.filter((q) => q.required).length
  return `<section class="rv-ask" id="rv-ask"><div class="rv-h">${p.waiting?.decides === "fill" ? "Fill in, then approve" : "It asks"} <small>${required ? `${required} required` : ""}</small></div>${qs
    // a choice's row is a div: a label around buttons would press the first one when its words are clicked
    .map((q) => { const tag = q.type === "choice" ? "div" : "label"; return `<${tag} class="rv-q" data-key="${esc(q.key)}"><b>${esc(q.label)}${q.required ? "" : "<em>Optional</em>"}</b>${q.type === "choice" && q.hint ? `<small>${esc(q.hint)}</small>` : ""}${field(q)}</${tag}>` })
    .join("")}</section>`
}

/** the questions' controls wired to the stop's drafts; onChange() after every answer */
export function wireQuestions(root, p, key, onChange = () => {}) {
  const qs = questionsOf(p)
  const d = drafts(key)
  const box = root.querySelector("#rv-ask")
  if (box) {
    for (const q of qs) {
      const el = box.querySelector(`[data-q="${CSS.escape(q.key)}"]`)
      if (!el) continue
      const done = (v) => { d.set(q.key, v); el.closest(".rv-q").classList.remove("want"); onChange() }
      if (el.matches("input, textarea")) el.oninput = () => done(el.value)
      else if (el.dataset.sel !== undefined) el.append(select({ options: q.options.map((o) => ({ value: o, label: o })), value: d.get(q.key) || null, placeholder: "Choose one", onChange: (v) => done(v ?? "") }))
      else el.querySelectorAll("button").forEach((b) => (b.onclick = (e) => {
        e.preventDefault()
        const on = b.getAttribute("aria-checked") !== "true"
        el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b && on)))
        done(on ? b.dataset.v : "")
      }))
    }
  }
  const answers = () => Object.fromEntries(qs.map((q) => [q.key, String(d.get(q.key) ?? "").trim()]).filter(([, v]) => v))
  return {
    answers,
    /** the required questions not answered yet */
    missing: () => qs.filter((q) => q.required && !answers()[q.key]),
    /** a question shown as wanted, and its control focused */
    flag: (q) => {
      const row = box?.querySelector(`.rv-q[data-key="${CSS.escape(q.key)}"]`)
      if (!row) return
      row.classList.add("want")
      row.classList.remove("shake"); void row.offsetWidth; row.classList.add("shake")
      row.scrollIntoView({ block: "nearest", behavior: "smooth" })
      row.querySelector("input, textarea, button")?.focus({ preventScroll: true })
    },
    clear: () => d.clear(),
  }
}
