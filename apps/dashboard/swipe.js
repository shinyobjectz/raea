// The overlays Ideate's agent opens over the brief (voicebox.js): choices to tap, and one question. (The swipe deck of
// examples that lived here went on 12-04, Shane: "it just doesn't translate at all" to an iPad: examples land in the
// brief's References block now, and open there to watch.)
//   choices(host, { question, options, multi }) -> { done: Promise<string[]>, pick(label), close() }

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const CLOSE = `<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`

export function choices(host, { question = "", options = [], multi = false } = {}) {
  const el = document.createElement("div")
  el.className = "ch"
  el.setAttribute("role", "dialog")
  el.setAttribute("aria-label", question)
  el.innerHTML = `<div class="ch-q"><b>${esc(question)}</b>${multi ? "<small>Pick any</small>" : ""}<button type="button" class="ch-x" aria-label="Not now">${CLOSE}</button></div>
    <div class="ch-opts">${options.slice(0, 4).map((o, k) => `<button type="button" class="ch-o" data-k="${k}" aria-pressed="false"><b>${esc(o.label)}</b>${o.hint ? `<small>${esc(o.hint)}</small>` : ""}</button>`).join("")}</div>
    ${multi ? `<div class="ch-foot"><button type="button" class="ch-ok" disabled>Done</button></div>` : ""}`
  host.append(el)
  let resolve, finished = false
  const done = new Promise((r) => (resolve = r))
  const picked = new Set()
  const finish = (v) => {
    if (finished) return
    finished = true
    el.classList.add("out")
    setTimeout(() => el.remove(), still() ? 0 : 200)
    resolve(v)
  }
  el.querySelectorAll(".ch-o").forEach((b) => (b.onclick = () => {
    const label = options[Number(b.dataset.k)].label
    if (!multi) { b.setAttribute("aria-pressed", "true"); return setTimeout(() => finish([label]), still() ? 0 : 160) }
    picked.has(label) ? picked.delete(label) : picked.add(label)
    b.setAttribute("aria-pressed", String(picked.has(label)))
    el.querySelector(".ch-ok").disabled = !picked.size
  }))
  el.querySelector(".ch-ok")?.addEventListener("click", () => finish([...picked]))
  el.querySelector(".ch-x").onclick = () => finish([])
  return {
    done,
    close: () => finish([]),
    /** a pick said aloud: the option whose words it names */
    pick(said) {
      const s = String(said).toLowerCase()
      const hit = options.find((o) => s.includes(o.label.toLowerCase())) ?? (/\b(first|one)\b/.test(s) ? options[0] : /\b(second|two)\b/.test(s) ? options[1] : /\b(third|three)\b/.test(s) ? options[2] : null)
      if (hit && !multi) finish([hit.label])
      return !!hit
    },
  }
}

/** one question, risen over the brief when it's needed and gone when it's answered: its options to tap (choices) or
 *  a single line to type (or say: answer(text) fills it from what was heard)
 *  ask(host, { question, options, value, placeholder }) -> { done: Promise<string|null>, answer(text), close() } */
export function ask(host, { question = "", options = null, value = "", placeholder = "" } = {}) {
  if (options?.length) {
    const c = choices(host, { question, options: options.map((o) => (typeof o === "string" ? { label: o } : o)) })
    return { done: c.done.then((v) => v[0] ?? null), answer: (t) => c.pick(t), close: c.close }
  }
  const el = document.createElement("div")
  el.className = "ch ask"
  el.setAttribute("role", "dialog")
  el.setAttribute("aria-label", question)
  el.innerHTML = `<div class="ch-q"><b>${esc(question)}</b><button type="button" class="ch-x" aria-label="Not now">${CLOSE}</button></div>
    <form class="ask-row"><input value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(question)}" autocomplete="off"><button type="submit" aria-label="Done">↵</button></form>`
  host.append(el)
  let resolve, finished = false
  const done = new Promise((r) => (resolve = r))
  const input = el.querySelector("input")
  const finish = (v) => {
    if (finished) return
    finished = true
    el.classList.add("out")
    setTimeout(() => el.remove(), still() ? 0 : 200)
    resolve(v)
  }
  el.querySelector("form").onsubmit = (e) => { e.preventDefault(); const v = input.value.trim(); if (v) finish(v) }
  el.querySelector(".ch-x").onclick = () => finish(null)
  input.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null) } })
  requestAnimationFrame(() => input.focus())
  return { done, answer: (t) => { input.value = t; finish(t); return true }, close: () => finish(null) }
}
