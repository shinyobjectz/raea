// The sheet: the one modal surface (Shane, 11-23: "two modals now not consistent ... a unique component system for
// modals/forms"). Every dialog in the board is a step on it. A flow (the rail's +, New agent, New project) steps forward
// inside the same sheet, with Back, and never puts a second dialog over the first: a step answers, the sheet shows it's
// working while the caller saves, then the next step slides in or the sheet closes.
//   flow(fn)            runs fn with every step it asks on one sheet; resolves fn's result. A flow inside one joins it
//   step(o)             one step: a head, a body (o.build), a foot; resolves its answer, or null once closed.
//                       o.submit(v): saved on the sheet; a failure keeps the step open with why, to try again
//   ask, choose, form   the three steps every page uses (ui.js re-exports them)
//   field(f)            one field on its own, for a step that builds its own body (brief.js, syncadd.js)
//   floating(a, el)     a list or panel under an element on the sheet, in the dialog's layer so its edges don't clip it
//   release()           closes the sheet now (the step on screen ends as cancelled), for a link that goes elsewhere
//   applyBrand(o)       the workspace's colour as --brand, --brand-fill, --on-brand and --brand-ink on :root
// Back runs the flow again from the start with the answers given so far, so callers stay plain async code: each step
// before the one gone back to answers at once with what it had, and that one shows its answer to change. What was typed
// on the step left is kept for when it's come back to. A step after something was made says back: false.
// Opened over the right-hand panel, the sheet takes the panel's place (docked) rather than floating over it.
// Escape, the close button or a click outside never drop typed work silently: the foot asks first.
// Colour is scarce: the brand is the primary button, the focus ring, a picked option and progress; the rest is ink.
import { icon, CHIPS_UP_TO } from "/ui.js"
import { select as dropdown } from "/select.js"

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }

/* ---------- how a sheet was opened ---------- */

// opened with a click, the first option isn't ringed as if picked (WebKit treats the focus a new modal gives as
// keyboard focus); and focus goes back to what was clicked, which WebKit doesn't focus on a click
let viaPointer = false, lastPressed = null
addEventListener("pointerdown", (e) => { viaPointer = true; lastPressed = e.target?.closest?.("button, a[href], [role=button], [tabindex]") ?? null }, true)
addEventListener("keydown", (e) => { if (!["Shift", "Meta", "Control", "Alt"].includes(e.key)) viaPointer = false }, true)

let escTaken = 0
/** a field that used Escape itself (to close its own list) keeps the sheet open */
export const tookEscape = () => (escTaken = performance.now())
// a dropdown or menu open over the sheet closes on Escape by itself; this runs before theirs (it's added first)
addEventListener("keydown", (e) => { if (e.key === "Escape" && document.querySelector(".ui-pop, .ui-menu, .sh-float:not([hidden])")) tookEscape() }, true)

/* ---------- flows ---------- */

let live = null // the flow on screen

export function flow(fn, { opener } = {}) {
  if (live && !live.done && !live.cancelled) return (async () => fn())()
  const ae = document.activeElement
  const f = { answers: [], values: [], typed: [], drafts: [], at: 0, until: 0, gen: 0, dir: "", d: null, size: null, pending: false, done: false, cancelled: false,
    opener: opener ?? (ae && ae !== document.body ? ae : lastPressed), byPointer: viaPointer }
  return new Promise((resolve, reject) => {
    f.run = () => {
      const gen = ++f.gen
      f.at = 0
      live = f
      ;(async () => fn())().then(
        (r) => { if (gen === f.gen) { finish(f); resolve(r) } },
        (e) => { if (gen === f.gen) { finish(f); reject(e) } })
    }
    f.run()
  })
}

function finish(f) {
  f.done = true
  if (live === f) live = null
  shut(f)
}

/** the flow ends now: the step on screen answers as cancelled; between steps (a save running) the sheet just closes */
function end(f) {
  if (f.pending) return f.cancel()
  f.cancelled = true
  if (live === f) live = null
  shut(f)
}

/** closes the sheet now; whatever the flow asks after opens a sheet of its own */
export function release() {
  if (live) end(live)
}

export function step(o = {}) {
  const f = live && !live.done ? live : null
  if (!f) return flow(() => step(o))
  if (f.cancelled) return Promise.resolve(o.confirm ? false : null)
  const i = f.at++
  if (i < f.until) return Promise.resolve(f.answers[i])
  f.until = 0
  return new Promise((resolve) => draw(f, i, o, resolve))
}

/* ---------- the surface ---------- */

const nudge = (d) => d.querySelector(".sh-card")?.animate?.([{ transform: "translateX(0)" }, { transform: "translateX(-5px)" }, { transform: "translateX(4px)" }, { transform: "translateX(-2px)" }, { transform: "translateX(0)" }], { duration: 260, easing: "ease-out" })

function open(f) {
  if (f.d) return f.d
  style()
  const d = el("dialog", "sh")
  d.setAttribute("aria-modal", "true")
  // over the right-hand panel it takes the panel's place, so the panel's content is replaced rather than covered
  if (document.querySelector("#panel.open")) d.classList.add("docked")
  d.innerHTML = `<div class="sh-card"><i class="sh-load" aria-hidden="true"></i><button type="button" class="sh-x" aria-label="Close">${icon("close", 16)}</button><div class="sh-stage"></div></div>`
  d.addEventListener("cancel", (e) => {
    e.preventDefault()
    if (performance.now() - escTaken < 80) return
    f.leave?.("esc")
  })
  let downOut = false
  d.addEventListener("pointerdown", (e) => { downOut = e.target === d })
  d.addEventListener("click", (e) => { if (e.target === d && downOut) f.leave?.("backdrop") })
  d.querySelector(".sh-x").onclick = () => f.leave?.("x")
  d.addEventListener("keydown", () => d.classList.remove("ptr"))
  // closed from outside (a dropdown's "Open Settings" closes open dialogs): the flow ends as if cancelled
  d.addEventListener("close", () => { if (f.d === d) end(f) })
  document.body.append(d)
  d.showModal()
  f.d = d
  return d
}

function shut(f) {
  const d = f.d
  if (!d) return
  f.d = null
  clearTimeout(f.busyTimer)
  d.querySelectorAll(".sh-step").forEach((x) => { x._ro?.disconnect(); x._dispose?.() })
  d.classList.add("out")
  const gone = () => { d.close(); d.remove(); if (f.opener?.isConnected && !document.querySelector("dialog[open]")) f.opener.focus?.({ preventScroll: true, focusVisible: !f.byPointer }) }
  if (still()) gone()
  else setTimeout(gone, 150)
}

/** working: the progress line shows after a moment (a quick save never flashes it) */
function busy(f, on) {
  clearTimeout(f.busyTimer)
  if (!f.d) return
  if (!on) return f.d.classList.remove("busy")
  f.busyTimer = setTimeout(() => f.d?.classList.add("busy"), 140)
}

