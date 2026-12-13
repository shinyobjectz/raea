// The fingerprints this Mac learned (raea.app only: `raea fingerprint`, kept in ~/.raea/fingerprints, read through the
// window's host: raea.app's host/fingerprint.ts). raea cloud's fingerprints are boards of references marked good and
// bad; the Mac's are models trained on the person's own renders and notes, each judging along axes. v2's Fingerprint
// page showed them (Shane 11-16: "how/when is the agent running the fingerprints model or training it"); v3's
// Fingerprints page shows them here, under the cloud's cards, while the open workspace is one on this computer.
//   each fingerprint: what it's for, whether it's the default (the one `raea check` and agents judge with), and its
//   axes: each one's state (holds a post back, advises, words only, waiting for labels), held-out score and labels
import { esc } from "/app.js"
import { thisMachine } from "/base.js"
import { toast } from "/ui.js"

const D = globalThis.raeaDesktop
const STATE = { gating: "Holds work back", advice: "Advises", words: "Words only", none: "Needs labels" }
let list = null // the Mac's fingerprints, once read
let open = null // the one shown with its axes: its status
let job = null

// experimental since 12-04 (docs/fingerprints.md): a Mac's fingerprints are trained models, shown only while the API
// says fingerprints' models are on (its boards list's fingerprint_models)
let allowed = false
export const allow = (on) => void (allowed = !!on)
/** whether this page has the Mac's fingerprints to show */
export const onMac = () => allowed && !!(D?.host && D?.onThisComputer?.())

/** the section's HTML, or "" until it's read (load() draws it again when it is) */
export function macSection() {
  if (!onMac() || !list) return ""
  if (!list.length) return `<section class="mfp" data-testid="mac-fingerprints"><h2>On this Mac</h2><p class="mfp-none">No fingerprint learned here yet. <code>raea fingerprint new</code> starts one from your renders and notes.</p></section>`
  const rows = list.map((f) => `<button type="button" class="mfp-row${open?.name === f.name ? " on" : ""}" data-mfp="${esc(f.name)}">
      <b>${esc(f.name)}</b>${f.default ? `<span class="mfp-def">Default</span>` : ""}
      <span class="mfp-about">${esc(f.about ?? "")}</span>
      <span class="mfp-n">${f.knows} of ${f.axes} axes judge</span></button>`).join("")
  return `<section class="mfp" data-testid="mac-fingerprints"><h2>On this Mac</h2><div class="mfp-list">${rows}</div>${open ? axesHtml(open) : ""}</section>`
}

function axesHtml(s) {
  const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)}%`)
  const rows = (s.axes ?? []).map((a) => `<tr><td><b>${esc(a.axis)}</b>${a.group ? `<span class="mfp-g">${esc(a.group)}</span>` : ""}</td><td>${esc(a.modality ?? "")}</td>
      <td class="mfp-st ${esc(a.state)}">${STATE[a.state] ?? esc(a.state)}</td><td>${pct(a.held_out)}</td><td>${a.labels?.[0] ?? 0} bad · ${a.labels?.[1] ?? 0} good</td><td class="mfp-why">${esc(a.why ?? "")}</td></tr>`).join("")
  const gate = s.gate ? `An axis holds work back once it has ${s.gate.labels_each} labels of each kind from ${s.gate.projects} projects and ranks ${pct(s.gate.held_out_auc)} right on work it never trained on.` : ""
  const line = job?.line ?? s.job?.line
  const can = (s.renders ?? 0) >= 4
  return `<div class="mfp-one">
    <div class="mfp-head"><b>${esc(s.name)}</b>${s.isDefault ? "" : `<button type="button" class="fp-add" data-mfp-use>Make default</button>`}
      <button type="button" class="fp-add" data-mfp-boot ${can && !s.job?.running ? "" : "disabled"} title="${can ? "Learn from your newest finished renders" : "Needs at least 4 finished renders over 6 seconds"}">Learn from renders</button>
      ${line ? `<span class="mfp-job">${esc(line)}</span>` : ""}</div>
    ${s.axes?.length ? `<table class="mfp-axes"><thead><tr><th>Axis</th><th>Sense</th><th>State</th><th>Held out</th><th>Labels</th><th>Why</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="mfp-none">No axes yet.</p>`}
    <p class="mfp-gate">${esc(gate)}${s.machine && !s.machine.raea ? " This Mac's raea can't run fingerprints: update raea." : ""}</p></div>`
}

/** the Mac's list read (and the open one's status), then `draw` to show it */
export async function load(draw) {
  if (!onMac()) return
  try {
    list = await D.host("fingerprint", { op: "list" })
    if (!open && list.length) open = await D.host("fingerprint", { fp: (list.find((f) => f.default) ?? list[0]).name })
  } catch (e) {
    list = []
    console.error("raea: the Mac's fingerprints", e)
  }
  draw()
}

/** the Mac's fingerprints as read so far (null until load() has), for Libraries' sidebar */
export const macList = () => (onMac() ? list : null)

/** one of the Mac's fingerprints as its own page (#/fingerprints/mac~<name>, opened from Libraries): read now */
export async function show(name) {
  if (!onMac()) return null
  if (!list) await load(() => {})
  open = await D.host("fingerprint", { fp: name }).catch(() => null)
  return open
}

/** that page's HTML: what it's for, then its axes and buttons (wire() makes them work) */
export function onePage() {
  if (!open) return `<p class="mfp-none">That fingerprint isn't on ${thisMachine} any more.</p>`
  const f = list?.find((x) => x.name === open.name)
  return `<section class="mfp" data-testid="mac-fingerprint"><p class="mfp-about1">${esc(f?.about ?? "")}${f?.default ? ` <span class="mfp-def">Default</span>` : ""}</p>${axesHtml(open)}</section>`
}

