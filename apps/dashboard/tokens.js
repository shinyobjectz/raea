// A new project's optional questions as one quiet row of tokens ("+ Game", "+ Format", "Due · 1 Dec"), each opening a
// small list, calendar or line under it, so the sheet stays one calm column (Shane, 11-23: "even filling out a new
// project form should feel interesting"). Nothing is picked until it's picked; a picked one's x clears it. A needed
// question isn't a token: it stays a field of its own (newproject.js).
//   tokens(fields, prior) -> a sheet field (sheet.js field's shape) whose value is { key: value }
//   fields: B.toUi(f) of each question, with kind (its API type: "date", "email", "url", "text", "choice")
import { icon, pick } from "/ui.js"
import { floating, tookEscape } from "/sheet.js"

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const DAY = (v) => { const d = new Date(`${v}T00:00`); return Number.isNaN(+d) ? v : d.toLocaleDateString([], { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }) }
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const notSet = (o) => (o.value ?? o.name) === "" // B.toUi's "Not set": a token that's empty says that already

export function tokens(fields, prior = {}) {
  style()
  const w = document.createElement("div")
  w.className = "tk-row"
  w.setAttribute("role", "group")
  w.setAttribute("aria-label", "More about it")
  const vals = Object.fromEntries(fields.map((f) => [f.key, prior[f.key] ?? (f.value || "")]))
  let shut = null // the open popover's close

  const shown = (f, v) => (f.kind === "date" ? DAY(v) : f.options?.find((o) => o.value === v)?.label ?? v)
  const drawOne = (f) => {
    const t = w.querySelector(`[data-k="${CSS.escape(f.key)}"]`)
    const v = vals[f.key]
    t.classList.toggle("set", !!v)
    t.innerHTML = `<button type="button" class="tk-b" aria-haspopup="dialog">${v ? `<span class="tk-l">${esc(f.label)}</span><b></b>` : `${icon("plus", 13)}<span class="tk-l">${esc(f.label)}</span>`}</button>${v ? `<button type="button" class="tk-x" aria-label="Clear ${esc(f.label)}">${icon("close", 12)}</button>` : ""}`
    if (v) t.querySelector("b").textContent = shown(f, v)
    t.querySelector(".tk-b").onclick = () => openFor(f, t)
    t.querySelector(".tk-x")?.addEventListener("click", () => { setVal(f, ""); t.querySelector(".tk-b").focus() })
  }
  const setVal = (f, v) => {
    vals[f.key] = v
    drawOne(f)
    // a change is work the sheet keeps (it asks before discarding it)
    w.dispatchEvent(new Event("input", { bubbles: true }))
  }
  for (const f of fields) {
    const t = document.createElement("span")
    t.className = "tk"
    t.dataset.k = f.key
    w.append(t)
    drawOne(f)
  }

  async function openFor(f, t) {
    shut?.()
    const b = t.querySelector(".tk-b")
    t.classList.add("open")
    if (f.kind === "choice" || f.options?.length || f.load) {
      // a list: the same dropdown as every list in the app, without its "Not set"
      const load = f.load && (async (force) => { const r = await f.load(force); return { ...r, items: (r.items ?? []).filter((x) => !notSet(x)) } })
      const v = await pick(b, { options: (f.options ?? []).filter((o) => !notSet(o)), load, value: vals[f.key] || null, label: f.label, placeholder: `Find ${f.label.toLowerCase()}` })
      t.classList.remove("open")
      if (v != null && v !== "") setVal(f, typeof v === "object" ? v.value ?? v.name : v)
      return
    }
    const p = document.createElement("div")
    p.className = "tk-pop"
    p.setAttribute("role", "dialog")
    p.setAttribute("aria-label", f.label)
    const fl = floating(b, p)
    const close = (refocus = true) => {
      if (!fl.on) return
      fl.remove()
      t.classList.remove("open")
      document.removeEventListener("pointerdown", away, true)
      removeEventListener("keydown", esc0, true)
      shut = null
      if (refocus) b.focus({ preventScroll: true })
    }
    const away = (e) => { if (!p.contains(e.target) && !t.contains(e.target)) close(false) }
    const esc0 = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); tookEscape(); close() } }
    shut = () => close(false)
    const done = (v) => { setVal(f, v); close() }
    if (f.kind === "date") calendar(p, vals[f.key], done)
    else line(p, f, vals[f.key], done)
    fl.show()
    document.addEventListener("pointerdown", away, true)
    addEventListener("keydown", esc0, true)
    p.querySelector("[data-first]")?.focus({ preventScroll: true })
  }

  return {
    el: w,
    get: () => ({ ...vals }),
    draft: () => ({ ...vals }),
    set: () => {},
    check: () => null,
    focus: () => w.querySelector(".tk-b")?.focus(),
    target: () => w.querySelector(".tk-b"),
    dispose: () => shut?.(),
  }
}