function draw(f, i, o, resolve) {
  const d = open(f)
  busy(f, false)
  // one width for the whole flow, set by its first step (the creator's stage and a long text are their own)
  d.dataset.size = o.size === "stage" || o.size === "tall" ? o.size : (f.size ??= o.size ?? (o.confirm ? "small" : ""))
  d.classList.toggle("no-x", !!o.confirm || !!o.sticky)
  d.classList.toggle("ptr", viaPointer)
  d.setAttribute("aria-label", o.label ?? o.title ?? "Dialog")
  const canBack = i > 0 && o.back !== false
  const s = el("form", `sh-step${o.confirm ? " confirm" : ""}`)
  s.noValidate = true
  const row = canBack || o.title || o.kicker
  s.innerHTML = `<div class="sh-head">${row ? `<div class="sh-row">${canBack ? `<button type="button" class="sh-back" aria-label="Back" title="Back">${icon("back", 16)}</button>` : ""}${o.title ? `<h2 class="sh-title"></h2>` : ""}${o.kicker ? `<span class="sh-kick">${o.kicker}</span>` : ""}</div>` : ""}${o.lede ? `<p class="sh-lede"></p>` : ""}</div><div class="sh-body"></div>`
  if (o.title) s.querySelector(".sh-title").textContent = o.title
  if (o.lede) s.querySelector(".sh-lede").textContent = o.lede
  if (o.link) { const a = el("a", "sh-link", `${o.link.icon ?? ""}<span></span>${icon("external", 13)}`); a.href = o.link.href; a.target = "_blank"; a.rel = "noopener"; a.querySelector("span").textContent = o.link.label; s.querySelector(".sh-head").append(a) }
  if (!row && !o.lede && !o.link) s.querySelector(".sh-head").remove()
  const body = s.querySelector(".sh-body")

  let answered = false, touched = false, ready = true, okBtn = null, warnedAt = 0
  f.pending = true
  const settle = (r) => { f.answers[i] = r; f.answers.length = i + 1; resolve(r) }
  /** keep: what this step shows when it's come back to (its answer, unless it was answered another way) */
  const answer = (v, keep = v) => {
    if (answered) return
    answered = true
    f.pending = false
    f.values[i] = keep
    f.values.length = i + 1
    f.typed[i] = touched && !o.clean
    f.dir = "fwd"
    s.inert = true
    s.classList.add("sent")
    busy(f, true)
    if (!o.submit) return settle(v)
    Promise.resolve().then(() => o.submit(v)).then(settle, (e) => {
      // it couldn't be saved: the step comes back as it was, saying why, to try again
      if (f.cancelled || !f.d) return
      answered = false
      f.pending = true
      s.inert = false
      s.classList.remove("sent")
      busy(f, false)
      sayErr(e?.message ? `Couldn't: ${e.message}` : "Couldn't save it")
    })
  }
  f.cancel = () => {
    if (answered) return
    answered = true
    f.pending = false
    f.cancelled = true
    if (live === f) live = null
    shut(f)
    resolve(o.confirm ? false : null)
  }
  // typed work: on this step, or answered on one before it in the same flow (not once something was made from it:
  // a step after that says back: false, and leaving it loses nothing typed before)
  const dirty = () => !o.clean && (touched || (o.back !== false && f.typed.slice(0, i).some(Boolean)))
  f.leave = (how) => {
    if (answered || d.classList.contains("busy")) return
    if (o.sticky) return nudge(d) // shown once: only its own button closes it
    if (!dirty()) return f.cancel()
    // a second Escape or close soon after the question discards; a click outside never does
    if (how !== "backdrop" && performance.now() - warnedAt < 2000) return f.cancel()
    warnedAt = performance.now()
    nudge(d)
    askDiscard()
  }
  s.addEventListener("input", () => (touched = true))
  const draft = f.drafts[i]
  const prior = f.values[i] ?? (draft && draft.key === (o.title ?? o.label) ? draft.v : undefined)
  const ctx = { answer, prior, step: s, body, sheet: d, touch: () => (touched = true), ready: (on) => { ready = !!on; if (okBtn) okBtn.disabled = !ready } }
  const built = o.build?.(body, ctx) ?? {}
  // whatever the step holds open (an upload, a 3D stage, a floating list) ends when the step goes, however it goes
  s._dispose = () => { s._dispose = null; built.dispose?.() }
  if (!body.childElementCount) body.remove()

  const cancelLabel = o.cancel === undefined ? (o.confirm ? "Cancel" : null) : o.cancel
  const okLabel = o.ok === undefined ? (o.pick ? null : "Save") : o.ok
  const foot = el("div", "sh-foot")
  if (o.alt) {
    const a = el("button", "sh-alt")
    a.type = "button"
    a.innerHTML = `${o.alt.icon ?? ""}<span></span>`
    a.querySelector("span").textContent = o.alt.label
    // answered the other way (Blank project), what was typed here is still what it shows when it's come back to
    a.onclick = () => (o.alt.onClick ? o.alt.onClick(ctx) : answer(o.alt.value, built.draft?.()))
    foot.append(a)
  }
  const err = el("span", "sh-grow sh-err")
  err.setAttribute("role", "alert")
  foot.append(err)
  if (cancelLabel) { const c = el("button", "sh-btn ghost"); c.type = "button"; c.dataset.cancel = ""; c.textContent = cancelLabel; c.onclick = () => f.cancel(); foot.append(c) }
  if (okLabel) { okBtn = el("button", `sh-btn ${o.danger ? "danger" : "main"}`); okBtn.type = "submit"; okBtn.textContent = okLabel; okBtn.disabled = !ready; foot.append(okBtn) }
  if (okLabel || cancelLabel || o.alt) s.append(foot)
  const sayErr = (m) => { err.textContent = m || ""; if (m && !foot.isConnected) s.append(foot) }

  /** "Discard changes?" in the foot, in place of its buttons, until it's answered */
  function askDiscard() {
    if (foot.classList.contains("asking")) return
    const was = [...foot.childNodes], back = document.activeElement, had = foot.isConnected
    foot.classList.add("asking")
    const q = el("span", "sh-grow sh-ask", "Discard what you've typed?")
    const keep = el("button", "sh-btn ghost", "Keep editing"); keep.type = "button"
    const drop = el("button", "sh-btn danger", "Discard"); drop.type = "button"
    keep.onclick = () => { foot.classList.remove("asking"); foot.replaceChildren(...was); if (!had) foot.remove(); warnedAt = 0; back?.focus?.({ preventScroll: true }) }
    drop.onclick = () => f.cancel()
    foot.replaceChildren(q, keep, drop)
    if (!had) s.append(foot)
    keep.focus({ preventScroll: true })
  }

  s.addEventListener("submit", (e) => {
    e.preventDefault()
    if (answered || !okLabel || !ready || foot.classList.contains("asking")) return
    sayErr("")
    const v = built.value ? built.value() : true
    if (v !== undefined) answer(v)
  })
  // a text box sends with Cmd/Ctrl+Enter; a line sends with Enter (the form's own submit)
  s.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && okLabel) { e.preventDefault(); s.requestSubmit() } })
  s.querySelector(".sh-back")?.addEventListener("click", () => {
    if (answered) return
    answered = true
    f.pending = false
    // what was typed here is kept for when this step is come back to
    f.drafts[i] = { key: o.title ?? o.label, v: built.draft?.() }
    s.inert = true
    f.answers.length = i
    f.until = i - 1
    f.dir = "back"
    busy(f, true)
    f.run()
  })

  swap(f, s)
  // a long step scrolls its body; the foot then gets a line over it. Only a real change is applied, and the line
  // changes no height, so this never feeds itself
  const b = s.querySelector(".sh-body")
  if (b) {
    let was = null
    const fit = () => requestAnimationFrame(() => { const on = b.scrollHeight > b.clientHeight + 1; if (on !== was) { was = on; s.classList.toggle("scrolls", on) } })
    s._ro = new ResizeObserver(fit)
    s._ro.observe(b)
  }
  const first = built.focus?.() ?? (o.confirm ? s.querySelector(o.danger ? "[data-cancel]" : ".sh-btn.main") : s.querySelector(".sh-body input:not([type=hidden]), .sh-body textarea, .sh-body [aria-checked=true], .sh-body button, .sh-btn.main"))
  first?.focus({ preventScroll: true })
}