/** the section's buttons */
export function wire(root, draw) {
  root.querySelectorAll("[data-mfp]").forEach((b) => (b.onclick = async () => {
    open = await D.host("fingerprint", { fp: b.dataset.mfp }).catch((e) => (toast(e.message), open))
    draw()
  }))
  root.querySelector("[data-mfp-use]")?.addEventListener("click", async () => {
    try {
      open = await D.host("fingerprint", { op: "use", fp: open.name })
      list = await D.host("fingerprint", { op: "list" })
      toast(`${open.name} judges your work now`)
    } catch (e) { toast(e.message) }
    draw()
  })
  root.querySelector("[data-mfp-boot]")?.addEventListener("click", async () => {
    try {
      job = await D.host("fingerprint", { op: "bootstrap", fp: open.name })
      draw()
      follow(draw)
    } catch (e) { toast(e.message) }
  })
}

/** a learning run's last line, until it ends (the host keeps the job; its status says where it is) */
async function follow(draw) {
  for (let i = 0; i < 2000; i++) {
    await new Promise((ok) => setTimeout(ok, 1500))
    const s = await D.host("fingerprint", { fp: open?.name }).catch(() => null)
    if (!s) return
    open = s
    job = s.job ?? null
    draw()
    if (!s.job?.running) {
      list = await D.host("fingerprint", { op: "list" }).catch(() => list)
      return draw()
    }
  }
}

export const MAC_FP_CSS = `
.mfp { margin: 28px 0 8px; }
.mfp h2 { font-size: 13px; font-weight: 600; color: var(--ink-2); margin: 0 0 10px; }
.mfp-list { display: flex; flex-direction: column; gap: 2px; }
.mfp-row { display: flex; align-items: baseline; gap: 10px; text-align: left; padding: 8px 10px; border-radius: 8px; background: none; border: 0; cursor: pointer; color: var(--ink-2); font: inherit; font-size: 13px; }
.mfp-row:hover, .mfp-row.on { background: var(--col, rgba(127,127,127,.12)); }
.mfp-def { font-size: 11px; padding: 1px 6px; border-radius: 99px; background: var(--ink-1, #222); color: var(--bg, #fff); }
.mfp-about { flex: 1; min-width: 0; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mfp-n { color: var(--ink-4); font-size: 12px; white-space: nowrap; }
.mfp-one { margin-top: 12px; }
.mfp-where { margin-left: 10px; font-size: 12px; color: var(--ink-4); }
.lx-mac { margin-left: auto; font-size: 11px; color: var(--ink-4); white-space: nowrap; }
.mfp-about1 { font-size: 13px; color: var(--ink-3); margin: 0 0 8px; }
.mfp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.mfp-job { font-size: 12px; color: var(--ink-3); }
.mfp-head .fp-add[disabled] { opacity: .5; cursor: default; }
.mfp-axes { width: 100%; border-collapse: collapse; font-size: 12px; }
.mfp-axes th { text-align: left; font-weight: 500; color: var(--ink-4); padding: 4px 8px; border-bottom: 1px solid var(--line, rgba(127,127,127,.25)); }
.mfp-axes td { padding: 6px 8px; border-bottom: 1px solid var(--line, rgba(127,127,127,.12)); vertical-align: top; color: var(--ink-2); }
.mfp-g { margin-left: 6px; color: var(--ink-4); }
.mfp-st.gating { color: var(--ok, #2e7d32); }
.mfp-st.none { color: var(--ink-4); }
.mfp-why { color: var(--ink-3); max-width: 340px; }
.mfp-gate, .mfp-none { font-size: 12px; color: var(--ink-4); margin: 8px 0 0; }
`