/** a month to pick a day from: arrows move by day and week, Enter picks, and today is marked */
function calendar(p, value, done) {
  const today = iso(new Date())
  let view = value ? new Date(`${value}T00:00`) : new Date()
  if (Number.isNaN(+view)) view = new Date()
  let focus = value || today
  const draw = () => {
    const y = view.getFullYear(), m = view.getMonth()
    const first = new Date(y, m, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate()
    const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => iso(new Date(y, m, i + 1)))]
    p.innerHTML = `<div class="cal-h"><b>${first.toLocaleDateString([], { month: "long", year: "numeric" })}</b><button type="button" data-m="-1" aria-label="Previous month">${icon("back", 14)}</button><button type="button" data-m="1" aria-label="Next month">${icon("chev", 14)}</button></div>
      <div class="cal-g" role="grid">${["M", "T", "W", "T", "F", "S", "S"].map((d) => `<span class="cal-w">${d}</span>`).join("")}${cells.map((d) => (d ? `<button type="button" class="cal-d${d === today ? " today" : ""}${d < today ? " past" : ""}" data-d="${d}" aria-pressed="${d === value}" tabindex="${d === focus ? 0 : -1}" aria-label="${new Date(`${d}T00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}"${d === focus ? " data-first" : ""}>${Number(d.slice(8))}</button>` : `<span></span>`)).join("")}</div>`
  }
  const move = (n) => {
    const d = new Date(`${focus}T00:00`)
    d.setDate(d.getDate() + n)
    focus = iso(d)
    if (d.getMonth() !== view.getMonth() || d.getFullYear() !== view.getFullYear()) view = new Date(d.getFullYear(), d.getMonth(), 1)
    draw()
    p.querySelector(`[data-d="${focus}"]`)?.focus()
  }
  p.addEventListener("click", (e) => {
    const m = e.target.closest("[data-m]")
    if (m) { view = new Date(view.getFullYear(), view.getMonth() + Number(m.dataset.m), 1); draw(); return }
    const d = e.target.closest("[data-d]")
    if (d) done(d.dataset.d)
  })
  p.addEventListener("keydown", (e) => {
    if (!e.target.closest("[data-d]")) return
    const n = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key]
    if (n) { e.preventDefault(); move(n) }
  })
  draw()
}

/** a line typed in (an email, a link, a few words); Enter keeps it */
function line(p, f, value, done) {
  const ph = { email: "name@company.com", url: "https://…" }[f.kind] ?? f.placeholder ?? ""
  p.innerHTML = `<form class="tk-line"><input class="sh-in" data-first autocomplete="off" spellcheck="false"><button type="submit" class="sh-btn main sm">Add</button></form>`
  const input = p.querySelector("input")
  input.value = value ?? ""
  input.placeholder = ph
  input.setAttribute("aria-label", f.label)
  if (f.kind === "email") input.type = "email"
  p.querySelector("form").onsubmit = (e) => {
    e.preventDefault()
    e.stopPropagation()
    let v = input.value.trim()
    if (v && f.kind === "url" && !/^https?:\/\//i.test(v)) v = `https://${v}`
    done(v)
  }
}

let styled = false
/** the tokens' look, for a row of them made elsewhere (whopick.js) */
export function style() {
  if (styled) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="tk-css">
.tk-row { display: flex; flex-wrap: wrap; gap: 6px; }
.tk { display: inline-flex; align-items: center; max-width: 100%; height: 32px; border-radius: 999px; border: 1px dashed #d3d1ca; background: var(--card); transition: border-color .15s, background .15s, box-shadow .15s; }
.tk:hover { border-color: var(--ink-3); }
.tk.set { border-style: solid; border-color: var(--line, #e6e5e1); background: var(--card); }
.tk.open { border-style: solid; border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-ring); }
.tk-b { display: inline-flex; align-items: center; gap: 6px; min-width: 0; height: 100%; padding: 0 12px 0 10px; border: 0; border-radius: 999px; background: none; font: 500 13px var(--sans); color: var(--ink-3, #75747b); cursor: pointer; }
.tk-b:hover { color: var(--ink); }
.tk-b:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.tk.set .tk-b { padding-left: 12px; padding-right: 4px; color: var(--ink-3, #75747b); }
.tk-b b { font-weight: 550; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.tk-x { flex: none; width: 24px; height: 24px; margin-right: 4px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink-3, #75747b); display: grid; place-items: center; cursor: pointer; }
.tk-x:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.tk-pop { padding: 10px; }
.tk-line { display: flex; gap: 6px; width: 300px; max-width: calc(100vw - 32px); }
.tk-line .sh-in { height: 34px; }
.cal-h { display: flex; align-items: center; gap: 2px; padding: 2px 2px 8px 6px; }
.cal-h b { flex: 1; font: 600 13.5px var(--sans); }
.cal-h button { width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ink-2, #44434a); display: grid; place-items: center; cursor: pointer; }
.cal-h button:hover { background: rgba(20,20,22,.05); }
.cal-g { display: grid; grid-template-columns: repeat(7, 34px); gap: 2px; }
.cal-w { height: 24px; display: grid; place-items: center; font: 500 11px var(--sans); color: var(--ink-3, #75747b); }
.cal-d { height: 34px; padding: 0; border: 0; border-radius: 9px; background: none; font: 450 13px var(--sans); font-variant-numeric: tabular-nums; color: var(--ink); cursor: pointer; transition: background .12s; }
.cal-d:hover { background: var(--col); }
.cal-d.past { color: #b4b3b8; }
.cal-d.today { font-weight: 650; box-shadow: inset 0 0 0 1px var(--line, #e6e5e1); }
.cal-d[aria-pressed="true"] { background: var(--brand-fill); color: var(--on-brand); }
.cal-d:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }
</style>`)
}
