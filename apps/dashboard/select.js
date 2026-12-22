// The dropdown: every list someone picks from that's too long for a row of chips (more than five or so), in one look.
//   select(o)          a button that shows its value and opens the list under itself; .value reads and sets it
//   pick(anchor, o)    the list alone, under an element: resolves the value picked (multi: the array), or null
// o: { title? (a line over the list: "Which board?"), options: [{ value, label, icon?, hint?, group?, disabled?, into? }] | load(force, at) -> { items, at?, error?, fix? },
//      value, multi?, placeholder?, name?, search? (default: past 5 options, or a synced list), note?, onChange?(v), drill? }
// input: an existing combobox that filters the list. filter(items, query) can match and rank it. signal cancels the picker.
// drill: a synced list of places inside places (folders). An option with into has a › that lists what's inside it
// (load is called with that option as at), and a Back row goes up again; Right and Left do the same from the keys.
// A synced list (load) shows when it was fetched and a Refresh row; its error (a connection missing or expired) and
// its empty state are said in the list itself, with what to do about them (fix: { label, href }).
// create(at): what can be made where the list is (at: the place gone into, or null at the top), as rows over Refresh:
// [{ key, label ("New folder in Inkwhorl UA"), hint? (under the row), say? (under its name field), placeholder?, make(name) -> the new option }]. A row turns into a name
// field with Create (Enter) and Esc; the tool's refusal is said under it, and the option made is the one picked.
// Keys: type to filter, Up and Down to move, Enter to pick (multi: to tick, and it stays open), Esc to close, Tab on.
// It looks like ui.js's menus (the same card, rows and icons) and opens in the top layer, so it shows over a dialog.
import { icon } from "/ui.js"

