// A project's post (11-25, Shane: publishing is a workflow's delivery, not a page of its own). Two places draw it:
//   at the "Publish" stop in Needs you   the post as a form: the caption, the accounts it goes to, now or a time.
//                                        Approve there is Publish (review.js sends what's here with the decision)
//   on a Done project                    where the post stands (Published to..., Scheduled for..., Couldn't publish...),
//                                        each account with its link and how it's doing, and what the Publishing page
//                                        did to a post: move it, reword it, cancel it, try a failed account again
// The API is the project's own: GET|POST|PATCH /v1/projects/ID/publish, and GET /v1/publish/accounts for the accounts
// (src/harness/publish.ts). A refusal a plan fixes is the plan's card (plan.js), never a bare error.
import { ask, form, toast, logo } from "/ui.js"
// from base.js, not app.js: the review imports this card, and a client's review link packs the review's imports
// (guest-build.ts), which must not reach the whole dashboard
import { esc, api } from "/base.js"
import { glyph } from "/glyphs.js"
import { needsPlan, refused, upgrade, planChip } from "/plan.js"

export const PUBLISH_STEP = "Publish"
/** whether a project waits at its Publish stop */
export const atPublish = (p) => p?.status === "needs_you" && p.waiting?.step === PUBLISH_STEP
/** where its post stands, in words, for a card ("Published to TikTok and Instagram"); "" when it publishes nothing */
export const words = (p) => p?.publishing?.words ?? ""

let known = null
/** the accounts a post can go to: {accounts, available, why, upgrade}; asked once a page, again after a change */
export const accounts = (fresh = false) => (!fresh && known) || (known = api("/v1/publish/accounts").catch((e) => ((known = null), { accounts: [], available: false, why: e.message, upgrade: needsPlan(e) })))

const mark = (a, size = 15) => logo(a.provider, size) || glyph("send", size - 1)
const local = (ms) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16) }
const when = (ms) => new Date(ms).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

/* ---------- the stop: the post as a form ---------- */
export function panelHtml(p) {
  const d = p.publish ?? { accounts: [], caption: "", at: null }
  return `<section class="pb" id="pb" aria-label="The post">
    ${d.error ? `<p class="pb-err" role="alert">${glyph("warn", 14)}<span>${esc(d.error)}</span></p>` : ""}
    ${d.file ? "" : `<p class="pb-err" role="alert">${glyph("warn", 14)}<span>It delivered no video to publish. Send it back with what to make.</span></p>`}
    <label class="pb-l" for="pb-cap">Caption</label>
    <textarea id="pb-cap" rows="3" maxlength="5000" placeholder="What goes with the video">${esc(d.caption ?? "")}</textarea>
    <div class="pb-l">Publish to</div>
    <div class="pb-accts" id="pb-accts"><span class="pb-quiet">Reading your accounts…</span></div>
    <div class="pb-when">
      <label><input type="radio" name="pb-when" value="now" ${d.at ? "" : "checked"}> Now</label>
      <label><input type="radio" name="pb-when" value="at" ${d.at ? "checked" : ""}> At</label>
      <input type="datetime-local" id="pb-at" value="${local(d.at ?? Date.now() + 3600_000)}" ${d.at ? "" : "disabled"} aria-label="When it goes out">
    </div>
  </section>`
}
/** wires the stop's form under `root`; `changed()` after each change. Returns { edits(), label(), ready(), why() } */
export function wire(root, p, changed = () => {}) {
  const box = root.querySelector("#pb")
  if (!box) return null
  const picked = new Set(p.publish?.accounts ?? [])
  let list = null, state = null
  const at = () => (box.querySelector('input[name="pb-when"]:checked')?.value === "at" ? new Date(box.querySelector("#pb-at").value).getTime() : null)
  const draw = () => {
    const el = box.querySelector("#pb-accts")
    if (!state) return
    if (!state.available || !list.length) {
      // nothing to pick from: say why, and the one thing to do about it
      const why = state.upgrade ? `Publishing is part of raea Pro.` : state.available ? "No account is connected yet." : state.why || "Publishing isn't set up here."
      el.innerHTML = `<span class="pb-quiet">${esc(why)}</span><button type="button" class="pb-link" id="pb-fix">${state.upgrade ? "See plans" : "Connect an account"}</button>`
      el.querySelector("#pb-fix").addEventListener("click", () => (state.upgrade ? upgrade("publish") : (location.hash = globalThis.raeaDesktop ? "#/plugins" : "#/settings")))
      return
    }
    // an account the workflow names that isn't connected any more is shown, struck, so it's seen to be gone
    const gone = [...picked].filter((id) => !list.some((a) => a.id === id))
    el.innerHTML = list.map((a) => `<button type="button" class="pb-acct" data-a="${esc(a.id)}" aria-pressed="${picked.has(a.id)}" ${a.broken ? `disabled title="${esc(a.broken)}"` : ""}>${mark(a)}<span>${esc(a.title)}</span><small>${esc(a.name ?? "")}</small></button>`).join("")
      + gone.map(() => `<span class="pb-acct gone" title="This account was disconnected">${glyph("warn", 13)}<span>Disconnected account</span></span>`).join("")
    for (const id of gone) picked.delete(id)
  }
  accounts().then((s) => { state = s; list = s.accounts ?? []; draw(); changed() })
  box.addEventListener("click", (e) => {
    const b = e.target.closest(".pb-acct[data-a]")
    if (!b || b.disabled) return
    picked.has(b.dataset.a) ? picked.delete(b.dataset.a) : picked.add(b.dataset.a)
    b.setAttribute("aria-pressed", String(picked.has(b.dataset.a)))
    changed()
  })
  box.addEventListener("change", (e) => { if (e.target.name === "pb-when") box.querySelector("#pb-at").disabled = e.target.value !== "at"; changed() })
  box.querySelector("#pb-cap").addEventListener("input", changed)
  const names = () => (list ?? []).filter((a) => picked.has(a.id)).map((a) => a.title)
  const why = () => (!p.publish?.file ? "It delivered no video to publish" : !picked.size ? "Pick an account to publish to" : at() !== null && !(at() > Date.now()) ? "Pick a time in the future" : "")
  return {
    /** what the person set, sent with the decision */
    edits: () => ({ caption: box.querySelector("#pb-cap").value, at: at(), accounts: [...picked] }),
    ready: () => !why(),
    why,
    /** the button's words: "Publish to TikTok", "Schedule for Fri 3:00 PM" */
    label: () => (at() ? `Schedule for ${when(at())}` : `Publish${names().length ? ` to ${names().length > 2 ? `${names().length} accounts` : names().join(" and ")}` : ""}`),
  }
}