/** the new step in: the old one fades first, then the new one rises from the side it comes from while the sheet's
 *  height follows (no height change when docked: the sheet is the panel's full height) */
function swap(f, next) {
  const stage = f.d.querySelector(".sh-stage")
  const prev = stage.querySelector(".sh-step:not(.leave)")
  const dir = f.dir
  f.dir = "fwd"
  const gone = (x) => { x._ro?.disconnect(); x._dispose?.(); x.remove() }
  stage.querySelectorAll(".sh-step.leave").forEach(gone)
  if (!prev || !dir || still()) { if (prev) gone(prev); stage.replaceChildren(next); return }
  const from = stage.offsetHeight
  prev.classList.add("leave")
  prev.inert = true
  next.classList.add("enter", dir)
  stage.append(next)
  if (!f.d.classList.contains("docked")) {
    const to = next.offsetHeight
    stage.style.height = `${from}px`
    void stage.offsetHeight
    stage.style.height = `${to}px`
  }
  clearTimeout(f.swapTimer)
  f.swapTimer = setTimeout(() => { gone(prev); next.classList.remove("enter", dir); stage.style.height = "" }, 300)
}

/* ---------- the three steps ---------- */

/** a confirm (true or false), a line or a text box (its text, or null), or a value to copy (reveal: shown once, so
 *  only its button closes it, unless sticky: false). expect: a typed confirm, whose button waits for that exact text */
export function ask({ title, body = "", input = false, value = "", placeholder = "", ok = "OK", cancel = "Cancel", danger = false, required = true, reveal = null, sticky = true, expect = null, back, kicker } = {}) {
  if (reveal != null) return step({ title, lede: body, ok, back: false, kicker, sticky, build(b) { const x = field({ type: "copy", value: reveal, label: "" }); b.append(x.el); return { focus: () => x.target() } } })
  if (!input) return step({ title, lede: body, ok, cancel, danger, confirm: true, back, kicker })
  return step({
    title, lede: body, ok, back, kicker, danger, cancel: danger ? cancel : undefined, clean: expect != null, size: input === "tall" ? "tall" : undefined,
    build(b, ctx) {
      const x = field({ type: input === "line" ? "line" : "text", tall: input === "tall", label: "", value: ctx.prior ?? value, placeholder: expect ?? placeholder, required, mono: expect != null })
      b.append(x.el)
      if (expect != null) { const t = x.target(); const sync = () => ctx.ready(t.value.trim() === expect); t.addEventListener("input", sync); sync() }
      return { value: () => (x.check() ? undefined : String(x.get()).trim()), focus: () => x.target(), draft: () => x.get() }
    },
  })
}

/** option cards: [{ value, label, icon, hint, kbd, disabled }], and { heading } for a small label over the ones after
 *  it; resolves the value, or null. compact: small tiles (a
 *  tool's logo and name); grid: two columns of cards (the rail's +). A letter key picks the option that shows it */
export function choose({ title, body = "", options = [], compact = false, grid = false, kicker, back, alt, size } = {}) {
  return step({
    title, lede: body, kicker, back, alt, pick: true, size: size ?? (compact || grid ? "wide" : undefined),
    build(b, ctx) {
      const box = el("div", `sh-opts${compact ? " tiles" : grid ? " grid" : ""}`)
      box.setAttribute("role", "group")
      if (title) box.setAttribute("aria-label", title)
      const btns = options.flatMap((o, n) => {
        if (o.heading) { const h = el("p", "sh-oh"); h.textContent = o.heading; h.style.setProperty("--n", n); box.append(h); return [] }
        const x = el("button", "sh-opt")
        x.type = "button"
        x.tabIndex = -1
        x.innerHTML = `${o.icon ? `<span class="sh-oi">${o.icon}</span>` : ""}<span class="sh-ot"><b></b>${o.hint ? "<small></small>" : ""}</span>${o.kbd ? `<kbd class="sh-kbd">${esc(o.kbd)}</kbd>` : ""}${compact ? "" : `<span class="sh-go">${icon("chev", 16)}</span>`}`
        x.querySelector("b").textContent = o.label
        if (o.hint) x.querySelector("small").textContent = o.hint
        if (o.disabled) x.setAttribute("aria-disabled", "true")
        if (ctx.prior !== undefined && ctx.prior === o.value) x.setAttribute("aria-current", "true")
        x.onclick = () => { if (!o.disabled) ctx.answer(o.value) }
        x.style.setProperty("--n", n)
        box.append(x)
        return [x]
      })
      const start = btns.find((x) => x.getAttribute("aria-current")) ?? btns.find((x) => !x.hasAttribute("aria-disabled")) ?? btns[0]
      if (start) start.tabIndex = 0
      rove(box, btns, compact || grid)
      // a key shown on an option (N for New project) picks it
      box.addEventListener("keydown", (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return
        const n = options.findIndex((o) => o.kbd && o.kbd.toLowerCase() === e.key.toLowerCase() && !o.disabled)
        if (n >= 0) { e.preventDefault(); ctx.answer(options[n].value) }
      })
      b.append(box)
      return { focus: () => start }
    },
  })
}

/** arrows move between options (Up and Down by rows in a grid), Home and End to the ends */
function rove(box, btns, isGrid) {
  box.addEventListener("keydown", (e) => {
    const at = btns.indexOf(document.activeElement)
    if (at < 0) return
    const cols = isGrid ? Math.max(1, btns.filter((x) => x.offsetTop === btns[0].offsetTop).length) : 1
    const step = { ArrowDown: cols, ArrowUp: -cols, ArrowRight: isGrid ? 1 : 0, ArrowLeft: isGrid ? -1 : 0, Home: -at, End: btns.length - 1 - at }[e.key]
    if (!step) return
    e.preventDefault()
    const to = btns[Math.max(0, Math.min(btns.length - 1, at + step))]
    btns.forEach((x) => (x.tabIndex = x === to ? 0 : -1))
    to.focus()
  })
}

/** a short form. fields [{ key, label, type: "line" | "text" | "title" | "choice" | "multi" | "select" | "emails" |
 *  "copy" | "custom", options: [{ value, label, icon, hint, group }], value, placeholder, hint, required, segmented,
 *  make }]; resolves { key: value } (multi and emails: arrays), or null, or what submit(values) resolves (saved on the
 *  sheet). A pick-one is chips up to CHIPS_UP_TO options and the dropdown past that (or with `load`); a fixed mode of
 *  two to four (`segmented: true`) is a segmented control; one option is just said. body: a line, or { text, link }. */
export function form({ title, body = "", fields = [], ok = "Save", kicker, back, alt, size, submit } = {}) {
  const lede = typeof body === "string" ? body : body?.text ?? ""
  const link = typeof body === "object" ? body?.link : null
  return step({
    title, lede, link, ok, kicker, back, alt, size, submit,
    build(b, ctx) {
      const xs = fields.filter(Boolean).map((f, n) => {
        const x = field({ ...f, value: ctx.prior && f.key in ctx.prior ? ctx.prior[f.key] : f.value, id: `sh-f${n}` })
        b.append(x.el)
        return [f, x]
      })
      const all = () => Object.fromEntries(xs.map(([f, x]) => [f.key, x.get()]))
      return {
        value() {
          const bad = xs.filter(([, x]) => x.check())
          if (bad.length) { bad[0][1].focus(); return undefined }
          return all()
        },
        draft: all,
        focus: () => xs.find(([f]) => !["choice", "multi", "copy"].includes(f.type))?.[1].target?.() ?? null,
      }
    },
  })
}

/* ---------- fields ---------- */