const CSS = `
.ui-sel { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 7px 10px 7px 12px; text-align: left;
  font: inherit; font-size: 14px; color: var(--ink, #141416); background: var(--card, #fff); border: 1px solid var(--line, #e6e5e1); border-radius: 10px; cursor: pointer; transition: border-color .15s, box-shadow .15s; }
.ui-sel:hover { border-color: var(--line-2, #c9c8c3); }
.ui-sel:focus-visible, .ui-sel[aria-expanded="true"] { outline: none; border-color: var(--brand, #141416); box-shadow: 0 0 0 3px var(--brand-ring, rgba(20,20,22,.16)); }
.ui-sel[disabled] { color: var(--ink-4, #a9a8ae); background: var(--page, #fbfaf8); cursor: default; }
.ui-sel-v { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; overflow: hidden; white-space: nowrap; }
.ui-sel-v > em { font-style: normal; overflow: hidden; text-overflow: ellipsis; }
.ui-sel-ph { color: var(--ink-4, #a9a8ae); }
.ui-sel-ic { display: inline-flex; flex: none; align-items: center; }
.ui-sel-ic img.ui-logo { width: 16px; height: 16px; }
.ui-sel-chev { flex: none; color: var(--ink-3, #75747b); display: inline-flex; transition: transform .15s; }
.ui-sel[aria-expanded="true"] .ui-sel-chev { transform: rotate(180deg); }
.ui-sel-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 6px; background: var(--col, #f1efea); font-size: 12.5px; flex: none; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
.ui-sel-more { color: var(--ink-3, #75747b); font-size: 12.5px; flex: none; }
.ui-sel-src { flex: none; display: inline-flex; color: var(--ink-3, #75747b); }

.ui-pop { position: fixed; inset: auto; margin: 0; z-index: 1001; display: flex; flex-direction: column; min-width: 240px; max-width: min(560px, calc(100vw - 16px));
  background: var(--card, #fff); border: 1px solid var(--line, #e6e5e1); border-radius: 10px; padding: 0; overflow: hidden; color: var(--ink, #141416);
  box-shadow: 0 2px 4px rgba(20,20,22,.05), 0 18px 40px -12px rgba(20,20,22,.3); font: 400 13.5px/1.3 var(--sans, ui-sans-serif, system-ui, sans-serif);
  opacity: 0; transform: scale(.98); transform-origin: var(--ui-origin, top left); transition: opacity .12s, transform .12s cubic-bezier(.16,1,.3,1); }
.ui-pop.on { opacity: 1; transform: none; }
.ui-pop-q[hidden] { display:none; }
.ui-pop-q { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border-bottom: 1px solid var(--line, #ecebe6); color: var(--ink-3, #75747b); }
.ui-pop .ui-pop-q input, .ui-pop .ui-pop-q input:focus { flex: 1; width: auto; min-width: 0; border: 0; border-radius: 0; outline: 0; padding: 0; font: inherit; font-size: 14px; color: var(--ink, #141416); background: none; box-shadow: none; }
.ui-pop-q input::placeholder { color: var(--ink-4, #a9a8ae); }
.ui-pop-q .ui-pop-n { font-size: 12px; font-variant-numeric: tabular-nums; }
.ui-pop-list { overflow-y: auto; padding: 4px; max-height: 300px; overscroll-behavior: contain; }
.ui-pop-g { padding: 8px 10px 4px; font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3, #75747b); }
.ui-opt { display: flex; align-items: center; gap: 10px; padding: 7px 10px 7px 8px; border-radius: 6px; cursor: default; }
.ui-opt[data-on] { background: var(--col, #f1efea); }
.ui-opt[aria-disabled="true"] { color: var(--ink-4, #a9a8ae); }
.ui-opt-ic { display: inline-flex; width: 18px; justify-content: center; flex: none; color: var(--ink-3, #75747b); }
.ui-opt-ic img.ui-logo { width: 16px; height: 16px; }
.ui-opt-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ui-opt-t b { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-opt-t small { font-size: 12px; color: var(--ink-3, #75747b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-opt-t mark { background: none; color: inherit; font-weight: 600; }
.ui-opt-ck { width: 16px; flex: none; display: inline-flex; justify-content: center; color: var(--ink, #141416); }
.ui-opt-box { width: 15px; height: 15px; flex: none; border: 1.5px solid #c9c8c3; border-radius: 4px; display: inline-grid; place-items: center; }
.ui-opt[aria-selected="true"] .ui-opt-box { background: var(--brand, #141416); border-color: var(--brand, #141416); color: var(--on-brand, #fff); }
.ui-pop-acts { position: sticky; bottom: -4px; margin: 4px -4px -4px; background: var(--card, #fff); box-shadow: 0 -1px 0 var(--line, #ecebe6); }
.ui-opt-act { color: var(--ink-2, #44434a); padding: 9px 14px 9px 12px; border-radius: 0; background: var(--card, #fff); }
.ui-make { padding: 8px 10px 9px 12px; display: flex; flex-direction: column; gap: 6px; }
.ui-make-row { display: flex; align-items: center; gap: 8px; }
.ui-make-row .ui-opt-ic { color: var(--ink-2, #44434a); }
.ui-pop .ui-make input, .ui-pop .ui-make input:focus { flex: 1; min-width: 0; height: 30px; padding: 0 9px; font: inherit; font-size: 13.5px; color: var(--ink, #141416); background: var(--card, #fff);
  border: 1px solid var(--brand, #141416); border-radius: 7px; outline: 0; box-shadow: 0 0 0 3px var(--brand-ring, rgba(20,20,22,.12)); }
.ui-make button { flex: none; height: 30px; padding: 0 11px; font: inherit; font-size: 12.5px; border-radius: 7px; cursor: pointer; }
.ui-make-go { border: 0; background: var(--brand-fill, #141416); color: var(--on-brand, #fff); }
.ui-make-go[disabled] { background: #c9c8c3; cursor: default; }
.ui-make-no { border: 1px solid var(--line, #e6e5e1); background: var(--card, #fff); color: var(--ink-2, #44434a); }
.ui-make small { font-size: 12px; color: var(--ink-3, #75747b); line-height: 1.4; padding-left: 28px; }
.ui-make small.bad { color: var(--bad, #b42318); }
.ui-opt-act[data-on] { background: var(--col, #f1efea); }
.ui-opt-act .ui-opt-t small { text-align: left; }
.ui-opt-in { flex: none; width: 26px; height: 26px; margin: -4px -4px -4px 0; border: 0; border-radius: 6px; background: none; color: var(--ink-3, #75747b); display: inline-grid; place-items: center; cursor: pointer; }
.ui-opt-in:hover { background: rgba(20,20,22,.06); color: var(--ink, #141416); }
.ui-opt-back { color: var(--ink-2, #44434a); border-bottom: 1px solid var(--line, #ecebe6); border-radius: 6px 6px 0 0; margin-bottom: 4px; }
.ui-pop-sep { height: 1px; background: var(--line, #ecebe6); margin: 4px 6px; }
.ui-pop-say { padding: 18px 16px; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; color: var(--ink-2, #44434a); }
.ui-pop-say b { font-weight: 600; font-size: 13.5px; color: var(--ink, #141416); display: flex; align-items: center; gap: 8px; }
.ui-pop-say p { margin: 0; font-size: 12.5px; color: var(--ink-3, #75747b); line-height: 1.45; }
.ui-pop-say a { font-size: 12.5px; color: var(--ink, #141416); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: #c9c8c3; }
.ui-pop-say.bad b { color: var(--bad, #b42318); }
.ui-pop-wait { padding: 16px; color: var(--ink-3, #75747b); font-size: 13px; display: flex; align-items: center; gap: 8px; }
.ui-pop-wait i { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--line, #e6e5e1); border-top-color: var(--ink-3, #75747b); animation: ui-spin .7s linear infinite; }
@keyframes ui-spin { to { transform: rotate(360deg); } }
.ui-pop-foot { display: flex; align-items: center; gap: 8px; padding: 7px 12px; border-top: 1px solid var(--line, #ecebe6); font-size: 12px; color: var(--ink-3, #75747b); }
.ui-pop-foot span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-pop-foot button { font: inherit; border: 0; background: var(--brand-fill, #141416); color: var(--on-brand, #fff); border-radius: 6px; padding: 4px 10px; cursor: pointer; }
`
let styled = false
function style() {
  if (styled) return
  styled = true
  const s = document.createElement("style")
  s.textContent = CSS
  document.head.append(s)
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const CHEV = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>`
const TICK = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`
const TICK_SM = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`
const SYNC = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/></svg>`
const INTO = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`
const BACK = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>`
const WARN = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>`

/** "just now", "4 min ago", "3 h ago", "2 d ago" */
export const since = (ms) => { if (!ms) return ""; const s = (Date.now() - ms) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago` }

