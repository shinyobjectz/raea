// One layout for every thing's details in the panel (a form, an agent, a library item, a sync), so they all read the
// same: a head (its icon, its name, editable in place where the API allows, and one status line), its facts as label and
// value (each with at most one quiet action), a few titled sections, and a foot with its actions (delete on the left,
// alone and red; the main action last). details() returns what panel.show takes; the page wires its own data- hooks.
//   details({ kind, icon, name, edit, status, top, facts, sections, foot }) -> { title, sub, body, act }
//     kind      the small line above it all ("Form · Web form")
//     icon      HTML for the head's tile (a logo(), a head, an icon()); name: its name; edit: true makes the name an
//               input (#dt-name; wire it with wireName)
//     status    HTML under the name; top: HTML above the head (a preview, an agent's look)
//     facts     [[label, valueHtml, action?]] with action { label, icon, attr }; null rows are skipped
//     sections  [{ title, count?, action?, html }]; null sections are skipped
//     foot      { danger?: { label, attr, disabled?, title? }, buttons: [{ label, icon, attr, primary? }] }
import { icon, copy } from "/ui.js"
import { esc } from "/app.js"

const btn = (a, cls) => `<button class="${cls}" ${a.attr ?? ""}${a.disabled ? " disabled" : ""}${a.title ? ` title="${esc(a.title)}"` : ""}>${a.icon ? icon(a.icon, 15) : ""}<span>${esc(a.label)}</span></button>`

export function details({ kind = "", icon: ic = "", name = "", edit = false, status = "", top = "", facts = [], sections = [], foot = null }) {
  const head = name || ic || status ? `<div class="dt-head">${ic ? `<span class="dt-ic">${ic}</span>` : ""}<div class="dt-hm">
      ${name ? (edit ? `<input class="dt-name" id="dt-name" value="${esc(name)}" maxlength="200" aria-label="Name" spellcheck="false">` : `<h3 class="dt-name">${esc(name)}</h3>`) : ""}
      ${status ? `<div class="dt-status">${status}</div>` : ""}</div></div>` : ""
  const rows = facts.filter(Boolean)
  const factsHtml = rows.length ? `<dl class="dt-facts">${rows.map(([k, v, a]) => `<div><dt>${esc(k)}</dt><dd><span class="dt-v">${v}</span>${a ? btn(a, "dt-act") : ""}</dd></div>`).join("")}</dl>` : ""
  const secs = sections.filter(Boolean).map((s) => `<section class="dt-sec"><div class="dt-sh"><span>${esc(s.title)}</span>${s.count ? `<small>${s.count}</small>` : ""}${s.action ? btn(s.action, "dt-act") : ""}</div>${s.html}</section>`).join("")
  const act = foot ? `<div class="dt-foot">${foot.danger ? btn({ icon: "trash", ...foot.danger }, "dt-danger") : ""}<span class="grow"></span>${(foot.buttons ?? []).filter(Boolean).map((b) => btn(b, `dt-btn${b.primary ? " primary" : ""}`)).join("")}</div>` : null
  return { title: kind, sub: "", body: `<div class="dt">${top}${head}${factsHtml}${secs}</div>`, act }
}

/** a status pill: tone "ok" (live, approved), "wait" (paused, draft), "bad", or none */
export const pill = (text, tone = "") => `<span class="pill${tone ? ` ${tone}` : ""}">${esc(text)}</span>`

/** a value to copy (a link, an address), with Copy and, for a link, Open */
export const copyRow = (value, open = false) => `<div class="dt-copy"><code title="${esc(value)}">${esc(value)}</code><button class="dt-ib" data-copy="${esc(value)}" title="Copy" aria-label="Copy">${icon("copy", 15)}</button>${open ? `<a class="dt-ib" href="${esc(value)}" target="_blank" rel="noopener" title="Open" aria-label="Open">${icon("external", 15)}</a>` : ""}</div>`

/** wires a panel's copy rows */
export function wireCopies(el) { el.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => copy(b.dataset.copy, "Copied"))) }

/** the name, edited in place: Enter or leaving it saves, Esc puts it back */
export function wireName(el, current, save) {
  const n = el.querySelector("#dt-name")
  if (!n) return
  n.onkeydown = (e) => { if (e.key === "Enter") n.blur(); if (e.key === "Escape") { e.stopPropagation(); n.value = current; n.blur() } }
  n.onblur = () => { const v = n.value.trim(); if (!v) n.value = current; else if (v !== current) save(v) }
}

/** the Copy rows of a menu: one "Copy <thing>" row when there's one to copy, a "Copy" submenu once there are two or more */
export function copyMenu(rows) {
  const shown = rows.filter((r) => r && !r.hidden)
  if (shown.length < 2) return shown.map((r) => ({ ...r, label: `Copy ${r.label[0].toLowerCase()}${r.label.slice(1)}` }))
  return [{ label: "Copy", icon: "copy", items: shown }]
}