// a pick of several (clients, brands, libraries) is always a dropdown with their icons, never a row of pills that grows
// with the workspace (11-23, Shane); a choice of a few fixed words stays pills until it's past CHIPS_UP_TO
const asDrop = (f) => f.type === "select" || f.type === "multi" || !!f.load || (f.type === "choice" && (f.options?.length ?? 0) > CHIPS_UP_TO)
let fid = 0

/** one field: { el, get(), set(v), check() -> an error said under it (or null), focus(), target() } */
export function field(f) {
  const id = f.id ?? `sh-x${++fid}`
  if (f.type === "custom") return f.make()
  const w = el("div", `sh-f${f.type === "title" ? " hero" : ""}`)
  const optional = f.required === false && ["line", "text", "emails"].includes(f.type ?? "line")
  if (f.label && f.type !== "title") w.innerHTML = `<label class="sh-l" id="${id}-l" for="${id}"><span></span>${optional ? "<em>Optional</em>" : ""}</label>`
  if (f.label && f.type !== "title") w.querySelector(".sh-l span").textContent = f.label
  const hint = el("small", "sh-h")
  const say = (msg) => { w.classList.toggle("bad", !!msg); hint.textContent = msg || f.hint || ""; hint.hidden = !hint.textContent; return msg || null }
  let x
  const n = f.options?.length ?? 0
  if (f.type === "choice" && n === 1 && !f.load) x = staticField(f, id)
  else if (asDrop(f)) x = dropField(f, id)
  else if (f.type === "choice") x = f.segmented && n >= 2 && n <= 4 ? segField(f, id) : chipField(f, id, false)
  else if (f.type === "multi") x = chipField(f, id, true)
  else if (f.type === "emails") x = emailsField(f, id, say)
  else if (f.type === "copy") x = copyField(f)
  else x = textField(f, id)
  w.append(x.el, hint)
  say(null)
  return {
    el: w,
    get: x.get,
    set: x.set,
    target: () => x.focusEl ?? x.el,
    focus: () => (x.focusEl ?? x.el).focus?.(),
    check: () => say(x.check?.() ?? null),
  }
}

function textField(f, id) {
  const hero = f.type === "title"
  const multi = f.type === "text" || f.tall || (hero && f.multiline)
  const e = el(multi ? "textarea" : "input", hero ? "sh-hero" : `sh-in${f.tall ? " tall" : ""}${f.mono ? " mono" : ""}`)
  e.id = id
  e.value = f.value ?? ""
  e.placeholder = f.placeholder ?? ""
  // a hero or a bare box has no label above it: its label (or its placeholder) is read out instead
  if (hero || !f.label) e.setAttribute("aria-label", f.label || f.placeholder || "Text")
  if (f.inputmode) e.inputMode = f.inputmode
  if (f.max) e.maxLength = f.max
  e.autocomplete = "off"
  e.spellcheck = multi
  if (multi) { e.rows = 1; grow(e, hero ? 0 : f.tall ? 320 : 88) }
  return {
    el: e,
    get: () => e.value.trim(),
    set: (v) => { e.value = v ?? ""; e.dispatchEvent(new Event("input")) },
    check: () => (f.required !== false && !e.value.trim() ? (hero ? "Give it a few words" : "Needed") : null),
  }
}
/** a text box that grows with what's typed, up to a third of the screen */
function grow(t, min) {
  const fit = () => { t.style.height = "auto"; t.style.height = `${Math.max(min, Math.min(t.scrollHeight + 2, Math.round(innerHeight * (min > 200 ? 0.6 : 0.36))))}px` }
  t.addEventListener("input", fit)
  requestAnimationFrame(fit)
}

/** one option: nothing to pick, so it's said (who works a workflow when there's one agent) */
function staticField(f, id) {
  const o = f.options[0]
  const e = el("div", "sh-static", `${o.icon ? `<span class="sh-ci">${o.icon}</span>` : ""}<span></span>`)
  e.id = id
  e.setAttribute("aria-labelledby", `${id}-l`)
  e.querySelector("span:last-child").textContent = o.label
  return { el: e, focusEl: null, get: () => o.value, set: () => {} }
}
/** a fixed mode of two to four (Role, which way): a segmented control (arrows move it, as radios do) */
function segField(f, id) {
  const box = el("div", "sh-seg")
  box.setAttribute("role", "radiogroup")
  box.setAttribute("aria-labelledby", `${id}-l`)
  let value = f.value === undefined ? f.options[0]?.value : f.value
  const btns = f.options.map((o) => {
    const b = el("button", "", `${o.icon ? `<span class="sh-ci">${o.icon}</span>` : ""}<span></span>`)
    b.type = "button"
    b.setAttribute("role", "radio")
    b.querySelector("span:last-child").textContent = o.label
    b.onclick = () => set(o.value)
    box.append(b)
    return [o, b]
  })
  const set = (v) => { value = v; for (const [o, b] of btns) { const on = o.value === v; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1 } }
  set(value)
  radioKeys(box, btns, set)
  btns[0][1].id = id
  return { el: box, focusEl: btns.find(([o]) => o.value === value)?.[1], get: () => value ?? "", set }
}
/** a row of pills: one picked (a choice) or any (multi). value "" with no "" option: nothing picked yet, and a needed
 *  one says so; an optional one is cleared by clicking the picked pill again */