/** the label with what was typed in bold */
function marked(label, q) {
  const i = q ? label.toLowerCase().indexOf(q) : -1
  if (i < 0) return esc(label)
  return `${esc(label.slice(0, i))}<mark>${esc(label.slice(i, i + q.length))}</mark>${esc(label.slice(i + q.length))}`
}

const topLayer = typeof HTMLElement !== "undefined" && "popover" in HTMLElement.prototype
let open = null // the one list open: { close }

/** the list, under an element: the value picked, or null (Esc, a click away) */
export function pick(anchor, o = {}) {
  style()
  open?.close(null)
  return new Promise((resolve) => {
    const multi = !!o.multi
    let chosen = multi ? new Set(o.value ?? []) : (o.value ?? null)
    let items = o.options ?? null
    let at = 0, error = null, fix = null, loading = false
    let q = o.input?.value ?? o.query ?? ""
    let active = -1
    let crumbs = [] // drill: the places gone into, the last the one listed
    let making = null // a create row turned into its name field: { act, name, busy, error }

    const pop = document.createElement("div")
    pop.className = "ui-pop"
    pop.setAttribute("role", "dialog")
    pop.setAttribute("aria-label", o.label ?? "Pick")
    const withSearch = () => !o.input && (o.search ?? (!!o.load || (items?.length ?? 0) > 5))
    pop.innerHTML = `${o.title ? `<div class="ui-pop-title" style="padding:8px 12px 2px;font-size:12px;font-weight:600;color:var(--ink-3,#75747b)">${esc(o.title)}</div>` : ""}<div class="ui-pop-q"${withSearch() ? "" : " hidden"}>${icon("search", 15)}<input type="text" autocomplete="off" spellcheck="false" aria-label="Search" role="combobox" aria-expanded="true" aria-autocomplete="list"><span class="ui-pop-n"></span></div>
      <div class="ui-pop-list" role="listbox"${multi ? ` aria-multiselectable="true"` : ""}></div><div class="ui-pop-foot" hidden></div>`
    const input = o.input ?? pop.querySelector("input"), list = pop.querySelector(".ui-pop-list"), foot = pop.querySelector(".ui-pop-foot"), count = pop.querySelector(".ui-pop-n")
    input.value = q
    const lid = `ui-pop-${Math.random().toString(36).slice(2, 8)}`
    list.id = lid
    input.setAttribute("aria-controls", lid)
    input.setAttribute("aria-expanded","true")

    /** the rows shown: the options that match, then (a synced list) Refresh */
    let rows = []
    const visible = () => {
      const t = q.trim().toLowerCase()
      if (t && o.filter) return o.filter(items ?? [],q.trim())
      return (items ?? []).filter((x) => !t || `${x.label} ${x.hint ?? ""} ${x.group ?? ""}`.toLowerCase().includes(t))
    }
    const draw = () => {
      const t = q.trim().toLowerCase()
      rows = []
      let h = ""
      if (crumbs.length) {
        const i = rows.push({ kind: "back" }) - 1
        const up = crumbs.length > 1 ? crumbs.at(-2).label : (o.top ?? "the top")
        h += `<div class="ui-opt ui-opt-back" role="option" id="${lid}-${i}" data-i="${i}" aria-selected="false"><span class="ui-opt-ic">${BACK}</span><span class="ui-opt-t"><b>${esc(crumbs.at(-1).label)}</b><small>Back to ${esc(up)}</small></span></div>`
      }
      if (loading && !items?.length) h = `<div class="ui-pop-wait"><i></i>Fetching the list…</div>`
      else if (error && !items?.length) h = `<div class="ui-pop-say bad"><b>${WARN}${esc(error)}</b>${fix?.text ? `<p>${esc(fix.text)}</p>` : ""}${fix?.href ? `<a href="${esc(fix.href)}">${esc(fix.label ?? "Fix it")}</a>` : ""}</div>`
      else {
        const shown = visible()
        let group = null
        // a list that couldn't be fetched again says so first, over what it shows instead
        if (error && items?.length) h += `<div class="ui-pop-say bad" style="padding:10px 12px;flex-direction:row;align-items:flex-start;gap:8px">${WARN}<span><b style="display:block">${esc(error)}</b><p>${at ? `Showing the list fetched ${esc(since(at))}.` : "Showing the options saved with the question."}${fix?.href ? ` <a href="${esc(fix.href)}">${esc(fix.label ?? "Fix it")}</a>` : ""}</p></span></div>`
        for (const x of shown) {
          if (x.group && x.group !== group) { group = x.group; h += `<div class="ui-pop-g" role="presentation">${esc(group)}</div>` }
          const sel = multi ? chosen.has(x.value) : chosen === x.value
          const i = rows.push({ kind: "opt", x }) - 1
          h += `<div class="ui-opt" role="option" id="${lid}-${i}" data-i="${i}" aria-selected="${sel}"${x.disabled ? ` aria-disabled="true"` : ""}>${multi ? `<span class="ui-opt-box">${sel ? TICK_SM : ""}</span>` : ""}${x.icon ? `<span class="ui-opt-ic">${x.icon}</span>` : ""}<span class="ui-opt-t"><b>${marked(x.label, t)}</b>${x.hint ? `<small>${esc(x.hint)}</small>` : ""}</span>${!multi ? `<span class="ui-opt-ck">${sel ? TICK : ""}</span>` : ""}${o.drill && x.into ? `<button type="button" class="ui-opt-in" data-in="${i}" tabindex="-1" title="Look inside" aria-label="Look inside ${esc(x.label)}">${INTO}</button>` : ""}</div>`
        }
        if (!shown.length) h += items?.length ? `<div class="ui-pop-say"><b>Nothing matches “${esc(q.trim())}”</b><p>Try fewer letters${o.load ? ", or refresh the list" : ""}.</p></div>` : `<div class="ui-pop-say"><b>${esc(o.empty ?? "Nothing here yet")}</b>${o.emptyHint ? `<p>${esc(o.emptyHint)}</p>` : ""}</div>`
      }
      // what can be made here, then Refresh, in one footer that stays at the bottom of the list
      const acts = o.create && !(error && !items?.length) ? (o.create(crumbs.at(-1) ?? null) ?? []) : []
      if (making && !acts.some((a) => a.key === making.act.key)) making = null
      let tail = "" // not foot: that name is the multi list's Done bar, used below
      for (const a of acts) {
        if (making?.act.key === a.key) {
          tail += `<div class="ui-make" data-make><div class="ui-make-row"><span class="ui-opt-ic">${icon("plus", 15)}</span><input type="text" autocomplete="off" spellcheck="false" maxlength="255" aria-label="${esc(a.label)}: its name" placeholder="${esc(a.placeholder ?? "Name")}" value="${esc(making.name)}"${making.busy ? " disabled" : ""}><button type="button" class="ui-make-go"${making.busy || !making.name.trim() ? " disabled" : ""}>${making.busy ? "Creating…" : "Create"}</button><button type="button" class="ui-make-no">Esc</button></div><small${making.error ? ` class="bad" role="alert"` : ""}${making.error || a.say ? "" : " hidden"}>${esc(making.error ?? a.say ?? "")}</small></div>`
          continue
        }
        const i = rows.push({ kind: "make", act: a }) - 1
        tail += `<div class="ui-opt ui-opt-act" role="option" id="${lid}-${i}" data-i="${i}" aria-selected="false"><span class="ui-opt-ic">${icon("plus", 15)}</span><span class="ui-opt-t"><b>${esc(a.label)}</b>${a.hint ? `<small>${esc(a.hint)}</small>` : ""}</span></div>`
      }
      if (o.load) {
        const i = rows.push({ kind: "refresh" }) - 1
        tail += `<div class="ui-opt ui-opt-act" role="option" id="${lid}-${i}" data-i="${i}" aria-selected="false"><span class="ui-opt-ic">${icon("refresh", 15)}</span><span class="ui-opt-t"><b>${loading ? "Refreshing…" : "Refresh"}</b><small>${esc(o.note ?? "")}${at ? `${o.note ? " · " : ""}fetched ${since(at)}` : ""}</small></span></div>`
      }
      if (tail) h += `<div class="ui-pop-acts">${tail}</div>`
      const typed = making && list.querySelector("[data-make] input") === document.activeElement
      list.innerHTML = h
      wireMake(typed)
      count.textContent = items?.length && q.trim() ? `${visible().length} of ${items.length}` : items?.length > 7 ? String(items.length) : ""
      if (multi) {
        foot.hidden = false
        foot.innerHTML = `<span>${chosen.size ? `${chosen.size} picked` : "Pick any"}</span><button type="button">Done</button>`
        foot.querySelector("button").onclick = () => close([...chosen])
      }
      if (active >= rows.length) active = rows.length - 1
      if (active < 0 || rows[active]?.x?.disabled) active = rows.findIndex((r) => r.kind === "opt" && !r.x.disabled && (multi ? true : r.x.value === chosen))
      if (active < 0) active = rows.findIndex((r) => r.kind === "opt" && !r.x.disabled)
      mark(false)
    }
    const mark = (scroll = true) => {
      list.querySelectorAll("[data-on]").forEach((e) => e.removeAttribute("data-on"))
      // a name being typed for a new place: no row is the one Enter picks
      if (making) { input.removeAttribute("aria-activedescendant"); return }
      const el = list.querySelector(`[data-i="${active}"]`)
      if (el) { el.setAttribute("data-on", ""); input.setAttribute("aria-activedescendant", el.id); if (scroll) el.scrollIntoView({ block: "nearest" }) }
      else input.removeAttribute("aria-activedescendant")
    }
    const move = (d) => {
      if (!rows.length) return
      let i = active
      for (let n = 0; n < rows.length; n++) {
        i = (i + d + rows.length) % rows.length
        if (rows[i].kind !== "opt" || !rows[i].x.disabled) break
      }
      active = i
      mark()
    }
    const choose = (i) => {
      const r = rows[i]
      if (!r) return
      if (r.kind === "refresh") return fetchList(true)
      if (r.kind === "make") { making = { act: r.act, name: q.trim(), busy: false, error: null }; draw(); return }
      if (r.kind === "back") return go(null)
      if (r.x.disabled) return
      if (!multi) return close(r.x.value)
      chosen.has(r.x.value) ? chosen.delete(r.x.value) : chosen.add(r.x.value)
      o.onToggle?.([...chosen])
      active = i
      draw()
    }
    /** the name field a create row turned into: typed into, Create (Enter), Esc; it takes the focus when it opens */
    function wireMake(hadFocus) {
      const box = list.querySelector("[data-make]")
      if (!box) return
      const field = box.querySelector("input"), go = box.querySelector(".ui-make-go")
      field.addEventListener("input", () => { making.name = field.value; making.error = null; go.disabled = !field.value.trim(); const say = box.querySelector("small"); say.className = ""; say.removeAttribute("role"); say.textContent = making.act.say ?? ""; say.hidden = !making.act.say })
      go.addEventListener("click", () => makeIt())
      box.querySelector(".ui-make-no").addEventListener("click", () => { making = null; draw(); input.focus({ preventScroll: true }) })
      if (!making.busy) {
        field.focus({ preventScroll: true })
        if (!hadFocus) field.setSelectionRange(field.value.length, field.value.length)
        box.scrollIntoView({ block: "nearest" })
      }
    }
    async function makeIt() {
      if (!making || making.busy || !making.name.trim()) return
      const m = making, at0 = crumbs.at(-1) ?? null
      m.busy = true
      m.error = null
      draw()
      try {
        const x = await m.act.make(m.name.trim())
        if (!document.contains(pop)) return
        // it joins the list it was made in, and it's the one picked
        if ((crumbs.at(-1) ?? null) === at0 && x) items = [x, ...(items ?? []).filter((y) => y.value !== x.value)]
        making = null
        return close(x?.value ?? null)
      } catch (e) {
        if (making !== m) return
        m.busy = false
        m.error = e?.message || String(e)
        if (document.contains(pop)) draw()
      }
    }
    /** drill: into an option (its places listed), or back up one (x null) */
    function go(x) {
      if (x) crumbs.push(x)
      else crumbs.pop()
      making = null
      q = ""
      input.value = ""
      items = null
      error = null
      active = -1
      loading = false
      fetchList(false)
    }
    async function fetchList(force) {
      if (!o.load || loading) return
      loading = true
      draw()
      const at0 = crumbs.at(-1) ?? null
      try {
        const r = await o.load(force, at0)
        // gone elsewhere meanwhile: this answer is for another place
        if ((crumbs.at(-1) ?? null) !== at0) return
        if (r.items) items = r.items
        at = r.at ?? Date.now()
        error = r.error ?? null
        fix = r.fix ?? null
      } catch (e) { error = e.message ?? String(e) }
      loading = false
      if (!document.contains(pop)) return
      pop.querySelector(".ui-pop-q").hidden = !withSearch()
      draw()
      place()
    }

    // where it opens: under the element (above it when there's no room), at least as wide as it
    const place = () => {
      const a = anchor.getBoundingClientRect(), W = innerWidth, H = innerHeight
      pop.style.minWidth = `${Math.max(240, Math.min(a.width, 560))}px`
      if(o.input) {
        pop.style.width = `${a.width}px`
        pop.style.maxHeight = `${Math.max(120,Math.max(H-a.bottom,a.top)-16)}px`
      }
      const r = pop.getBoundingClientRect()
      let x = o.align === "end" ? a.right - r.width : a.left, y = a.bottom + 6, origin = "top left"
      if (y + r.height > H - 8 && a.top - r.height - 6 > 8) { y = a.top - r.height - 6; origin = "bottom left" }
      pop.style.left = `${Math.max(8, Math.min(x, W - r.width - 8))}px`
      pop.style.top = `${Math.max(8, Math.min(y, H - r.height - 8))}px`
      pop.style.setProperty("--ui-origin", origin)
    }

    const onKey = (e) => {
      const k = e.key
      // the name field of a create row keeps its keys: Enter makes it, Esc goes back to the list, Tab moves inside
      if (making && e.target?.closest?.("[data-make]")) {
        if (k === "Escape") { e.preventDefault(); e.stopPropagation(); if (!making.busy) { making = null; draw(); input.focus({ preventScroll: true }) } }
        else if (k === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); e.stopPropagation(); makeIt() }
        return
      }
      if (k === "Escape") { e.preventDefault(); e.stopPropagation(); return close(multi ? [...chosen] : null, true) }
      if (k === "Tab") { close(multi ? [...chosen] : null, false); return }
      if (!pop.contains(document.activeElement) && document.activeElement !== anchor && document.activeElement !== input) return
      if (k === "ArrowDown") { e.preventDefault(); e.stopPropagation(); move(1) }
      else if (k === "ArrowUp") { e.preventDefault(); e.stopPropagation(); move(-1) }
      else if (k === "PageDown") { e.preventDefault(); move(8) }
      else if (k === "PageUp") { e.preventDefault(); move(-8) }
      else if (k === "Enter") { e.preventDefault(); e.stopPropagation(); choose(active) }
      else if (k === "ArrowRight" && o.drill && rows[active]?.x?.into && (!q || input.selectionStart === q.length)) { e.preventDefault(); go(rows[active].x) }
      else if (k === "ArrowLeft" && o.drill && crumbs.length && !q) { e.preventDefault(); go(null) }
      else if (k === " " && multi && document.activeElement !== input) { e.preventDefault(); choose(active) }
    }
    const onDown = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(multi ? [...chosen] : null, false) }
    const onScroll = (e) => { if (!pop.contains(e.target)) place() }
    function close(v, refocus = true) {
      if (!document.contains(pop)) return
      open = null
      removeEventListener("keydown", onKey, true)
      document.removeEventListener("pointerdown", onDown, true)
      document.removeEventListener("scroll", onScroll, true)
      removeEventListener("resize", place)
      try { if (topLayer) pop.hidePopover() } catch {}
      pop.remove()
      input.removeEventListener("input", typed)
      observer?.disconnect()
      o.signal?.removeEventListener("abort",abort)
      input.setAttribute("aria-expanded","false")
      input.removeAttribute("aria-controls")
      input.removeAttribute("aria-activedescendant")
      anchor.setAttribute?.("aria-expanded", "false")
      // the top layer gives focus back on its own a moment later (WebKit: to the dialog), so it's given again after
      if (refocus && document.contains(anchor)) { anchor.focus({ preventScroll: true }); requestAnimationFrame(() => document.contains(anchor) && anchor.focus({ preventScroll: true })) }
      resolve(v)
    }
    open = { close }

    const observer=o.input ? new ResizeObserver(place) : null
    observer?.observe(anchor)
    const abort=()=>close(null,false)
    o.signal?.addEventListener("abort",abort,{once:true})
    const typed=()=>{q=input.value; active=-1; list.scrollTop=0; draw(); place()}
    input.addEventListener("input",typed)
    list.addEventListener("pointermove", (e) => { const r = e.target.closest("[data-i]"); if (r && Number(r.dataset.i) !== active) { active = Number(r.dataset.i); mark(false) } })
    list.addEventListener("pointerdown", (e) => { if (!e.target.closest("[data-make]")) e.preventDefault() }) // the search keeps focus
    list.addEventListener("click", (e) => {
      // the way to fix a connection goes to Settings: the list and the dialog under it close first
      if (e.target.closest("a[href]")) { close(null, false); document.querySelectorAll("dialog[open]").forEach((d) => d.close("cancel")); return }
      if (e.target.closest("[data-make]")) return
      const into = e.target.closest("[data-in]")
      if (into) return go(rows[Number(into.dataset.in)]?.x)
      const r = e.target.closest("[data-i]")
      if (r) choose(Number(r.dataset.i))
    })
    // inside an open dialog it goes in the dialog (everything outside a modal dialog is inert, the top layer too), and
    // in the top layer, so the dialog's own scroll and edges don't clip it
    ;(anchor.closest("dialog") ?? document.body).append(pop)
    if (topLayer) { pop.popover = "manual"; pop.showPopover() }
    anchor.setAttribute?.("aria-expanded", "true")
    draw()
    place()
    requestAnimationFrame(() => pop.classList.add("on"))
    // a short list has no search box: the list itself takes the keys
    if (o.input || withSearch()) input.focus({ preventScroll: true })
    else { list.tabIndex = -1; list.style.outline = "none"; list.focus({ preventScroll: true }) }
    addEventListener("keydown", onKey, true)
    document.addEventListener("pointerdown", onDown, true)
    document.addEventListener("scroll", onScroll, true)
    addEventListener("resize", place)
    if (o.load) fetchList(false)
  })
}