/* ---------- a Done project: where its post stands ---------- */
const STATE = { published: "ok", scheduled: "wait", publishing: "wait", failed: "bad", canceled: "off", draft: "wait" }
const n = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : String(v))
export function doneHtml(p) {
  const d = p.publish
  if (!d?.post) return ""
  const s = p.publishing ?? { state: "publishing", words: "Publishing" }
  const rows = (d.targets ?? []).map((t) => `<li class="pb-t s-${esc(t.status)}" data-t="${esc(t.id)}">
      ${mark({ provider: t.network })}<span class="pb-tn">${esc(t.account ?? t.network)}</span>
      <span class="pb-ts">${t.status === "published" ? (t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">Published</a>` : "Published") : t.status === "failed" ? esc(t.error ?? "Refused") : t.status === "canceled" ? "Canceled" : d.at && d.at > Date.now() ? `Goes ${esc(when(d.at))}` : "Going out"}</span>
      <span class="pb-stats" data-stats="${esc(t.id)}"></span>
      ${t.status === "failed" ? `<button type="button" class="pb-link" data-retry="${esc(t.id)}">Try again</button>` : ""}</li>`).join("")
  const waiting = s.state === "scheduled"
  return `<section class="pb pb-done st-${STATE[s.state] ?? "wait"}" id="pb-done" aria-label="Its post">
    <div class="pb-head"><b>${esc(s.words)}</b>${waiting ? `<span class="pb-acts"><button type="button" class="pb-link" data-op="move">Change the time or caption</button><button type="button" class="pb-link" data-op="cancel">Cancel</button></span>` : ""}</div>
    ${d.caption ? `<p class="pb-cap">${esc(d.caption)}</p>` : ""}
    <ul class="pb-ts-list">${rows}</ul></section>`
}
/** wires a Done project's post: its numbers filled in, and move, cancel and retry. `again(project)` after a change */
export function wireDone(root, p, again = () => {}) {
  const box = root.querySelector("#pb-done")
  if (!box) return
  // the post as it stands now, drawn in place (the page around it redraws only when the project moves, and a post
  // going out doesn't move it), and the board told
  const show = (np) => { box.outerHTML = doneHtml(np); wireDone(root, np, again); again(np) }
  const act = async (body, did) => {
    try { show(await api(`/v1/projects/${p.id}/publish`, { method: "POST", body: JSON.stringify(body) })); toast(did) } catch (e) { refused(e, "publish") }
  }
  // how each account is doing, and the post read again (a scheduled one may have gone out since the page drew it)
  api(`/v1/projects/${p.id}/publish`).then((r) => {
    if (r.standing && r.standing.words !== p.publishing?.words && box.isConnected) return show({ ...p, publish: r.publish, publishing: r.standing })
    for (const [id, s] of Object.entries(r.stats ?? {})) {
      const el = box.querySelector(`[data-stats="${CSS.escape(id)}"]`)
      if (el && s) el.textContent = [["views", s.views], ["likes", s.likes], ["comments", s.comments], ["shares", s.shares]].filter(([, v]) => typeof v === "number").map(([k, v]) => `${n(v)} ${k}`).join(" · ")
    }
  }).catch(() => {})
  box.addEventListener("click", async (e) => {
    const retry = e.target.closest("[data-retry]")?.dataset.retry
    if (retry) return act({ op: "retry", target: retry }, "Trying it again")
    const op = e.target.closest("[data-op]")?.dataset.op
    if (op === "cancel" && (await ask({ title: "Cancel this post?", body: "It won't go out. The project stays Done, and you can publish it again from here.", ok: "Cancel the post" }))) return act({ op: "cancel" }, "Canceled")
    if (op === "move") {
      const v = await form({ title: "Change the post", fields: [{ key: "at", label: "When it goes out", type: "line", value: local(p.publish.at ?? Date.now() + 3600_000), hint: "Your time, as YYYY-MM-DDTHH:MM" }, { key: "caption", label: "Caption", type: "text", required: false, value: p.publish.caption ?? "" }], ok: "Save" })
      if (!v) return
      const at = new Date(v.at).getTime()
      if (!(at > Date.now())) return toast("Pick a time in the future")
      return act({ op: "move", at, caption: v.caption ?? "" }, "Changed")
    }
  })
}

/** Publish on a delivered project that hasn't been: it goes to Needs you at its Publish stop, the post drafted.
 *  The project as it is after, or null when it wasn't done */
export async function draft(p) {
  const s = await accounts(true)
  if (s.upgrade) return void (await upgrade("publish")), null
  try { return await api(`/v1/projects/${p.id}/publish`, { method: "POST", body: JSON.stringify({ op: "draft" }) }) } catch (e) { refused(e, "publish"); return null }
}
/** the line beside Publish on a plan that doesn't have it, so the block is seen before it's pressed */
export const chipFor = (s) => (s?.upgrade ? planChip("Pro", "Publishing is part of raea Pro") : "")

const css = document.createElement("style")
css.textContent = `
.pb { display: grid; gap: 8px; margin: 0 0 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--card, var(--bg)); }
.pb-l { font: 600 12px/1.2 var(--sans, system-ui); color: var(--ink-2); margin-top: 2px; }
.pb textarea { width: 100%; resize: vertical; min-height: 64px; padding: 9px 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); color: var(--ink); font: 14px/1.45 var(--sans, system-ui); }
.pb-accts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-height: 32px; }
.pb-acct { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink); font: 13px/1 var(--sans, system-ui); cursor: pointer; }
.pb-acct small { color: var(--ink-2); font-size: 12px; }
.pb-acct[aria-pressed="true"] { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
.pb-acct[disabled], .pb-acct.gone { opacity: .5; cursor: default; text-decoration: line-through; }
.pb-when { display: flex; align-items: center; gap: 14px; font: 13px/1 var(--sans, system-ui); color: var(--ink); }
.pb-when label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.pb-when input[type="datetime-local"] { height: 30px; padding: 0 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); font: 13px/1 var(--sans, system-ui); }
.pb-when input[disabled] { opacity: .45; }
.pb-quiet { color: var(--ink-2); font-size: 13px; }
.pb-link { border: 0; background: none; padding: 0; color: var(--ink); font: 600 13px/1.2 var(--sans, system-ui); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.pb-err { display: flex; gap: 7px; align-items: flex-start; margin: 0; font-size: 13px; line-height: 1.4; color: var(--ink); }
.pb-err svg { flex: none; margin-top: 2px; }
.pb-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; font-size: 14px; }
.pb-acts { display: inline-flex; gap: 14px; }
.pb-cap { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--ink-2); white-space: pre-wrap; }
.pb-ts-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.pb-t { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.pb-tn { font-weight: 600; }
.pb-ts { color: var(--ink-2); }
.pb-stats { margin-left: auto; color: var(--ink-2); font-variant-numeric: tabular-nums; }
`
document.head.appendChild(css)