function chipField(f, id, multi) {
  const box = el("div", "sh-chips")
  box.setAttribute("role", multi ? "group" : "radiogroup")
  box.setAttribute("aria-labelledby", `${id}-l`)
  const opts = f.options ?? []
  let value = multi ? [...(f.value ?? [])] : f.value === undefined ? opts[0]?.value : f.value
  const btns = opts.map((o) => {
    const b = el("button", "sh-chip", `${multi ? `<span class="sh-ck">${icon("check", 13)}</span>` : ""}${o.icon ? `<span class="sh-ci">${o.icon}</span>` : ""}<span></span>`)
    b.type = "button"
    if (!multi) b.setAttribute("role", "radio")
    b.querySelector("span:last-child").textContent = o.label
    b.onclick = () => (multi ? set(value.includes(o.value) ? value.filter((v) => v !== o.value) : [...value, o.value]) : set(o.value === value && f.required === false && !opts.some((x) => x.value === "") ? "" : o.value))
    box.append(b)
    return [o, b]
  })
  const set = (v) => {
    value = multi ? [...(v ?? [])] : v
    const any = !multi && btns.some(([o]) => o.value === value)
    btns.forEach(([o, b], n) => {
      const on = multi ? value.includes(o.value) : o.value === value
      b.setAttribute(multi ? "aria-pressed" : "aria-checked", String(on))
      if (!multi) b.tabIndex = on || (!any && n === 0) ? 0 : -1
    })
  }
  set(value)
  if (!multi) radioKeys(box, btns, set)
  if (btns[0]) btns[0][1].id = id
  return {
    el: box, focusEl: (multi ? btns[0] : btns.find(([o]) => o.value === value) ?? btns[0])?.[1],
    get: () => (multi ? [...value] : value ?? ""), set,
    check: () => (!multi && f.required !== false && opts.length && !opts.some((o) => o.value === value) ? "Pick one" : null),
  }
}
function radioKeys(box, btns, set) {
  box.addEventListener("keydown", (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!d) return
    e.preventDefault()
    const at = btns.findIndex(([, b]) => b === document.activeElement)
    const [o, b] = btns[(at + d + btns.length) % btns.length]
    set(o.value)
    b.focus()
  })
}
/** the dropdown (select.js) for a long or synced list */
function dropField(f, id) {
  const multi = f.type === "multi"
  const first = (f.options ?? []).find((o) => !o.disabled)
  const e = dropdown({ options: f.options, load: f.load, note: f.note, multi, label: f.label, placeholder: f.placeholder ?? (multi ? "Pick any" : "Pick one"), value: multi ? (f.value ?? []) : f.value ?? (f.load || f.placeholder ? "" : first?.value ?? ""), empty: f.empty, emptyHint: f.emptyHint, onChange: f.onChange })
  e.id = id
  e.setAttribute("aria-labelledby", `${id}-l`)
  return { el: e, get: () => (multi ? e.value : String(e.value ?? "").trim()), set: (v) => (e.value = v), check: () => (f.required && !multi && !e.value ? "Pick one" : null) }
}
/** addresses as chips: typed, pasted (any number at once), Enter, comma or a space ends one; Backspace takes the last */
function emailsField(f, id, say) {
  const box = el("div", "sh-box")
  const input = el("input")
  input.id = id
  input.type = "email"
  input.autocomplete = "off"
  input.placeholder = f.placeholder ?? "name@company.com"
  box.append(input)
  let list = []
  const ok = (v) => /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(v)
  const draw = () => {
    box.querySelectorAll(".sh-tag").forEach((t) => t.remove())
    for (const [n, v] of list.entries()) {
      const t = el("span", `sh-tag${ok(v) ? "" : " bad"}`, `<span></span><button type="button" aria-label="Remove">${icon("close", 12)}</button>`)
      t.querySelector("span").textContent = v
      t.querySelector("button").onclick = () => { list.splice(n, 1); draw(); input.focus() }
      input.before(t)
    }
    input.placeholder = list.length ? "" : f.placeholder ?? "name@company.com"
  }
  const take = () => {
    const parts = input.value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
    if (!parts.length) return false
    for (const p of parts) if (!list.includes(p)) list.push(p)
    input.value = ""
    draw()
    say(null)
    return true
  }
  input.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === "," || e.key === " " || e.key === "Tab") && input.value.trim()) { if (e.key !== "Tab") e.preventDefault(); take() }
    else if (e.key === "Backspace" && !input.value && list.length) { list.pop(); draw() }
  })
  input.addEventListener("input", () => { if (/[\s,;]/.test(input.value)) take() })
  input.addEventListener("blur", take)
  box.addEventListener("mousedown", (e) => { if (e.target === box) { e.preventDefault(); input.focus() } })
  const set = (v) => { list = Array.isArray(v) ? [...v] : String(v ?? "").split(/[\s,;]+/).filter(Boolean); draw() }
  set(f.value)
  return {
    el: box, focusEl: input,
    get: () => { take(); return [...list] },
    set,
    check: () => { take(); return f.required !== false && !list.length ? "Needed" : list.some((v) => !ok(v)) ? "One of these isn't an email address" : null },
  }
}
/** a value to copy, shown once (a key, a sign-in link) */
function copyField(f) {
  const box = el("div", "sh-copy", `<code></code><button type="button" class="sh-btn ghost sm">${icon("copy", 14)}<span>Copy</span></button>`)
  box.querySelector("code").textContent = f.value ?? ""
  const b = box.querySelector("button")
  b.onclick = async () => { try { await navigator.clipboard.writeText(f.value ?? ""); b.querySelector("span").textContent = "Copied" } catch { b.querySelector("span").textContent = "Select it and copy" } }
  return { el: box, focusEl: b, get: () => f.value, set: () => {} }
}

/* ---------- floating: a list or panel under an element on the sheet ---------- */

/** keeps `p` under `anchor` while shown: in the dialog itself (outside it everything is inert) and fixed, so the
 *  sheet's scrolling body doesn't clip it and it overlays what's below instead of pushing it. match: as wide as it */
export function floating(anchor, p, { match = false } = {}) {
  style()
  p.classList.add("sh-float")
  p.hidden = true
  let on = false, ro = null
  const place = () => {
    if (!on) return
    if (!anchor.isConnected) return api.hide()
    const a = anchor.getBoundingClientRect()
    if (match) p.style.width = `${a.width}px`
    const r = p.getBoundingClientRect()
    let y = a.bottom + 6
    if (y + r.height > innerHeight - 8 && a.top - r.height - 6 > 8) y = a.top - r.height - 6
    p.style.left = `${Math.round(Math.max(8, Math.min(a.left, innerWidth - r.width - 8)))}px`
    p.style.top = `${Math.round(Math.max(8, y))}px`
  }
  const onScroll = (e) => { if (!p.contains(e.target)) place() }
  const api = {
    show() {
      if (on) return place()
      on = true
      ;(anchor.closest("dialog") ?? document.body).append(p)
      p.hidden = false
      document.addEventListener("scroll", onScroll, true)
      addEventListener("resize", place)
      ro = new ResizeObserver(() => requestAnimationFrame(place))
      ro.observe(anchor)
      place()
    },
    hide() {
      if (!on) return
      on = false
      p.hidden = true
      document.removeEventListener("scroll", onScroll, true)
      removeEventListener("resize", place)
      ro?.disconnect()
    },
    remove() { api.hide(); p.remove() },
    place,
    get on() { return on },
  }
  return api
}

/* ---------- the brand: the workspace's colour, everywhere ---------- */

const INK = [20, 20, 22], WHITE = [255, 255, 255]
const isHex = (s) => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s.trim())
const rgbOf = (h) => { const n = parseInt(h.trim().slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255] }
const hexOf = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const darken = (c, until) => { let x = c; for (let k = 0; k < 20 && !until(x); k++) x = x.map((v) => v * 0.9); return x }

/** sets the brand. A button's label (14px) needs 4.5:1, so it's white or ink, whichever reads better on it; when
 *  neither reaches 4.5:1 the button's fill (--brand-fill) is darkened until white does, and rings and progress keep the
 *  raw colour. --brand-ink is a copy that reads as text on white, for a picked option's words */
export function setBrand(hex) {
  const c = isHex(hex) ? rgbOf(hex) : INK
  const w = contrast(c, WHITE), k = contrast(c, INK)
  let fill = c, on = w >= k ? "#fff" : "#141416"
  if (Math.max(w, k) < 4.5) { fill = darken(c, (x) => contrast(x, WHITE) >= 4.5); on = "#fff" }
  const r = document.documentElement.style
  r.setProperty("--brand", hexOf(c))
  r.setProperty("--brand-fill", hexOf(fill))
  r.setProperty("--on-brand", on)
  r.setProperty("--brand-ink", hexOf(darken(c, (x) => contrast(x, WHITE) >= 4.5)))
}

const sampled = new Map() // logo URL -> its colour, or null
/** a logo's own colour: its most common saturated hue, weighted towards the vivid, ignoring white, black and greys.
 *  null when it has too little colour to call (a black-and-white mark keeps the ink) */
function fromLogo(url) {
  if (!sampled.has(url)) sampled.set(url, new Promise((res) => {
    const img = new Image()
    img.onload = () => {
      try {
        const N = 48
        const cv = Object.assign(document.createElement("canvas"), { width: N, height: N })
        const g = cv.getContext("2d", { willReadFrequently: true })
        g.drawImage(img, 0, 0, N, N)
        const px = g.getImageData(0, 0, N, N).data
        const bins = new Map()
        let solid = 0, vivid = 0
        for (let k = 0; k < px.length; k += 4) {
          if (px[k + 3] < 160) continue
          solid++
          const r = px[k] / 255, gg = px[k + 1] / 255, b = px[k + 2] / 255
          const max = Math.max(r, gg, b), min = Math.min(r, gg, b), l = (max + min) / 2, dd = max - min
          const s = dd === 0 ? 0 : dd / (1 - Math.abs(2 * l - 1))
          if (s < 0.3 || l < 0.12 || l > 0.9) continue
          vivid++
          const h = dd === 0 ? 0 : max === r ? ((gg - b) / dd + 6) % 6 : max === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4
          const bin = Math.round(h * 3) % 18
          const w = s * (1 - Math.abs(l - 0.5))
          const e = bins.get(bin) ?? { w: 0, c: [0, 0, 0] }
          e.w += w
          e.c = e.c.map((v, j) => v + px[k + j] * w)
          bins.set(bin, e)
        }
        if (!solid || vivid / solid < 0.04) return res(null)
        const top = [...bins.values()].sort((a, b) => b.w - a.w)[0]
        res(hexOf(top.c.map((v) => v / top.w)))
      } catch { res(null) }
    }
    img.onerror = () => res(null)
    img.src = url
  }))
  return sampled.get(url)
}
let brandSeq = 0
/** the workspace's brand: its settings' accent, else its logo's colour, else ink */
export async function applyBrand({ accent = null, logo = null } = {}) {
  const my = ++brandSeq
  const hex = isHex(accent) ? accent.trim() : logo ? await fromLogo(logo) : null
  if (my === brandSeq) setBrand(hex)
}