/** a button that shows its value and opens the list; returns the button, whose .value reads and sets the value */
export function select(o = {}) {
  style()
  const multi = !!o.multi
  let value = multi ? [...(o.value ?? [])] : (o.value ?? "")
  let known = o.options ?? o.cached ?? [] // what labels and icons are known, for showing the value before a list loads
  const b = document.createElement("button")
  b.type = "button"
  b.className = "ui-sel"
  b.setAttribute("aria-haspopup", "listbox")
  b.setAttribute("aria-expanded", "false")
  if (o.name) b.name = o.name
  if (o.id) b.id = o.id
  if (o.label) b.setAttribute("aria-label", o.label)
  const inside = new Map() // drill: options seen inside places, by value
  const labelOf = (v) => known.find((x) => x.value === v) ?? inside.get(v) ?? (v ? { value: v, label: String(v) } : null)
  const show = () => {
    let inner
    if (multi) {
      const picked = value.map(labelOf).filter(Boolean)
      inner = picked.length ? `${picked.slice(0, 3).map((x) => `<span class="ui-sel-chip">${x.icon ? `<span class="ui-sel-ic">${x.icon}</span>` : ""}${esc(x.label)}</span>`).join("")}${picked.length > 3 ? `<span class="ui-sel-more">+${picked.length - 3}</span>` : ""}` : `<em class="ui-sel-ph">${esc(o.placeholder ?? "Pick any")}</em>`
    } else {
      const x = labelOf(value)
      inner = x && x.value !== "" ? `${x.icon ? `<span class="ui-sel-ic">${x.icon}</span>` : ""}<em>${esc(x.label)}</em>` : `<em class="ui-sel-ph">${esc((known.find((k) => k.value === "")?.label) ?? o.placeholder ?? "Pick one")}</em>`
    }
    b.innerHTML = `<span class="ui-sel-v">${inner}</span>${o.load ? `<span class="ui-sel-src" title="${esc(o.note ?? "A synced list")}">${SYNC}</span>` : ""}<span class="ui-sel-chev">${CHEV}</span>`
  }
  const set = (v, quiet) => {
    value = multi ? [...(v ?? [])] : (v ?? "")
    show()
    if (!quiet) { o.onChange?.(value); b.dispatchEvent(new Event("change", { bubbles: true })) }
  }
  const openList = async (query = "") => {
    if (b.disabled) return
    // what each place gone into lists is kept beside the rest, so a value picked inside one still shows its label
    const loadAndKeep = o.load ? async (force, at) => { const r = await o.load(force, at); if (r.items) { if (!at) known = r.items; for (const x of r.items) inside.set(x.value, x) } show(); return r } : undefined
    // what's made from the list is known like what it lists, so the value picked shows its label and item() has it
    const create = o.create ? (at) => (o.create(at) ?? []).map((a) => ({ ...a, make: async (name) => { const x = await a.make(name); if (x) { inside.set(x.value, x); if (!at && o.load) known = [x, ...known.filter((y) => y.value !== x.value)] } return x } })) : undefined
    const v = await pick(b, { ...o, options: o.load ? (known.length ? known : null) : known, load: loadAndKeep, create, value, query, onToggle: multi ? (vs) => set(vs) : undefined })
    if (v !== null && v !== undefined) set(v)
  }
  b.addEventListener("click", (e) => { e.preventDefault(); if (b.getAttribute("aria-expanded") !== "true") openList() })
  b.addEventListener("keydown", (e) => {
    if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); openList() }
    else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openList(e.key) }
  })
  Object.defineProperty(b, "value", { get: () => (multi ? [...value] : value), set: (v) => set(v, true), configurable: true })
  b.setOptions = (opts) => { known = opts; o.options = opts; inside.clear(); show() }
  /** the option picked, whole (its id, hint, path), or null */
  b.item = () => (multi ? null : (known.find((x) => x.value === value) ?? inside.get(value) ?? null))
  b.open = openList
  show()
  return b
}