/* ---------- styles ---------- */

const CSS = `
:root { --brand: #141416; --brand-fill: #141416; --on-brand: #fff; --brand-ink: #141416;
  --brand-soft: color-mix(in srgb, var(--brand) 9%, #fff); --brand-ring: color-mix(in srgb, var(--brand) 18%, transparent);
  --sh-top: min(12vh, 96px); }
/* anchored to the top: a step that grows (results, a field appearing) grows downwards, and the sheet never jumps */
.sh { position: fixed; inset: 0; margin: var(--sh-top) auto auto; padding: 0; border: 0; background: none; overflow: visible; height: fit-content;
  width: min(var(--sh-w, 540px), calc(100vw - 32px)); max-width: none; max-height: none; color: var(--ink, #141416);
  font: 400 14px/1.45 var(--sans, system-ui); }
.sh[data-size="small"] { --sh-w: 440px; } .sh[data-size="wide"] { --sh-w: 620px; } .sh[data-size="tall"] { --sh-w: 780px; } .sh[data-size="stage"] { --sh-w: 860px; }
/* the page behind a sheet dims toward its own ground: a soft ink wash on the light page, black on the dark one (the
   turned colour was a pale wash there: 12-02, Shane: "the overlay behind it dark or light based on the mode") */
.sh::backdrop { /* dark already */ background: rgba(20,20,22,.32); animation: sh-fade .2s ease-out; }
@media (prefers-color-scheme: dark) { .sh::backdrop { /* dark already */ background: rgba(0,0,0,.62); } }
.sh.out::backdrop { animation: sh-unfade .15s ease-in forwards; }
.sh-card { position: relative; background: var(--card, #fff); border-radius: 18px; overflow: hidden;
  box-shadow: 0 0 0 1px rgba(20,20,22,.06), 0 2px 6px rgba(20,20,22,.04), 0 30px 70px -24px rgba(20,20,22,.42);
  animation: sh-in .26s var(--ease, ease) both; }
.sh.out .sh-card { animation: sh-away .15s ease-in forwards; }
@keyframes sh-in { from { opacity: 0; transform: translateY(8px) scale(.985); } }
@keyframes sh-away { to { opacity: 0; transform: translateY(6px) scale(.99); } }
@keyframes sh-fade { from { opacity: 0; } } @keyframes sh-unfade { to { opacity: 0; } }
.sh-load { position: absolute; inset: 0 0 auto; height: 2px; z-index: 3; overflow: hidden; opacity: 0; transition: opacity .2s; pointer-events: none; }
.sh.busy .sh-load { opacity: 1; }
.sh-load::after { content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 38%; border-radius: 2px; background: var(--brand); }
.sh.busy .sh-load::after { animation: sh-run 1.1s var(--ease, ease) infinite; }
@keyframes sh-run { from { transform: translateX(-100%); } to { transform: translateX(270%); } }
.sh-x { position: absolute; top: 18px; right: 16px; z-index: 2; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 9px; background: none; color: var(--ink-3, #75747b); display: grid; place-items: center; cursor: pointer; transition: background .15s, color .15s; }
.sh-x:hover { background: rgba(20,20,22,.05); color: var(--ink); }
.sh-x:focus-visible, .sh-back:focus-visible { outline: 2px solid var(--brand); outline-offset: 0; }
.sh.no-x .sh-x { display: none; }
.sh-stage { display: grid; overflow: hidden; transition: height .22s var(--ease, ease); }
.sh-step { grid-area: 1 / 1; align-self: start; min-width: 0; display: flex; flex-direction: column; max-height: calc(100dvh - var(--sh-top) - 24px); }
/* a step change: the old one fades out first, then the new one rises in; never both at once */
.sh-step.leave { pointer-events: none; animation: sh-leave .09s linear forwards; }
.sh-step.enter.fwd { animation: sh-from-r .2s var(--ease, ease) .07s both; } .sh-step.enter.back { animation: sh-from-l .2s var(--ease, ease) .07s both; }
@keyframes sh-from-r { from { opacity: 0; transform: translateX(8px); } } @keyframes sh-from-l { from { opacity: 0; transform: translateX(-8px); } }
@keyframes sh-leave { to { opacity: 0; } }
.sh-step.sent { pointer-events: none; }
.sh-step.sent .sh-btn.main, .sh-step.sent .sh-btn.danger { opacity: .72; }

/* the head: [back] title [kicker] on one row, the close button level with it */
.sh-head { padding: 18px 58px 0 24px; display: flex; flex-direction: column; gap: 6px; }
.sh-step.confirm .sh-head { padding-right: 24px; }
.sh-row { display: flex; align-items: center; gap: 10px; min-height: 32px; min-width: 0; }
.sh-back { flex: none; width: 30px; height: 30px; margin-left: -8px; margin-right: -4px; padding: 0; border: 0; border-radius: 9px; background: none; color: var(--ink-3, #75747b); display: grid; place-items: center; cursor: pointer; transition: background .15s, color .15s, transform .15s; }
.sh-back:hover { background: rgba(20,20,22,.05); color: var(--ink); transform: translateX(-1px); }
.sh-title { margin: 0; min-width: 0; font: 600 19px/1.25 var(--sans); letter-spacing: -.018em; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sh-step.confirm .sh-title { white-space: normal; text-wrap: balance; }
.sh-kick { flex: none; display: inline-flex; align-items: center; gap: 6px; max-width: 60%; height: 26px; padding: 0 10px 0 7px; border-radius: 999px; background: var(--brand-soft); color: var(--brand-ink); font: 500 13px/1 var(--sans); }
.sh-kick b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sh-kick svg, .sh-kick img, .sh-kick .head { flex: none; }
.sh-lede { margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--ink-3, #75747b); text-wrap: pretty; }
.sh-link { display: inline-flex; align-items: center; gap: 8px; width: fit-content; margin-top: 8px; padding: 8px 12px; border: 1px solid var(--line, #e6e5e1); border-radius: 10px; color: var(--ink); font: 550 13.5px var(--sans); text-decoration: none; transition: border-color .15s, background .15s; }
.sh-link:hover { border-color: var(--line-2, #d3d1ca); background: var(--page, #fcfbf9); } .sh-link > svg:last-child { color: var(--ink-3); }
.sh-body { padding: 18px 24px 4px; display: flex; flex-direction: column; gap: 18px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
/* a step with no foot (a pick) still ends with room under its last option */
.sh-step:not(:has(> .sh-foot)) .sh-body { padding-bottom: 24px; }
.sh-foot { display: flex; align-items: center; gap: 8px; padding: 20px 24px; }
.sh-step.confirm .sh-foot { padding-top: 22px; }
.sh-step.scrolls .sh-foot { box-shadow: 0 -1px 0 var(--line, #e6e5e1); }
.sh-grow { flex: 1; min-width: 0; }
.sh-err { font-size: 12.5px; line-height: 1.35; color: var(--bad, #b42318); }
.sh-ask { font: 500 13.5px var(--sans); color: var(--ink); animation: sh-pop .18s var(--ease, ease); }
.sh-btn { height: 36px; padding: 0 16px; border: 0; border-radius: 10px; font: 550 14px/1 var(--sans); display: inline-flex; align-items: center; justify-content: center; gap: 7px; white-space: nowrap; cursor: pointer; transition: background .15s, color .15s, box-shadow .15s, transform .1s, opacity .15s; }
.sh-btn:active { transform: scale(.98); }
.sh-btn:disabled { opacity: .4; cursor: default; transform: none; }
.sh-btn:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.sh-btn.main { background: var(--brand-fill); color: var(--on-brand); box-shadow: inset 0 1px 0 rgba(255,255,255,.14), 0 1px 2px rgba(20,20,22,.16); }
.sh-btn.main:hover:not(:disabled) { background: color-mix(in srgb, var(--brand-fill) 88%, #fff); }
.sh-btn.danger { background: var(--bad, #b42318); color: #fff; } .sh-btn.danger:hover:not(:disabled) { background: #9f1f15; }
.sh-btn.danger:focus-visible { outline-color: var(--bad, #b42318); }
.sh-btn.ghost { background: none; color: var(--ink-3, #75747b); } .sh-btn.ghost:hover { background: rgba(20,20,22,.05); color: var(--ink); }
.sh-btn.sm { height: 30px; padding: 0 10px; font-size: 13px; border-radius: 8px; }
.sh-alt { display: inline-flex; align-items: center; gap: 7px; height: 36px; border: 0; background: none; padding: 0 10px; margin-left: -10px; border-radius: 10px; font: 500 13.5px var(--sans); color: var(--ink-2, #44434a); cursor: pointer; transition: background .15s, color .15s; white-space: nowrap; }
.sh-alt:hover { background: rgba(20,20,22,.05); color: var(--ink); }
.sh-alt:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }

/* fields */
.sh-f { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.sh-l { display: flex; align-items: baseline; gap: 8px; font: 500 13px/1.3 var(--sans); color: var(--ink-2, #44434a); }
.sh-l em { margin-left: auto; font-style: normal; font-weight: 400; font-size: 12px; color: var(--ink-4, #a9a8ae); }
.sh-h { font-size: 12px; line-height: 1.4; color: var(--ink-3, #75747b); }
.sh-f.bad > .sh-h { color: var(--bad, #b42318); }
.sh-in { width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--line, #e6e5e1); border-radius: 10px; background: var(--card, #fff); font: 400 14px/1.4 var(--sans); color: var(--ink); outline: none; transition: border-color .15s, box-shadow .15s; }
.sh-in.mono { font-family: var(--mono, ui-monospace, monospace); font-size: 13.5px; }
textarea.sh-in { height: auto; min-height: 88px; padding: 10px 12px; line-height: 1.5; resize: none; display: block; }
textarea.sh-in.tall { min-height: 320px; font-size: 13.5px; }
.sh-in::placeholder, .sh-box input::placeholder { color: var(--ink-4, #a9a8ae); }
.sh-in:hover, .sh-box:hover { border-color: var(--line-2, #d3d1ca); }
.sh-in:focus, .sh-box:focus-within { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-ring); }
.sh-f.bad .sh-in, .sh-f.bad .sh-box, .sh-f.bad .ui-sel { border-color: var(--bad, #b42318); }
.sh-f.hero { gap: 0; }
.sh-hero { display: block; width: 100%; margin: 0; padding: 0; border: 0; background: none; outline: none; resize: none; overflow: hidden;
  font: 650 26px/1.25 var(--sans); letter-spacing: -.025em; color: var(--ink); caret-color: var(--brand); }
.sh-hero::placeholder { color: #c3c2c7; }
.sh-f.hero.bad .sh-hero::placeholder { color: color-mix(in srgb, var(--bad, #b42318) 55%, #fff); }
.sh-f .ui-sel { min-height: 40px; border-radius: 10px; }
.sh-static { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font: 500 14px var(--sans); color: var(--ink); }
.sh-seg { display: flex; gap: 2px; padding: 3px; border-radius: 11px; background: rgba(20,20,22,.05); }
.sh-seg button { flex: 1; min-width: 0; height: 32px; padding: 0 10px; border: 0; border-radius: 8px; background: none; font: 500 13.5px var(--sans); color: var(--ink-3, #75747b); display: inline-flex; align-items: center; justify-content: center; gap: 7px; cursor: pointer; transition: background .18s, color .18s, box-shadow .18s; }
.sh-seg button:hover { color: var(--ink); }
.sh-seg button[aria-checked="true"] { background: var(--card, #fff); color: var(--ink); box-shadow: 0 1px 2px rgba(20,20,22,.12), 0 0 0 .5px rgba(20,20,22,.06); }
.sh-seg button:focus-visible, .sh-chip:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }
.sh-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sh-chip { height: 32px; max-width: 100%; padding: 0 12px; border: 1px solid var(--line, #e6e5e1); border-radius: 999px; background: var(--card, #fff); font: 450 13.5px var(--sans); color: var(--ink-2, #44434a); display: inline-flex; align-items: center; gap: 6px; cursor: pointer; transition: border-color .15s, background .15s, color .15s; }
.sh-chip > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sh-chip:hover { border-color: var(--line-2, #d3d1ca); color: var(--ink); }
.sh-chip[aria-checked="true"], .sh-chip[aria-pressed="true"] { border-color: var(--brand); background: var(--brand-soft); color: var(--brand-ink); }
.sh-ck { display: none; margin-left: -2px; } .sh-chip[aria-pressed="true"] .sh-ck { display: inline-flex; }
.sh-ci { display: inline-flex; align-items: center; } .sh-ci img.ui-logo { width: 16px; height: 16px; }
.sh-box { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 40px; padding: 5px 6px; border: 1px solid var(--line, #e6e5e1); border-radius: 10px; background: var(--card, #fff); cursor: text; transition: border-color .15s, box-shadow .15s; }
.sh-box input { flex: 1; min-width: 150px; height: 28px; padding: 0 6px; border: 0; outline: none; background: none; font: 400 14px var(--sans); color: var(--ink); }
.sh-tag { display: inline-flex; align-items: center; gap: 2px; height: 28px; max-width: 100%; padding: 0 3px 0 10px; border-radius: 8px; background: var(--col, #f1efea); font-size: 13px; color: var(--ink); animation: sh-pop .18s var(--ease, ease); }
.sh-tag > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sh-tag.bad { background: var(--bad-soft, #fde8e6); color: var(--bad, #b42318); }
.sh-tag button { width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px; background: none; color: inherit; opacity: .55; display: grid; place-items: center; cursor: pointer; }
.sh-tag button:hover { opacity: 1; background: rgba(20,20,22,.06); }
@keyframes sh-pop { from { opacity: 0; transform: scale(.9); } }
.sh-copy { display: flex; align-items: center; gap: 8px; padding: 5px 5px 5px 12px; border: 1px solid var(--line, #e6e5e1); border-radius: 10px; background: var(--page, #fbfaf8); }
.sh-copy code { flex: 1; min-width: 0; overflow-x: auto; white-space: nowrap; font: 13px/1.6 var(--mono, ui-monospace, monospace); color: var(--ink); }

/* option cards */
.sh-opts { display: flex; flex-direction: column; gap: 8px; }
.sh-opts.grid { display: grid; grid-template-columns: 1fr 1fr; }
.sh-oh { margin: 10px 2px -2px; font-size: 12px; font-weight: 550; color: var(--ink-3, #8a8984); animation: sh-rise .3s var(--ease, ease) both; animation-delay: calc(var(--n, 0) * 16ms); }
.sh-opts.grid .sh-opt:last-child:nth-child(odd) { grid-column: 1 / -1; }
.sh-opts.tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.sh-opts.tiles .sh-opt:last-child:nth-child(3n + 1) { grid-column: 1 / -1; }
.sh-opts.tiles .sh-opt:last-child:nth-child(3n + 2) { grid-column: span 2; }
.sh-opt { display: flex; align-items: center; gap: 12px; width: 100%; min-width: 0; padding: 11px 12px; border: 1px solid var(--line, #e6e5e1); border-radius: 13px; background: var(--card, #fff); font: inherit; color: var(--ink); text-align: left; cursor: pointer;
  transition: border-color .15s, background .15s, box-shadow .15s; animation: sh-rise .3s var(--ease, ease) both; animation-delay: calc(var(--n, 0) * 16ms); }
@keyframes sh-rise { from { opacity: 0; transform: translateY(4px); } }
.sh-opt:hover { border-color: var(--line-2, #d3d1ca); background: var(--page, #fcfbf9); }
.sh-opt:focus-visible { outline: none; border-color: color-mix(in srgb, var(--brand) 70%, #fff); box-shadow: 0 0 0 3px var(--brand-ring); }
.sh.ptr .sh-opt:focus-visible { border-color: var(--line, #e6e5e1); box-shadow: none; }
.sh.ptr .sh-opt:focus-visible:hover { border-color: var(--line-2, #d3d1ca); }
.sh-opt[aria-current="true"] { border-color: var(--brand); background: var(--brand-soft); }
.sh-opt[aria-disabled="true"] { opacity: .5; cursor: default; }
.sh-oi { flex: none; display: inline-grid; grid-auto-flow: column; place-items: center; gap: 2px; min-width: 36px; height: 36px; padding: 0 6px; border-radius: 10px; background: var(--col, #f4f3ef); color: var(--ink-2, #44434a); }
.sh-oi svg { width: 18px; height: 18px; } .sh-oi img.ui-logo { width: 18px; height: 18px; }
.sh-oi .head { display: block; }
.sh-ot { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sh-ot b { font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sh-ot small { font-size: 12.5px; line-height: 1.4; color: var(--ink-3, #75747b); }
.sh-opts.grid .sh-ot small, .sh-opts.tiles .sh-ot small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sh-go { flex: none; display: inline-flex; color: #c3c2c7; transition: color .15s, transform .15s; }
.sh-opt:hover .sh-go, .sh-opt:focus-visible .sh-go { color: var(--ink); transform: translateX(2px); }
.sh-kbd { flex: none; font: 500 11px/1 var(--sans); color: var(--ink-3, #75747b); padding: 3px 5px; border: 1px solid var(--line, #e6e5e1); border-radius: 5px; background: var(--card, #fff); }
.sh-opts.tiles .sh-opt { padding: 9px 10px; gap: 10px; border-radius: 11px; }
.sh-opts.tiles .sh-oi { min-width: 28px; height: 28px; padding: 0; border-radius: 8px; background: none; }
.sh-opts.tiles .sh-oi img.ui-logo { width: 20px; height: 20px; }
.sh-opts.tiles .sh-ot b { font-weight: 500; font-size: 13.5px; }
.sh-opts.tiles .sh-ot small { font-size: 11.5px; }

/* a list or panel floating under a field (sheet.js floating) */
.sh-float { position: fixed; z-index: 5; margin: 0; background: var(--card, #fff); border-radius: 12px; box-shadow: 0 0 0 1px rgba(20,20,22,.08), 0 12px 32px -10px rgba(20,20,22,.28); animation: sh-drop .14s var(--ease, ease); }
@keyframes sh-drop { from { opacity: 0; transform: translateY(-3px); } }

/* the creator's stage beside its step (creator.js): the picture on the left, the step on the right */
.sh-step.art { display: grid; grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; }
.sh-step.art > .sh-art { grid-row: 1 / -1; grid-column: 1; min-height: 520px; }
.sh-step.art > :not(.sh-art) { grid-column: 2; }

/* over the right-hand panel: the sheet is the panel, the full height of the screen, its foot at the bottom */
.sh.docked { inset: 0 0 0 auto; margin: 0; width: min(560px, 100vw); height: 100dvh; max-height: 100dvh; }
.sh.docked::backdrop { background: transparent; animation: none; }
.sh.docked .sh-card { height: 100%; border-radius: 0; display: flex; flex-direction: column; box-shadow: -1px 0 0 rgba(20,20,22,.06), -24px 0 48px -24px rgba(20,20,22,.3); animation-name: sh-dock; }
.sh.docked.out .sh-card { animation-name: sh-undock; }
@keyframes sh-dock { from { opacity: 0; transform: translateX(14px); } } @keyframes sh-undock { to { opacity: 0; transform: translateX(10px); } }
.sh.docked .sh-stage { flex: 1; min-height: 0; transition: none; }
.sh.docked .sh-step { max-height: 100dvh; height: 100%; }
.sh.docked .sh-step:not(.confirm) .sh-body { flex: 1; }
.sh.docked .sh-step.art { grid-template-columns: 1fr; grid-template-rows: 240px auto minmax(0, 1fr) auto; }
.sh.docked .sh-step.art > .sh-art { grid-row: 1; min-height: 0; }
.sh.docked .sh-step.art > :not(.sh-art) { grid-column: 1; }
.sh.docked .sh-x { top: 18px; }

/* a narrow screen: the sheet comes up from the bottom */
@media (max-width: 720px) {
  .sh-step.art { grid-template-columns: 1fr; grid-template-rows: 220px auto minmax(0, 1fr) auto; }
  .sh-step.art > .sh-art { grid-row: 1; min-height: 0; }
  .sh-step.art > :not(.sh-art) { grid-column: 1; }
}
@media (max-width: 560px) {
  .sh:not(.docked) { width: 100vw; inset: auto 0 0 0; margin: 0; }
  .sh:not(.docked) .sh-card { border-radius: 18px 18px 0 0; animation-name: sh-up; }
  @keyframes sh-up { from { transform: translateY(30px); opacity: 0; } }
  .sh-step { max-height: calc(100dvh - 16px); }
  .sh-opts.grid, .sh-opts.tiles { grid-template-columns: 1fr 1fr; }
  .sh-opts.grid { grid-template-columns: 1fr; }
  .sh-opts.tiles .sh-opt:last-child:nth-child(3n + 2) { grid-column: auto; }
  .sh-opts.tiles .sh-opt:last-child:nth-child(odd) { grid-column: 1 / -1; }
  .sh-foot { padding-bottom: max(18px, env(safe-area-inset-bottom)); }
  .sh-step:not(:has(> .sh-foot)) .sh-body { padding-bottom: max(24px, env(safe-area-inset-bottom)); }
}
@media (prefers-reduced-motion: reduce) {
  .sh-card, .sh::backdrop, .sh-step.enter, .sh-step.leave, .sh-opt, .sh-tag, .sh-float, .sh-ask { animation: none !important; }
  .sh-stage { transition: none; }
}
`
let styled = false
function style() {
  if (styled) return
  styled = true
  document.head.append(Object.assign(document.createElement("style"), { id: "sh-css", textContent: CSS }))
}
// the brand's tokens are needed before any sheet opens (buttons and focus rings use them across the app)
if (typeof document !== "undefined") queueMicrotask(style)
