// Settings: one page (11-26, Shane: "radical simplicity ... if a user wants to see everything from something they can
// look but it should be consistent and super simple to understand or manage, with color where relevant"). Six short
// sections, then a detail page a press away for anything with more behind it ("‹ Settings" back), every row the same
// row (#settings-css), edits and removals inline in the row, colour only where it means something.
//   On the desktop: Account and plan · This Mac · Your AI · Workspace · Appearance · Help. raea.app draws its own
//   sections and detail pages (DESKTOP.mount("settings:<id>"), the feed's v3/places.tsx), this file draws Workspace,
//   its Paid tools and Clients pages, and on a cloud workspace its People, Models and Connected apps.
//   On the web: Your account, Workspace, then People, Models and Connected apps.
// Two groups (11-28, Shane: "Settings gets split into a general group and a Pro/Studio group"): General, then Pro and
// Studio (Clients, People, Connected apps). Each client has its own page (#/settings/client-<id>): its logo, colours,
// site, what it does and its contacts, filled in from the web on Pro and Studio (POST /v1/clients/:id/fill).
// The search at the top narrows rows across every section, the app's too (each row's data-q).
import { ask, form, choose, flow, toast, copy, dropdown, icon, logo, claudeLogo, geminiLogo } from "/ui.js"
import { esc, ago, api, state, switchTo, wsMark, wsLogo, loadWsLogos, forgetWsLogo, clientMark, BASE, mac } from "/app.js"
import { headIcon } from "/boards.js"
import { refused, planChip, PLANS_URL } from "/plan.js"
import { composioHere, onThisComputer, thisMachine, DESKTOP, STATUS } from "/base.js"

/* roles (11-23): an owner is above admin; only an owner (or, while there's none, an admin) manages owners and admins */
const ROLE_NAME = { owner: "Owner", admin: "Admin", member: "Member" }
const canOwn = () => { const you = data?.s?.you; return you?.role === "owner" || you?.kind === "key" || (you?.role === "admin" && !(data?.people ?? []).some((x) => x.role === "owner")) }

const Mac = thisMachine[0].toUpperCase() + thisMachine.slice(1)
/** the app draws these sections and pages (raea.app's React, on the desktop only) */
const APP_SECS = ["account", "computer", "ai", "appearance", "help"]
const APP_DETAILS = ["plan", "computers", "storage", "report", "improve", "troubleshooting", "people-on-projects"]
/** every detail page and its title */
const DETAILS = { plan: "Plan", computers: "Computers", storage: `Storage on ${thisMachine}`, report: "Report a problem", improve: "Help improve raea", troubleshooting: "Troubleshooting", "people-on-projects": "People on projects", "paid-tools": "Paid tools", clients: "Clients" }
/** an old link to the app's settings (#/app/<section>, #/settings/app) by its v2 section (desktop.js has the same) */
const OLD_APP = { account: "account", plan: "plan", sharing: "ai", general: "appearance", storage: "storage", debugging: "help", agents: "ai" }
const desk = () => !!DESKTOP?.mount

let root = null
/** the first view's or a detail page's element the workspace's rows are drawn in (render() redraws them) */
let wsBody = {}
/** the app's mounts on this page, each its own unmount */
let offs = []
let view = null // null: the first view; else a detail page's id
let loading = null // mount's load(), which the rail's + waits for
let filter = ""
let data = null
/** a row turned into its inline field or confirm: { kind, id } */
let inline = null
let watch = null

// the apps a workspace connects (Composio's toolkit slugs), the ones raea's agents use most first
const CONNECTABLE = [["googledrive", "drive", "Google Drive"], ["trello", "trello", "Trello"], ["slack", "slack", "Slack"], ["asana", "asana", "Asana"], ["linear", "linear", "Linear"], ["jira", "jira", "Jira"], ["notion", "notion", "Notion"], ["dropbox", "dropbox", "Dropbox"], ["box", "box", "Box"], ["airtable", "airtable", "Airtable"], ["monday", "monday", "Monday"], ["clickup", "clickup", "ClickUp"], ["github", "github", "GitHub"]]
/** the chevrons: a row that opens a page, and the way back */
const svg = (d) => `<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`
const CHEVRON = svg("m9 6 6 6-6 6"), BACK = svg("m15 6-6 6 6 6")
const money = (n) => (n == null ? "None" : n < 10 ? `$${n.toFixed(2)}` : `$${Math.round(n)}`)

/** Settings' one row: an icon tile, what it controls, one short hint, a value, one control; `go` makes the whole row
 *  a link to a detail page, ending in a chevron. q is what the search matches besides its words. */
const row = ({ ic = "", title, sub = "", tone = "", v = "", right = "", go = "", q = "", attrs = "" }) => {
  const words = `${title} ${sub} ${q}`.replace(/<[^>]+>/g, " ").toLowerCase()
  const body = `${ic ? `<span class="set-ic">${ic}</span>` : ""}<div class="k"><b>${title}</b>${sub ? `<span class="${tone ? `tone-${tone}` : ""}">${sub}</span>` : ""}</div>${v ? `<span class="v">${v}</span>` : ""}${right}${go ? `<span class="go">${CHEVRON}</span>` : ""}`
  return go ? `<a class="set-row" href="${go}" data-q="${esc(words)}" ${attrs}>${body}</a>` : `<div class="set-row" data-q="${esc(words)}" ${attrs}>${body}</div>`
}
/** a meter: grey, amber from 80%, red at 100% */
const meter = (f) => `<span class="meter${f >= 1 ? " full" : f >= 0.8 ? " near" : ""}"><i style="width:${Math.round(Math.min(1, Math.max(0, f)) * 100)}%"></i></span>`
const toneOf = (f) => (f >= 1 ? "fail" : f >= 0.8 ? "warn" : "")
/** a row's inline confirm: Cancel, and the red action */
const confirmButtons = (ok) => `<span class="ctl"><button class="change" data-inline-cancel>Cancel</button><button class="change danger" data-inline-ok>${ok}</button></span>`
/** small cards in a row under a section's list: things to add, so they don't read as more of what's there */
const addCards = (cards) => (cards.length ? `<div class="set-adds">${cards.map(({ ic, title, sub, attr, q }) => `<button class="set-add" ${attr} data-q="${esc(`${title} ${sub} ${q}`.toLowerCase())}"><span class="set-add-ic">${ic}</span><span class="set-add-k"><b>${title}</b><span>${sub}</span></span>${icon("plus", 14)}</button>`).join("")}</div>` : "")
const more = (id) => `<button class="r-more" data-more="${id}" aria-label="More" title="More">${icon("more", 16)}</button>`

// its own styles, once (index.html holds the shell's). The row (11-26) is the app's too: its React rows on this page
// are this markup, and these rules are later than its own, so the page has one row.
if (!document.getElementById("settings-css")) document.head.insertAdjacentHTML("beforeend", `<style id="settings-css">
.settings { max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 28px;
  /* the colours the app's rows use inside their box (feed src/settings/rows.css) */
  --set-ok: var(--ok); --set-warn: var(--warn); --set-bad: var(--bad); --set-accent: var(--accent); --set-chip-bg: color-mix(in srgb, var(--accent) 16%, transparent); --set-chip-ink: var(--accent); }
.settings section[hidden], .settings [data-sec][hidden] { display: none; }
/* the app's box (its body's overflow: hidden, scoped onto it) would clip the hairline drawn just outside each .set */
.settings .dk-place { overflow: visible; }
.settings .sec-head { display: block; margin: 0 0 8px; padding: 0 4px; font-size: 13px; font-weight: 600; color: var(--ink-2); }
.settings .set { border-radius: 12px; background: var(--card); box-shadow: 0 0 0 1px var(--line); }
/* a line between rows that show: a search that hides a box's first rows leaves no line along its top */
.settings .set > * + * { border-top: 0; }
.settings .set > :not([hidden]) ~ :not([hidden]) { border-top: 1px solid var(--line); }
.settings .set > :first-child { border-top-left-radius: 12px; border-top-right-radius: 12px; }
.settings .set > :last-child { border-bottom-left-radius: 12px; border-bottom-right-radius: 12px; }
.settings .set-row { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 10px 16px; box-sizing: border-box; color: var(--ink); text-decoration: none; }
.settings .set-row[hidden] { display: none; }
.settings a.set-row { cursor: pointer; }
.settings a.set-row:hover { background: var(--col); }
.settings .set-row.stack { flex-direction: column; align-items: stretch; gap: 10px; }
.settings .set-ic { flex: none; width: 28px; height: 28px; border-radius: 8px; background: var(--col); color: var(--ink-3); display: grid; place-items: center; font-size: 12px; font-weight: 600; }
.settings .set-ic .ui-ico, .settings .set-ic svg { width: 16px; height: 16px; }
.settings .set-ic .head { width: 14px !important; height: 18px !important; }
.settings .set-row .k { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.settings .set-row .k > b { display: block; font-size: 13.5px; font-weight: 550; line-height: 1.35; color: var(--ink); }
.settings .set-row .k b span:not(.set-chip):not(.plan-chip) { color: inherit; font-size: inherit; margin-top: 0; display: inline; }
.settings .set-row .k b .inl:has(.inl-field) { display: block; }
.settings .set-row .k b .set-chip, .settings .set-row .k b .plan-chip { display: inline-flex; margin: 0 0 0 8px; vertical-align: 1px; }
.settings .set-row .k > span span:not(.meter) { display: inline; }
.settings .set-row .k > span { display: block; margin: 0; font-size: 12px; line-height: 1.4; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.settings .set-row .v { flex: none; font-size: 13px; color: var(--ink-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.settings .set-row .ctl { flex: none; display: flex; align-items: center; gap: 8px; }
.settings .set-row .go { flex: none; display: grid; color: var(--ink-4); }
.settings .set-row .go svg, .settings .set-row svg.go { width: 16px; height: 16px; }
.settings .change { height: 28px; padding: 0 12px; border-radius: 7px; border: 1px solid var(--line); background: var(--card); color: var(--ink-2); font: inherit; font-size: 12.5px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; white-space: nowrap; }
.settings .change:hover { border-color: var(--line-2); color: var(--ink); }
.settings .change.key { background: var(--brand-fill); color: var(--on-brand); border-color: transparent; }
.settings .change.danger { background: var(--bad); color: #fff; border-color: transparent; /* dark already */ }
.settings .change.busy { display: inline-flex; align-items: center; gap: 7px; opacity: 1; cursor: default; font-variant-numeric: tabular-nums; }
.settings .meter { display: block; height: 4px; max-width: 320px; margin-top: 4px; border-radius: 2px; background: var(--line); overflow: hidden; }
.settings .meter > i { display: block; height: 100%; border-radius: 2px; background: var(--ink-3); }
.settings .meter.near > i { background: var(--warn); }
.settings .meter.full > i { background: var(--bad); }
.settings .dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; background: var(--ink-4); }
.settings .dot.on { background: var(--ok); } .settings .dot.new { background: var(--accent); }
.settings .tone-warn { color: var(--warn) !important; } .settings .tone-fail { color: var(--bad) !important; }
.settings .switch { flex: none; position: relative; width: 40px; height: 24px; border-radius: 12px; border: 0; padding: 0; background: var(--line); cursor: pointer; transition: background .2s; }
.settings .switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform .2s var(--ease); /* dark already */ }
.settings .switch[aria-checked="true"] { background: var(--ink); }
.settings .switch[aria-checked="true"]::after { transform: translateX(16px); background: var(--card); }
.settings .switch:disabled { opacity: .4; cursor: default; }
.settings .pill { flex: none; }
.settings .pill.checking { background: var(--col); color: var(--ink-2); animation: set-pulse 1.2s ease-in-out infinite; }
@keyframes set-pulse { 50% { opacity: .55; } }
.set-spin { width: 12px; height: 12px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: set-spin .7s linear infinite; }
@keyframes set-spin { to { transform: rotate(360deg); } }
.settings .set-back { display: inline-flex; align-items: center; gap: 4px; margin: 0 0 -14px; color: var(--ink-3); font-size: 13px; text-decoration: none; align-self: flex-start; }
.settings .set-back:hover { color: var(--ink); }
.settings .set-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -.01em; color: var(--ink); }
.settings .set-group + .set-group { margin-top: 28px; }
/* the two groups (11-28): General, then Pro and Studio */
.settings .set-grp { margin: 36px 0 -4px; font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-3); display: flex; gap: 10px; align-items: baseline; }
.settings .set-grp:first-of-type { margin-top: 20px; }
.settings .set-grp span { text-transform: none; letter-spacing: 0; font-weight: 500; }
.settings .set-grp a { color: var(--accent, #f0612e); text-decoration: none; }
/* a client's page */
.settings .cl-head { display: flex; align-items: center; gap: 16px; margin: 6px 0 24px; }
.settings .cl-who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.settings .cl-who b { font-size: 17px; font-weight: 600; }
.settings .cl-who span, .settings .cl-who a { font-size: 13px; color: var(--ink-3); text-decoration: none; }
.settings .cl-who a:hover { color: var(--ink); }
.settings .set-gh { margin: 0 0 8px; font-size: 12.5px; font-weight: 600; color: var(--ink-3); }
.settings .cl-logo { width: 22px; height: 22px; border-radius: 6px; object-fit: contain; }
.settings .cl-sws { display: flex !important; flex-direction: row; white-space: normal; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 4px; }
.settings .cl-sw { width: 22px; height: 22px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent); background: var(--c); cursor: pointer; padding: 0; }
.settings .cl-sw[data-cl-color]:hover { outline: 2px solid var(--ink-3); outline-offset: 1px; }
.settings .cl-add { flex: none; width: 22px; height: 22px; border-radius: 6px; border: 1px dashed var(--ink-4, #a3a2a8); display: grid; place-items: center; color: var(--ink-3); cursor: pointer; position: relative; overflow: hidden; }
.settings .cl-add input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.settings .cl-av { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 600; background: color-mix(in srgb, var(--ink) 8%, transparent); }
.settings .cl-dot { width: 12px; height: 12px; border-radius: 4px; background: var(--c); margin-left: 3px; border: 1px solid color-mix(in srgb, var(--ink) 12%, transparent); }
.settings .set-note { margin: 8px 4px 0; font-size: 12px; line-height: 1.45; color: var(--ink-3); }
.settings .set-field, .inl-field { box-sizing: border-box; height: 28px; min-width: 0; font: inherit; font-size: 13px; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 7px; padding: 0 8px; outline: none; }
.settings .set-field:focus, .inl-field:focus { border-color: var(--ink-3); }
.settings .set-fields { display: grid; grid-template-columns: 150px 1fr; gap: 8px 12px; align-items: center; font-size: 12.5px; color: var(--ink-3); }
.settings .set-actions { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.settings .set-actions .left { margin-right: auto; }
.set-adds { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.set-add { display: inline-flex; align-items: center; gap: 9px; padding: 8px 10px 8px 9px; border: 1px dashed var(--line); border-radius: 10px; background: none; color: var(--ink-2); font: inherit; text-align: left; cursor: pointer; }
.set-add:hover { background: var(--col); color: var(--ink); border-style: solid; }
.set-add[hidden] { display: none; }
.set-add-ic { flex: none; width: 24px; height: 24px; border-radius: 7px; background: var(--col); display: grid; place-items: center; }
.set-add-k { display: flex; flex-direction: column; line-height: 1.25; }
.set-add-k b { font-size: 13px; font-weight: 550; }
.set-add-k span { font-size: 11.5px; color: var(--ink-3); }
.set-add > .ui-ico:last-child { color: var(--ink-3); margin-left: 4px; }
.set-ws { width: 28px; height: 28px; border-radius: 8px; background: var(--card); color: var(--ink); box-shadow: 0 0 0 1px var(--line); display: grid; place-items: center; font-weight: 600; font-size: 13px; }
.set-ic:has(.set-ws) { background: none; } img.set-ws { object-fit: cover; background: var(--card); box-shadow: 0 0 0 1px var(--line); }
.set-av { width: 28px; height: 28px; border-radius: 50%; background: var(--col); color: var(--ink-2); display: grid; place-items: center; font-weight: 600; font-size: 12px; }
.set-ic:has(.set-av) { background: none; }
.r-more { flex: none; width: 28px; height: 28px; border: 0; border-radius: 7px; background: none; color: var(--ink-3); display: grid; place-items: center; }
.r-more:hover, .r-more[aria-expanded="true"] { background: var(--col); color: var(--ink); }
.set-pic { position: relative; padding: 0; border: 0; background: none; border-radius: 50%; cursor: pointer; display: grid; }
.set-pic.sq { border-radius: 8px; }
.set-pic i { position: absolute; inset: 0; border-radius: inherit; display: grid; place-items: center; background: rgba(20,20,22,.55); color: #fff; opacity: 0; transition: opacity .15s; }
.set-pic:hover i, .set-pic:focus-visible i, .set-pic[aria-expanded="true"] i { opacity: 1; }
img.set-av { object-fit: cover; background: var(--col); }
.set-ic:has(.set-pic) { background: none; }
.settings .inl { cursor: text; border-radius: 6px; margin: -2px -6px; padding: 2px 6px; transition: background .12s; }
.settings .inl:hover { background: var(--col); }
.settings .inl em { font-style: normal; color: var(--ink-3); }
.settings .inl:has(.inl-field) { background: none; margin: -4px -6px; padding: 0; display: block; }
.inl-field { width: 100%; }
.inl-field.multi { height: auto; padding: 4px 6px; resize: vertical; line-height: 1.45; }
@media (max-width: 560px) { .settings .set-fields { grid-template-columns: 1fr; } .settings .set-row { flex-wrap: wrap; } }
/* 11-27 (Shane: "so boring and basic"): the same one row, with character. Each section has its own colour, carried by
   its head's tile and its rows' icon tiles (white glyphs on it, as a Mac's settings do), so a section reads at a glance;
   a hero says who you are, your plan and what's used; a bar of chips jumps to a section. Logos, faces and workspace
   marks keep their own look. */
.settings section[data-sec] { --tile: linear-gradient(140deg, #8a8a93, #5d5d66); --hue: #8a8a93; scroll-margin-top: 64px; }
.settings section[data-sec="account"] { --tile: linear-gradient(140deg, #5b97ff, #2557d6); --hue: #3a76f0; }
.settings section[data-sec="computer"] { --tile: linear-gradient(140deg, #8fa3bf, #55627a); --hue: #7b8ba5; }
.settings section[data-sec="ai"] { --tile: linear-gradient(140deg, #ffb547, #f0661a); --hue: #f5892a; }
.settings section[data-sec="workspace"] { --tile: linear-gradient(140deg, #ae8cff, #6d43e0); --hue: #8b63f0; }
.settings section[data-sec="people"] { --tile: linear-gradient(140deg, #3fd9b9, #0f9b8e); --hue: #1fb8a2; }
.settings section[data-sec="models"] { --tile: linear-gradient(140deg, #7f8dff, #4b4fd6); --hue: #6470f0; }
.settings section[data-sec="clients"] { --tile: linear-gradient(140deg, #ffcf5c, #d98a0b); --hue: #e9a21c; }
.settings section[data-sec="apps"] { --tile: linear-gradient(140deg, #ff7aa0, #e0327a); --hue: #ef4f8c; }
.settings section[data-sec="appearance"] { --tile: linear-gradient(140deg, #f08cff, #a23ce0); --hue: #c75cf0; }
.settings section[data-sec="help"] { --tile: linear-gradient(140deg, #5ee08f, #16a34a); --hue: #2fbf68; }
.settings .sec-head { display: flex; align-items: center; gap: 9px; margin: 0 0 10px; padding: 0 2px; font-size: 15px; font-weight: 650; letter-spacing: -.01em; color: var(--ink); }
.settings .sec-tile { flex: none; width: 22px; height: 22px; border-radius: 7px; display: grid; place-items: center; color: #fff; background: var(--tile); box-shadow: inset 0 0 0 1px rgba(255,255,255,.16), 0 3px 8px -3px var(--hue); }
.settings .sec-tile .ui-ico { width: 13px; height: 13px; }
.settings .set { border-radius: 14px; background: linear-gradient(180deg, color-mix(in srgb, var(--ink) 2.5%, var(--card)), var(--card) 70%); box-shadow: 0 0 0 1px var(--line), 0 1px 2px rgba(0,0,0,.06), 0 8px 24px -16px rgba(0,0,0,.35); }
.settings .set > :first-child { border-top-left-radius: 14px; border-top-right-radius: 14px; }
.settings .set > :last-child { border-bottom-left-radius: 14px; border-bottom-right-radius: 14px; }
.settings .set-row { min-height: 60px; padding: 11px 16px; transition: background .12s; }
.settings a.set-row:hover { background: color-mix(in srgb, var(--hue, var(--ink)) 7%, transparent); }
.settings a.set-row:hover .go { color: var(--ink-2); transform: translateX(2px); }
.settings .set-row .go { transition: transform .15s var(--ease, ease), color .15s; }
.settings .set-ic { width: 30px; height: 30px; border-radius: 9px; color: #fff; background: var(--tile, var(--col)); box-shadow: inset 0 0 0 1px rgba(255,255,255,.16), 0 3px 8px -4px var(--hue, transparent); }
.settings .set-ic:has(img, .ui-logo, .set-ws, .set-av, .set-pic, .head, .ui-logo-l) { background: none; box-shadow: none; color: inherit; }
.settings .set-row .k > b { font-size: 14px; }
/* on is green, in the app's switches too (its own rules are more specific than these, hence the !important) */
.settings .switch[aria-checked="true"] { background: #2fbf68 !important; }
.settings .switch[aria-checked="true"]::after { background: #fff !important; }
.settings .set-row .pill, .settings .plan-chip { border-radius: 99px; }

/* the jump bar: a chip per section, the one in view lit in its colour */
.settings .set-jump { position: sticky; top: 0; z-index: 3; display: flex; gap: 6px; flex-wrap: wrap; margin: -6px -4px -10px; padding: 8px 4px; background: linear-gradient(var(--page, var(--bg)) 70%, transparent); }
.settings .set-jump a { display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 11px 0 5px; border-radius: 99px; font-size: 12.5px; font-weight: 550; color: var(--ink-2); text-decoration: none; background: color-mix(in srgb, var(--ink) 5%, transparent); transition: background .15s, color .15s; }
.settings .set-jump a i { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; color: #fff; background: var(--tile); }
.settings .set-jump a i .ui-ico { width: 11px; height: 11px; }
.settings .set-jump a:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 9%, transparent); }
.settings .set-jump a.on { color: var(--ink); background: color-mix(in srgb, var(--hue) 18%, transparent); }
.settings .set-jump a[hidden] { display: none; }

/* the hero: you, your plan, and what's used, as rings */
.settings .set-hero { position: relative; overflow: hidden; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 18px; padding: 22px 22px 18px; border-radius: 20px; background: radial-gradient(120% 140% at 0% 0%, color-mix(in srgb, #5b97ff 22%, transparent), transparent 55%), radial-gradient(90% 120% at 100% 0%, color-mix(in srgb, #ff7aa0 16%, transparent), transparent 60%), var(--card); box-shadow: 0 0 0 1px var(--line), 0 18px 40px -24px rgba(0,0,0,.5); animation: set-in .35s var(--ease, ease) both; }
.settings .set-hero:empty, .settings .set-hero[hidden], .settings .set-jump[hidden] { display: none; }
@keyframes set-in { from { opacity: 0; transform: translateY(6px); } }
.settings .hero-av { position: relative; width: 60px; height: 60px; border-radius: 50%; padding: 3px; background: conic-gradient(from 200deg, #5b97ff, #ae8cff, #ff7aa0, #ffb547, #5b97ff); }
.settings .hero-av > * { width: 100%; height: 100%; border-radius: 50%; display: grid; place-items: center; object-fit: cover; font-size: 22px; font-weight: 650; color: #fff; background: linear-gradient(140deg, #3a3a42, #1d1d22); box-shadow: 0 0 0 2px var(--card); }
.settings .hero-who { min-width: 0; display: grid; gap: 3px; }
.settings .hero-who b { font-size: 19px; font-weight: 650; letter-spacing: -.015em; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.settings .hero-who span { font-size: 13px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.settings .hero-plan { display: flex; align-items: center; gap: 10px; }
.settings .hero-badge { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border-radius: 99px; font-size: 12.5px; font-weight: 650; letter-spacing: .01em; color: #fff; background: var(--plan, linear-gradient(140deg, #7d7d86, #55555d)); box-shadow: inset 0 0 0 1px rgba(255,255,255,.2), 0 6px 16px -8px var(--plan-glow, rgba(0,0,0,.4)); }
.settings .hero-badge.pro { --plan: linear-gradient(140deg, #ff8a4c, #f0461a); --plan-glow: #f0461a; }
.settings .hero-badge.studio, .settings .hero-badge.team { --plan: linear-gradient(140deg, #ae8cff, #6d43e0); --plan-glow: #6d43e0; }
.settings .hero-badge.enterprise { --plan: linear-gradient(140deg, #3a3a42, #0e0e12); --plan-glow: #000; box-shadow: inset 0 0 0 1px rgba(255,255,255,.28); }
.settings .hero-rings { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 10px; margin-top: 4px; }
.settings .hero-ring { display: flex; align-items: center; gap: 11px; padding: 10px 12px; border-radius: 13px; background: color-mix(in srgb, var(--ink) 4%, transparent); color: inherit; text-decoration: none; transition: background .15s; }
.settings a.hero-ring:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.settings .hero-ring svg { flex: none; width: 38px; height: 38px; transform: rotate(-90deg); }
.settings .hero-ring circle { fill: none; stroke-width: 4.5; }
.settings .hero-ring .track { stroke: color-mix(in srgb, var(--ring, var(--ink)) 16%, transparent); }
.settings .hero-ring .fill { stroke: var(--ring, #5b97ff); stroke-linecap: round; transition: stroke-dashoffset .8s var(--ease, ease); }
.settings .hero-ring.warn { --ring: var(--warn, #f59a2e); } .settings .hero-ring.fail { --ring: var(--bad, #e5484d); }
.settings .hero-ring div { min-width: 0; display: grid; gap: 1px; }
.settings .hero-ring b { font-size: 14px; font-weight: 650; color: var(--ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
.settings .hero-ring span { font-size: 11.5px; line-height: 1.3; color: var(--ink-3); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
@media (max-width: 560px) { .settings .set-hero { grid-template-columns: auto 1fr; } .settings .hero-plan { grid-column: 1 / -1; } }
</style>`)

async function load() {
  const get = (p) => api(p).catch(() => null)
  const [me, s, usage, people, models, accounts, clients, agents] = await Promise.all([get("/v1/me"), get("/v1/settings"), get("/v1/settings/usage"), get("/v1/settings/people"), get("/v1/settings/models"), get("/v1/composio/accounts"), get("/v1/clients"), get("/v1/agents")])
  await loadWsLogos([state.ws, ...state.workspaces.map((w) => w.id)])
  await mePicture(me)
  // the plan, for the Pro and Studio group's note and Fill in from the web's chip (the API decides either way)
  const plan = desk() ? ((await DESKTOP.plan?.().catch(() => null))?.plan ?? null) : (s?.plan ?? null)
  data = { me, s, usage, plan, people: people?.data ?? [], models: models?.data ?? [], accounts: accounts?.data ?? [], clients: clients?.data ?? [], agents: agents?.data ?? [] }
  state.settings = s
  state.clients = data.clients
  render()
}

/* ---------- the pictures: the workspace's logo, and your photo (uploaded, else your sign-in's, else your initial) ---------- */
const wsPic = (s) => (wsLogo(state.ws) ? `<img class="set-ws" src="${wsLogo(state.ws)}" alt="">` : `<span class="set-ws">${esc((s?.workspace?.name ?? state.ws ?? "·")[0].toUpperCase())}</span>`)
let myPhoto = { for: null, url: null } // the uploaded photo as an object URL, read with the session
async function mePicture(me) {
  if (me?.picture !== "uploaded") { if (myPhoto.url?.startsWith("blob:")) URL.revokeObjectURL(myPhoto.url); myPhoto = { for: null, url: me?.picture ?? null }; return }
  if (myPhoto.for === "uploaded" && myPhoto.url) return
  const r = await fetch(`${BASE}/v1/me/picture`, { credentials: "include", headers: { "x-requested-with": "raea-studio" } }).catch(() => null)
  myPhoto = { for: "uploaded", url: r?.status === 200 ? URL.createObjectURL(await r.blob()) : null }
}
const mePic = () => {
  const me = data?.me
  return myPhoto.url ? `<img class="set-av" src="${esc(myPhoto.url)}" alt="" referrerpolicy="no-referrer">` : `<span class="set-av">${esc(((me?.name || me?.email || "·")[0] ?? "·").toUpperCase())}</span>`
}

/** a word or two changed where it's shown: Enter keeps it (Cmd+Enter in a paragraph), Esc puts it back, leaving keeps it */
function editInPlace(el, { value, multiline = false, placeholder = "", save }) {
  if (el.querySelector("input, textarea")) return
  const f = document.createElement(multiline ? "textarea" : "input")
  f.className = "inl-field" + (multiline ? " multi" : "")
  f.value = value ?? ""
  f.placeholder = placeholder
  if (multiline) f.rows = Math.min(8, Math.max(3, (value ?? "").split("\n").length + 1))
  const was = el.innerHTML
  el.replaceChildren(f)
  f.focus()
  f.select?.()
  let done = false
  const finish = async (keep) => {
    if (done) return
    done = true
    const v = f.value.trim()
    if (!keep || v === (value ?? "").trim()) { el.innerHTML = was; return }
    f.disabled = true
    try { await save(v); await load() } catch (e) { toast(`Couldn't: ${e.message}`); el.innerHTML = was }
  }
  f.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); finish(false) }
    else if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) { e.preventDefault(); finish(true) }
  }
  f.onblur = () => finish(true)
  f.onclick = (e) => e.stopPropagation()
}

/* ---------- the page: the first view's sections, or one detail page ---------- */

/** the page's frame, drawn once per view: section slots (the app's mounted into theirs), or a detail page's head */
function frame() {
  offs.forEach((off) => typeof off === "function" && off())
  offs = []
  wsBody = {}
  const page = document.createElement("div")
  page.className = "page settings"
  root.replaceChildren(page)
  if (view) {
    const back = view.startsWith("client-") ? `<a class="set-back" href="#/settings/clients">${BACK} Clients</a>` : `<a class="set-back" href="#/settings">${BACK} Settings</a>`
    // (a client's page names it in its own head, beside its logo)
    page.innerHTML = `${back}<h1 class="set-title"${view.startsWith("client-") ? " hidden" : ""}>${esc(DETAILS[view] ?? "Settings")}</h1><div data-detail="${view}"></div><div class="empty" id="set-none" hidden>No settings match</div>`
    const body = page.querySelector("[data-detail]")
    if (APP_DETAILS.includes(view)) mountApp(`settings:${view}`, body)
    else wsBody.detail = body
    return
  }
  // the first view: on the desktop the app's sections around the workspace's; on the web the workspace's alone
  const general = desk() ? ["account", "computer", "ai", "workspace", "models", "appearance", "help"] : ["account", "workspace", "models"]
  const pro = ["clients", "people", "apps"]
  const order = [...general, ...pro]
  const TITLE = { account: desk() ? "Account and plan" : "Your account", computer: Mac, ai: "Your AI", workspace: "Workspace", people: "People", models: "Models", apps: "Connected apps", appearance: "Appearance", help: "Help", clients: "Clients" }
  // (how many rows a search finds is said in the search box itself: search() below)
  const tile = (id, size = 13) => icon(SEC_ICON[id] ?? "gear", size)
  page.innerHTML = `<div class="set-hero" data-hero></div><nav class="set-jump" aria-label="Sections">${order.map((id) => `<a href="#/settings" data-jump="${id}" style="${secStyle(id)}"><i>${tile(id, 11)}</i>${TITLE[id]}</a>`).join("")}</nav>${[["General", general], ["Pro and Studio", pro]].map(([g, ids]) => `<h2 class="set-grp"${g === "General" ? "" : " data-pro"}>${g}<span data-plan-note></span></h2>${ids.map((id) => `<section data-sec="${id}"><div class="sec-head"><span class="sec-tile">${tile(id)}</span>${TITLE[id]}</div><div data-body="${id}"></div></section>`).join("")}`).join("")}<div class="empty" id="set-none" hidden>No settings match</div>`
  page.querySelector(".set-jump").addEventListener("click", (e) => {
    const a = e.target.closest("[data-jump]")
    if (!a) return
    e.preventDefault()
    page.querySelector(`section[data-sec="${a.dataset.jump}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })
  })
  void hero(page.querySelector("[data-hero]"))
  spy(page)
  for (const id of order) {
    const body = page.querySelector(`[data-body="${id}"]`)
    if (desk() && APP_SECS.includes(id)) mountApp(`settings:${id}`, body)
    else wsBody[id] = body
  }
}

/* ---------- the first view's hero and jump bar (11-27) ---------- */

/** each section's glyph (its head's tile, its chip) */
const SEC_ICON = { clients: "briefcase", account: "user", computer: "laptop", ai: "sparkles", workspace: "building", people: "users", models: "models", apps: "plug", appearance: "palette", help: "help" }
/** a chip outside its section takes the section's colour from here (the section's own rules set it inside) */
const SEC_COLOR = { clients: ["#ffcf5c", "#d98a0b"], account: ["#5b97ff", "#2557d6"], computer: ["#8fa3bf", "#55627a"], ai: ["#ffb547", "#f0661a"], workspace: ["#ae8cff", "#6d43e0"], people: ["#3fd9b9", "#0f9b8e"], models: ["#7f8dff", "#4b4fd6"], apps: ["#ff7aa0", "#e0327a"], appearance: ["#f08cff", "#a23ce0"], help: ["#5ee08f", "#16a34a"] }
const secStyle = (id) => { const [a, b] = SEC_COLOR[id] ?? ["#8a8a93", "#5d5d66"]; return `--tile:linear-gradient(140deg,${a},${b});--hue:${a}` }

/** a ring: how full something is (f, 0..1; null for a count with no cap, drawn whole and quiet) */
function ring({ f, value, label, href = "", tone = "", color = "" }) {
  const r = 16, c = 2 * Math.PI * r
  const shown = f == null ? 0 : Math.max(f > 0 ? 0.04 : 0, Math.min(1, f))
  const svgRing = `<svg viewBox="0 0 38 38" aria-hidden="true"><circle class="track" cx="19" cy="19" r="${r}"/><circle class="fill" cx="19" cy="19" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - shown)).toFixed(2)}"/></svg>`
  const body = `${svgRing}<div><b>${value}</b><span>${label}</span></div>`
  const cls = `hero-ring${tone ? ` ${tone}` : ""}`, st = color ? ` style="--ring:${color}"` : ""
  return href ? `<a class="${cls}" href="${href}"${st}>${body}</a>` : `<div class="${cls}"${st}>${body}</div>`
}
const ringTone = (f) => (f >= 1 ? "fail" : f >= 0.8 ? "warn" : "")
const bytes = (n) => { n = Number(n) || 0; const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ } return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}` }
const PLAN_NAME = { free: "Free", pro: "Pro", studio: "Studio", team: "Team", enterprise: "Enterprise" }

/** who you are, your plan, and what's used. On the desktop: your raea sign-in and its plan (the app's billing status);
 *  on the web: you, this workspace and its month. Whatever can't be read is left out, never guessed. */
async function hero(el) {
  if (!el) return
  let who = null, sub = "", plan = null, rings = []
  if (desk()) {
    const [acct, bill] = await Promise.all([DESKTOP.account?.().catch(() => null), DESKTOP.billing?.().catch(() => null)])
    if (!acct) {
      el.innerHTML = `<div class="hero-av"><span>${icon("user", 22)}</span></div><div class="hero-who"><b>Not signed in</b><span>Sign in to raea for review links, publishing and your cloud storage</span></div><div class="hero-plan"><a class="change key" href="#/settings" data-hero-signin>Sign in</a></div>`
      el.querySelector("[data-hero-signin]")?.addEventListener("click", (e) => { e.preventDefault(); DESKTOP.signIn?.() })
      return
    }
    who = { name: acct.login ? `@${acct.login}` : acct.email, initial: (acct.login || acct.email || "·")[0] }
    sub = acct.login ? acct.email : "Signed in"
    const b = bill?.state === "ok" ? bill : null
    plan = b?.account?.plan ?? (await DESKTOP.plan?.().catch(() => null))?.plan ?? null
    if (b) {
      const inc = b.included ?? {}, use = b.usage ?? {}
      if (inc.storage_gb > 0) { const f = (use.storage_bytes ?? 0) / (inc.storage_gb * 1024 ** 3); rings.push(ring({ f, value: bytes(use.storage_bytes), label: `of ${inc.storage_gb >= 1024 ? `${inc.storage_gb / 1024} TB` : `${inc.storage_gb} GB`} cloud storage`, href: "#/settings/plan", tone: ringTone(f), color: "#5b97ff" })) }
      if (inc.devices > 0) { const f = (use.devices ?? 0) / inc.devices; rings.push(ring({ f, value: `${use.devices ?? 0} of ${inc.devices}`, label: "computers", href: "#/settings/computers", tone: ringTone(f), color: "#ae8cff" })) }
      // what's left of the month's checks and lookups, drawn as what's left (a full ring is a fresh month)
      if (b.pool?.included_cents > 0) { const used = Math.min(1, (b.pool.used_cents ?? 0) / b.pool.included_cents); rings.push(ring({ f: 1 - used, value: `${Math.round((1 - used) * 100)}% left`, label: "checks and lookups", href: "#/settings/plan", tone: ringTone(used), color: "#2fbf68" })) }
      const lim = b.account?.limit_cents ?? 0, spent = use.spend_cents ?? 0
      rings.push(ring({ f: lim > 0 ? spent / lim : null, value: money(spent / 100), label: lim > 0 ? `of ${money(lim / 100)} extra` : "extra this month", href: "#/settings/plan", tone: lim > 0 ? ringTone(spent / lim) : "", color: "#ffb547" }))
    }
  } else {
    const me = data?.me ?? (await api("/v1/me").catch(() => null))
    if (!me) { el.innerHTML = ""; return }
    who = { name: me.name || me.email, initial: (me.name || me.email || "·")[0], photo: myPhoto.url }
    const ws = data?.s?.workspace?.name ?? state.ws
    sub = [me.name ? me.email : "", ws ? `${ws}${data?.s?.you?.role ? ` · ${ROLE_NAME[data.s.you.role] ?? data.s.you.role}` : ""}` : ""].filter(Boolean).join(" · ")
    plan = data?.s?.plan ?? null
    const spent = data?.usage?.total_usd ?? 0, lim = data?.s?.limit_usd
    rings.push(ring({ f: lim ? spent / lim : null, value: money(spent), label: lim ? `of ${money(lim)} paid tools` : "paid tools this month", href: "#/settings/paid-tools", tone: lim ? ringTone(spent / lim) : "" }))
    if (data?.agents?.length) rings.push(ring({ f: null, value: String(data.agents.length), label: data.agents.length === 1 ? "agent" : "agents", href: "#/agents" }))
    if (data?.people?.length) rings.push(ring({ f: null, value: String(data.people.length), label: data.people.length === 1 ? "person" : "people" }))
    if (data?.accounts?.length) rings.push(ring({ f: null, value: String(data.accounts.length), label: data.accounts.length === 1 ? "connected app" : "connected apps" }))
  }
  if (!el.isConnected) return
  const p = typeof plan === "string" ? plan.toLowerCase() : null
  const pic = who.photo ? `<img src="${esc(who.photo)}" alt="" referrerpolicy="no-referrer">` : `<span>${esc(String(who.initial).toUpperCase())}</span>`
  el.innerHTML = `<div class="hero-av">${pic}</div>
    <div class="hero-who"><b>${esc(who.name ?? "")}</b><span>${esc(sub)}</span></div>
    <div class="hero-plan">${p ? `<span class="hero-badge ${esc(p)}">${esc(PLAN_NAME[p] ?? plan)}</span>` : ""}${desk() ? `<a class="change" href="#/settings/plan">Plan and billing</a>` : ""}</div>
    ${rings.length ? `<div class="hero-rings">${rings.join("")}</div>` : ""}`
}

/** the jump bar: the chip of the section under it is lit (the last whose top has passed the bar); a chip whose
 *  section isn't shown is hidden (syncJump). Scroll events don't bubble, so it listens in the capture phase. */
let spyOff = null
function spy(page) {
  spyOff?.()
  let raf = 0
  const light = () => {
    raf = 0
    if (!page.isConnected) return
    const bar = page.querySelector(".set-jump")?.getBoundingClientRect().bottom ?? 0
    const secs = [...page.querySelectorAll("section[data-sec]:not([hidden])")]
    const at = secs.filter((sec) => sec.getBoundingClientRect().top <= bar + 24).pop() ?? secs[0]
    page.querySelectorAll("[data-jump]").forEach((a) => a.classList.toggle("on", a.dataset.jump === at?.dataset.sec))
  }
  const on = () => { if (!raf) raf = requestAnimationFrame(light) }
  document.addEventListener("scroll", on, { capture: true, passive: true })
  spyOff = () => { document.removeEventListener("scroll", on, { capture: true }); if (raf) cancelAnimationFrame(raf) }
  on()
}
function syncJump() {
  if (!root) return
  const page = root.querySelector(".settings")
  page?.querySelectorAll("[data-jump]").forEach((a) => {
    const sec = page.querySelector(`section[data-sec="${a.dataset.jump}"]`)
    a.hidden = !sec || sec.hidden
  })
  const searching = !!filter
  page?.querySelector(".set-jump")?.toggleAttribute("hidden", searching)
  page?.querySelector("[data-hero]")?.toggleAttribute("hidden", searching)
}

/** the app's part, mounted where it goes; a section it can't draw (an older raea.app) leaves */
function mountApp(name, el) {
  const off = DESKTOP.mount(name, el)
  if (off) offs.push(off)
  else el.closest("section")?.remove()
}

function render() {
  if (!root || !data) return
  if (view) {
    if (view.startsWith("client-")) {
      const c = data.clients.find((x) => x.id === view.slice(7))
      const t = root.querySelector(".set-title")
      if (t) t.textContent = c?.name ?? "Client"
    }
    if (wsBody.detail) wsBody.detail.innerHTML = view === "paid-tools" ? paidTools() : view === "clients" ? clientsPage() : view.startsWith("client-") ? clientPage(view.slice(7)) : ""
  } else {
    const parts = { account: desk() ? null : accountRows(), workspace: workspaceRows(), clients: clientsPage(), people: peopleRows(), models: modelRows(), apps: appRows() }
    for (const [id, html] of Object.entries(parts)) {
      const el = wsBody[id]
      if (!el) continue
      el.innerHTML = html ?? ""
      el.closest("section").hidden = !html
    }
    // what the Pro and Studio group comes with, said once by its name on a plan without it
    const note = root.querySelector("[data-pro] [data-plan-note]")
    if (note) note.innerHTML = data.plan && !PAID.includes(data.plan) ? `<a href="${PLANS_URL}" target="_blank" rel="noopener">Part of Pro and Studio · See plans</a>` : ""
  }
  wire()
  applyFilter()
}

const admin = () => data?.s?.you?.role === "admin" || data?.s?.you?.role === "owner"
const set = (rows) => `<div class="set">${rows.filter(Boolean).join("")}</div>`

/** the web's Your account: the person's photo, name, email and role, and About me */
function accountRows() {
  const { me } = data
  if (!me) return set([row({ ic: icon("key"), title: "Signed in with a key", sub: "A key isn't a person, so it has no account. Sign in with your email to have one.", q: "account" })])
  return set([youRow(me), aboutRow(me)])
}
const youRow = (me) => row({
  ic: `<button class="set-pic" data-more="me:picture" title="Change your photo" aria-label="Change your photo">${mePic()}<i>${icon("image", 14)}</i></button>`,
  title: `<span class="inl" data-edit="me-name" title="Change your name">${me.name ? esc(me.name) : `<em>Add your name</em>`}</span>`,
  sub: esc(me.email ?? ""),
  right: me.role ? `<span class="pill">${esc(ROLE_NAME[me.role] ?? me.role)}</span>` : "",
  q: "account profile name photo picture email",
})
const aboutRow = (me) => row({
  ic: icon("edit"),
  title: "About me",
  sub: `<span class="inl about" data-edit="me-about" title="Edit">${me.about ? esc(me.about) : `<em>A line or two about you: what you do, what you look after</em>`}</span>`,
  q: "about bio profile",
})

/** Workspace: its name, Pause all work, Paid tools, and Clients when it has them (or is a cloud workspace) */
function workspaceRows() {
  const { s, usage, clients, me } = data
  const paused = !!s?.paused
  const asking = inline?.kind === "pause"
  const spent = usage?.total_usd ?? 0
  const limit = s?.limit_usd
  const f = limit ? spent / limit : 0
  return set([
    row({
      ic: admin() ? `<button class="set-pic sq" data-more="logo:ws" title="Change the logo" aria-label="Change the logo">${wsPic(s)}<i>${icon("image", 14)}</i></button>` : wsPic(s),
      title: admin() ? `<span class="inl" data-edit="ws-name" title="Rename">${esc(s?.workspace?.name ?? state.ws)}</span>` : esc(s?.workspace?.name ?? state.ws),
      sub: onThisComputer() ? `On ${esc(thisMachine)}` : "raea cloud",
      // switching is the rail's first button on the desktop; the web keeps it here
      right: !desk() && (state.workspaces.length > 1 || state.staff) ? `<button class="change" id="ws-switch">Switch</button>` : "",
      q: "workspace name logo rename switch",
    }),
    // on a cloud workspace in the app, the person as this workspace knows them
    desk() && me ? youRow(me) : "",
    row({
      ic: icon("pause"),
      title: "Pause all work",
      sub: asking ? "Pause every agent and project now?" : paused ? "Paused: nothing new starts and no paid tool runs" : "Agents and projects run as usual",
      tone: paused && !asking ? "warn" : "",
      right: asking ? confirmButtons("Pause") : `<button class="switch" data-pause role="switch" aria-checked="${paused}" aria-label="Pause all work"></button>`,
      q: "pause stop resume running",
    }),
    row({
      ic: icon("wallet"),
      title: "Paid tools",
      sub: limit != null ? `Limit ${money(limit)} a month` : "No limit",
      tone: toneOf(f),
      v: `${money(spent)} this month`,
      go: "#/settings/paid-tools",
      q: "spending usage cost budget limit monthly agents",
    }),
    // (Clients is its own section now, in Pro and Studio)
  ])
}

/** a cloud workspace's people (an Enterprise's), with People on projects in the app */
function peopleRows() {
  if (onThisComputer()) return null
  const { people } = data
  return set([
    ...people.map((p) => row({ ic: `<span class="set-av">${esc((p.name || p.email)[0].toUpperCase())}</span>`, title: esc(p.name || p.email), sub: `${esc(p.email)}${p.status !== "active" ? ` · invited ${ago(p.invited_at)}` : p.last_seen_at ? ` · seen ${ago(p.last_seen_at)}` : ""}`, right: `<span class="pill${p.role !== "member" ? " ok" : ""}">${ROLE_NAME[p.role] ?? "Member"}</span>${admin() ? more(`person:${p.id}`) : ""}`, q: `person ${p.role} ${p.status}` })),
    admin() ? row({ ic: icon("plus"), title: "Invite someone", sub: "They get an email to join this workspace", right: `<button class="change" data-invite>Invite</button>`, q: "add member people" }) : "",
    desk() ? row({ ic: icon("users"), title: "People on projects", sub: "Who's on each project, and projects shared with you", go: "#/settings/people-on-projects", q: "collaborators shared with you invite project" }) : "",
  ])
}

/** a cloud workspace's models; a workspace on this computer runs on Your AI */
function modelRows() {
  if (!composioHere()) return null
  const { models } = data
  return set([
    ...models.map((m) => row({ ic: icon(m.provider === "google" ? "gemini" : "claude"), title: esc(m.label || (m.provider === "google" ? "Gemini" : "Claude")), sub: `${esc(m.hint ?? "")}${m.checked_at ? ` · checked ${ago(m.checked_at)}` : ""}${m.provider === "google" && m.models?.length ? ` · ${esc(neonOf(m.models))}` : ""}`, right: `${pillOf(m)}<button class="change" data-check="${m.id}">Check</button>${admin() ? more(`model:${m.id}`) : ""}`, q: `subscription model key ${m.provider === "google" ? "gemini google" : "claude anthropic"}` })),
    models.length ? "" : row({ ic: icon("models"), title: "No model yet", sub: "Projects run on this workspace's own Claude or Google AI subscription: connect one" }),
  ]) + (admin() ? addCards([
    { ic: icon("claude", 16), title: "Connect Claude", sub: "Pro or Max plan", attr: "data-claude", q: "add subscription sign in link claude anthropic" },
    { ic: icon("gemini", 16), title: "Connect Gemini", sub: "Google AI Pro or Ultra", attr: "data-gemini", q: "add subscription sign in google gemini neon" },
  ]) : "")
}

function appRows() {
  if (!composioHere()) return null
  const { accounts } = data
  return set([
    ...znRows(null, null),
    ...accounts.map((a) => row({ ic: `<img class="ui-logo" src="${esc(a.logo || "")}" width="18" height="18" alt="">`, title: esc(a.name), sub: a.status === "active" ? "Connected: agents can read and post here" : "The sign-in ran out: connect it again", tone: a.status === "active" ? "" : "warn", right: `<span class="pill${a.status === "active" ? " ok" : " wait"}">${a.status === "active" ? "Active" : "Expired"}</span>${admin() ? more(`account:${a.id}`) : ""}`, q: `app integration ${a.status}` })),
    admin() ? row({ ic: icon("plus"), title: "Connect an app", sub: "Drive, Trello, Slack, Asana, Linear, Notion and more", right: `<button class="change" data-connect>Connect</button>`, q: "add integration composio" }) : "",
  ])
}

/** Settings › Paid tools: what agents' paid tools cost this month, by agent and by tool, and the limit */
function paidTools() {
  const { s, usage, agents } = data
  const by = (usage?.by_agent ?? []).filter((a) => a.spent_usd > 0 || a.budget)
  const tools = (usage?.by_tool ?? []).filter((t) => t.usd >= 0.005)
  const top = Math.max(0.0001, ...by.map((a) => a.spent_usd), ...tools.map((t) => t.usd))
  const editing = inline?.kind === "limit"
  const since = usage ? new Date(usage.starts).toLocaleDateString([], { month: "long", day: "numeric", timeZone: "UTC" }) : ""
  return `<section class="set-group"><div class="sec-head">This month</div>${set([
    row({ ic: icon("wallet"), title: `${money(usage?.total_usd ?? 0)} this month`, sub: since ? `Since ${since}` : "", q: "usage cost month" }),
    ...by.map((a) => { const ag = agents.find((x) => x.id === a.id); return row({ ic: headIcon(ag?.look, 16), title: esc(a.name), sub: `${a.budget ? `Spends up to $${a.budget.usd} a ${a.budget.period}` : "No budget of its own"}${meter(a.budget ? a.spent_usd / a.budget.usd : a.spent_usd / top)}`, v: money(a.spent_usd), q: "agent usage budget" }) }),
    ...tools.map((t) => row({ ic: icon("gauge"), title: esc(t.name), sub: meter(t.usd / top), v: money(t.usd), q: "tool usage" })),
    by.length || tools.length ? "" : row({ title: "Nothing paid yet this month" }),
  ])}</section>
  <section class="set-group">${set([
    editing
      ? row({ ic: icon("gauge"), title: "Paid tools limit", sub: "In dollars a month. Empty for no limit.", right: `<span class="ctl"><input class="set-field" data-inline-field inputmode="decimal" size="6" placeholder="100" value="${s?.limit_usd != null ? esc(String(s.limit_usd)) : ""}" aria-label="Paid tools limit in dollars"><button class="change key" data-inline-ok>Save</button><button class="change" data-inline-cancel>Cancel</button></span>`, q: "budget cap limit" })
      : row({ ic: icon("gauge"), title: "Paid tools limit", sub: "Agents stop using paid tools at this each month. Rendering is free.", v: s?.limit_usd != null ? money(s.limit_usd) : "None", right: admin() ? `<button class="change" data-inline="limit">Change</button>` : "", q: "budget cap limit monthly" }),
  ])}</section>`
}

/** a client's fields, inline in its row */
const DELIVER_APPS = [["drive", "Google Drive"], ["dropbox", "Dropbox"], ["box", "Box"], ["frameio", "Frame.io"], ["slack", "Slack"]]
const clientForm = (c, id) => {
  const confirming = inline?.kind === "client-remove" && inline.id === id
  return `<div class="set-row stack" data-client-form="${esc(id)}">
    <div class="set-fields">
      <label for="cf-name">Name</label><input class="set-field" id="cf-name" data-f="name" value="${esc(c?.name ?? "")}" placeholder="Inkwhorl">
      <label for="cf-email">Delivery email</label><input class="set-field" id="cf-email" data-f="email" value="${esc(c?.email ?? "")}" placeholder="producer@client.com">
      <label for="cf-app">Also send deliveries to</label><select class="set-field" id="cf-app" data-f="app"><option value="">Nowhere else</option>${DELIVER_APPS.map(([v, l]) => `<option value="${v}"${c?.deliver?.app === v ? " selected" : ""}>${l}</option>`).join("")}</select>
      <label for="cf-path">Where in it</label><input class="set-field" id="cf-path" data-f="path" value="${esc(c?.deliver?.path ?? "")}" placeholder="Clients/Inkwhorl/Delivered">
    </div>
    <div class="set-actions">${confirming
      ? `<span class="left tone-fail">Remove ${esc(c.name)}? Its files, forms and apps move to the workspace.</span><button class="change" data-client-keep>Cancel</button><button class="change danger" data-client-remove-ok>Remove</button>`
      : `${c ? `<button class="change left tone-fail" data-client-remove>Remove client</button>` : ""}<button class="change" data-inline-cancel>Cancel</button><button class="change key" data-client-save>${c ? "Save" : "Add"}</button>`}</div>
  </div>`
}
/** Settings › Clients: each client, edited in its row; Add a client last */
function clientsPage() {
  const { clients } = data
  return set([
    ...clients.map((c) => row({ ic: clientMark(c, 22), title: esc(c.name), sub: esc([c.kit?.site, (c.kit?.contacts ?? []).length ? `${c.kit.contacts.length} contact${c.kit.contacts.length === 1 ? "" : "s"}` : "", c.email ? `deliveries to ${c.email}` : ""].filter(Boolean).join(" · ") || "Its logo, colours, site and contacts"), right: (c.kit?.colors ?? []).slice(0, 4).map((h) => `<i class="cl-dot" style="--c:${esc(h)}"></i>`).join(""), go: `#/settings/client-${c.id}`, q: `client ${c.kit?.site ?? ""}` })),
    clients.length ? "" : row({ ic: icon("briefcase"), title: "No clients yet", sub: "Each brand's own files, forms and connected apps" }),
    admin() ? (inline?.kind === "client" && inline.id === "new" ? clientForm(null, "new") : row({ ic: icon("plus"), title: "Add a client", right: `<button class="change" data-inline="client" data-id="new">Add</button>`, q: "new brand" })) : "",
  ])
}

const PAID = ["pro", "studio", "team", "enterprise"]
const logoSrc = (u) => (u?.startsWith("/") ? BASE + u : u)
// the workspace's projects, read once a client's page opens: the page lists that client's (11-28: from a client there
// was no way to its work)
let allProjects = null
function clientProjects(id) {
  if (!allProjects) { allProjects = "loading"; api("/v1/projects?limit=300").then((j) => (allProjects = j.data ?? []), () => (allProjects = [])).then(() => render()) }
  if (allProjects === "loading") return [row({ ic: icon("folder"), title: "Looking…" })]
  const list = allProjects.filter((p) => p.client === id).sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0))
  if (!list.length) return [row({ ic: icon("folder"), title: "No projects yet", sub: "A project made for this client shows here" })]
  return [...list.slice(0, 12).map((p) => row({ ic: icon("folder"), title: esc(p.title), sub: esc(STATUS[p.status] ?? ""), go: `#/projects/${encodeURIComponent(p.id)}`, q: "project work" })),
    list.length > 12 ? row({ ic: icon("board"), title: `All ${list.length} projects`, sub: "On the Projects page, search this client's name", go: "#/projects" }) : ""]
}
/** Settings › a client: its brand (logo, site, colours, what it does), its contacts, its deliveries; Fill in from the
 *  web on Pro and Studio */
function clientPage(id) {
  const c = data.clients.find((x) => x.id === id)
  if (!c) return set([row({ ic: icon("briefcase"), title: "No such client", sub: "It may have been removed" })])
  const k = c.kit ?? {}, me = admin()
  const sw = (k.colors ?? []).map((h) => `<button type="button" class="cl-sw" ${me ? `data-cl-color="${esc(h)}" title="${esc(h)}: click to remove"` : `title="${esc(h)}"`} style="--c:${esc(h)}" aria-label="${esc(h)}"></button>`).join("")
  const contacts = k.contacts ?? []
  return `<div class="cl-head">${clientMark(c, 56)}<div class="cl-who"><b>${esc(c.name)}</b><span>${k.site ? `<a href="https://${esc(k.site)}" target="_blank" rel="noopener">${esc(k.site)}</a>` : "No site yet"}</span></div>
    ${me ? `<button type="button" class="change key" data-cl-fill title="Its logo, colours, what it does and its contact address, from its brand on the web (context.dev)">${icon("sparkles", 14)} Fill in from the web${data.plan && !PAID.includes(data.plan) ? planChip("Pro") : ""}</button>` : ""}</div>
  <section class="set-group"><h3 class="set-gh">Brand</h3>${set([
    row({ ic: c.logo ? `<img class="cl-logo" src="${esc(logoSrc(c.logo))}" alt="">` : icon("image"), title: "Logo", sub: k.logo ? "Set for this client" : c.logo ? "From its fingerprint or its site" : "None yet", right: me ? `<button class="change" data-cl="logo">Change</button>` : "", q: "logo" }),
    row({ ic: icon("globe"), title: "Site", sub: me ? `<span class="inl" data-edit="cl-site" title="Change">${k.site ? esc(k.site) : "<em>Add its site</em>"}</span>` : esc(k.site || "None"), q: "site web domain" }),
    row({ ic: icon("palette"), title: "Colours", sub: `<span class="cl-sws">${sw || (me ? "" : "<em>None yet</em>")}${me ? `<label class="cl-add" title="Add a colour"><input type="color" data-cl-newcolor value="#f0612e" aria-label="Add a colour">${icon("plus", 12)}</label>` : ""}</span>`, q: "colours colors palette" }),
    row({ ic: icon("edit"), title: "What it does", sub: me ? `<span class="inl about" data-edit="cl-about" title="Edit">${k.about ? esc(k.about) : "<em>A line or two about it</em>"}</span>` : esc(k.about || "Nothing yet"), q: "about description" }),
  ])}</section>
  <section class="set-group"><h3 class="set-gh">Contacts</h3>${set([
    ...contacts.map((p, i) => row({ ic: `<span class="cl-av">${esc((p.name || "?")[0].toUpperCase())}</span>`, title: esc(p.name), sub: esc([p.role, p.email].filter(Boolean).join(" · ")), right: me ? `<button class="change" data-cl-contact="${i}">Edit</button>` : "", q: "contact person email" })),
    contacts.length ? "" : row({ ic: icon("users"), title: "No contacts yet", sub: "The people there you work with" }),
    me ? row({ ic: icon("plus"), title: "Add a contact", right: `<button class="change" data-cl-contact="new">Add</button>`, q: "contact add new" }) : "",
  ])}</section>
  <section class="set-group"><h3 class="set-gh">Projects</h3>${set(clientProjects(c.id))}</section>
  <section class="set-group"><h3 class="set-gh">Deliveries</h3>${set([
    row({ ic: icon("send"), title: "Delivery contact", sub: esc(c.email || "None: deliveries aren't emailed"), right: me ? `<button class="change" data-cl="deliver">Edit</button>` : "", q: "delivery email" }),
    row({ ic: icon("folder"), title: "Also sent to", sub: esc(c.deliver ? `${c.deliver.path} (${c.deliver.app})` : "Nowhere else"), q: "delivery drive" }),
  ])}</section>
  <section class="set-group"><h3 class="set-gh">Ad and social accounts</h3>${set(znRows(c.id, c))}</section>
  ${me ? `<section class="set-group">${set([row({ ic: icon("trash"), title: "Remove client", sub: "Its files, forms and apps move to the workspace", right: `<button class="change danger" data-cl="remove">Remove</button>`, q: "remove delete client" })])}</section>` : ""}`
}
/* ---------- ad and social accounts through Zernio (harness/zernio.ts, 12-02) ----------
   The workspace's own under Connected apps; each client's on its page, with the link sent to someone there: a page in
   the workspace's brand where they sign in on each platform and choose the accounts. Read once per page open. */
const ZN_LOGO = { metaads: "facebook", googleads: "googleads", redditads: "reddit", facebookads: "facebook", tiktokads: "tiktok", linkedinads: "linkedin", pinterestads: "pinterest", xads: "x", twitterads: "x", snapchatads: "snapchat", twitter: "x" }
const ZN_NAME = { metaads: "Meta Ads", tiktokads: "TikTok Ads", googleads: "Google Ads", linkedinads: "LinkedIn Ads", snapchatads: "Snapchat Ads", pinterestads: "Pinterest Ads", xads: "X Ads", redditads: "Reddit Ads", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook", linkedin: "LinkedIn", twitter: "X", threads: "Threads", pinterest: "Pinterest" }
let zn = {} // "" for the workspace's own, else a client's id -> what /v1/zernio/accounts said, or "loading"
function znOf(client) {
  const k = client ?? ""
  if (!zn[k]) { zn[k] = "loading"; api(`/v1/zernio/accounts${client ? `?client=${encodeURIComponent(client)}` : ""}`).then((j) => (zn[k] = j), () => (zn[k] = { data: [], link: null, on: false, failed: true })).then(() => render()) }
  return zn[k] === "loading" ? null : zn[k]
}
const znAgain = (client) => { delete zn[client ?? ""]; render() }
function znRows(client, c) {
  const z = znOf(client)
  if (!z) return [row({ ic: icon("plug"), title: "Looking…" })]
  if (!z.on) return client || z.failed ? [row({ ic: icon("plug"), title: z.failed ? "Couldn't read the accounts" : "Ad and social accounts", sub: z.failed ? "Try again in a moment" : "Not set up on this server yet" })] : []
  const me = admin()
  const rows = z.data.map((a) => row({ ic: logo(ZN_LOGO[a.platform] ?? a.platform, 18), title: esc(a.name), sub: `${esc(ZN_NAME[a.platform] ?? a.platform)}${a.kind === "ads" ? " · ad account" : ""}${a.ok ? "" : " · needs connecting again"}`, tone: a.ok ? "" : "warn", right: me ? `<button class="change" data-zn-remove="${esc(a.id)}" data-zn-client="${esc(client ?? "")}">Disconnect</button>` : "", q: "ad account social connected zernio meta tiktok google" }))
  if (client && !rows.length) rows.push(row({ ic: icon("plug"), title: "Nothing connected yet", sub: `Send ${esc(c.name)} a link: they sign in on each platform and choose the accounts`, q: "ad account social" }))
  if (client) rows.push(z.link
    ? row({ ic: icon("link"), title: "Connect link", sub: `${z.link.sent_to ? `Sent to ${esc(z.link.sent_to)} · ` : ""}works until ${new Date(z.link.expires_at).toLocaleDateString([], { month: "short", day: "numeric" })}`, right: `<button class="change" data-zn-copy>Copy</button> <button class="change" data-zn-send>Email it</button>${me ? ` <button class="change danger" data-zn-stop>Stop</button>` : ""}`, q: "link send client connect" })
    : row({ ic: icon("send"), title: "Send a connect link", sub: `A page in your brand where ${esc(c.name)} connects their ad and social accounts`, right: `<button class="change" data-zn-send>Email it</button> <button class="change key" data-zn-copy>Copy a link</button>`, q: "link send client connect" }))
  rows.push(row({ ic: icon("plus"), title: client ? "Connect one yourself" : "Connect an ad or social account", sub: client ? "When you sign in to their accounts for them" : "Meta, TikTok, Google, LinkedIn and more: ad accounts and accounts to post from", right: `<button class="change" data-zn-connect="${esc(client ?? "")}">Connect</button>`, q: "connect ad account social meta tiktok google" }))
  return rows
}
async function znConnect(client) {
  const z = znOf(client)
  if (!z?.platforms) return
  const opt = (p, ads) => ({ value: `${ads ? "ads" : "post"}:${p.id}`, label: ads ? p.name : `${p.name} (to post from)`, icon: logo(ZN_LOGO[p.id] ?? p.id, 18) })
  const pick = await choose({ title: "Connect an account", compact: true, options: [...z.platforms.ads.map((p) => opt(p, true)), ...z.platforms.posting.map((p) => opt(p, false))] })
  if (!pick) return
  const [kind, platform] = pick.split(":")
  try {
    const r = await api("/v1/zernio/connect", { method: "POST", body: JSON.stringify({ platform, ads: kind === "ads", client: client || undefined }) })
    if (r.redirect_url) { window.open(r.redirect_url, "_blank", "noopener"); toast("Finish signing in on the tab that opened, then come back") } else toast("Already connected")
  } catch (e) { toast(`Couldn't: ${e.message}`) }
}
/** the client's link: copied (an existing one as it is), or made new and emailed to an address asked for */
async function znLink(c, how) {
  const z = znOf(c.id)
  try {
    if (how === "copy") {
      const url = z?.link?.url ?? (await api("/v1/zernio/link", { method: "POST", body: JSON.stringify({ client: c.id }) })).url
      await copy(url, `Link copied: send it to ${c.name}`)
      return znAgain(c.id)
    }
    const to = await ask({ title: `Email ${c.name} the link`, body: "A new link goes to this address, in your brand. The link before it stops working.", input: "line", value: c.email ?? c.kit?.contacts?.find((k) => k.email)?.email ?? "", placeholder: "producer@client.com", ok: "Send" })
    if (!to) return
    const r = await api("/v1/zernio/link", { method: "POST", body: JSON.stringify({ client: c.id, email: to.trim() }) })
    toast(r.emailed ? `Sent to ${r.sent_to}` : `Made, but not sent: ${r.why ?? "email isn't set up"}`)
    znAgain(c.id)
  } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/** a client's kit with `part` changed (its accounts left as they are) */
async function patchKit(c, part, said = "Saved") {
  const { accounts: _a, ...kit } = c.kit ?? {}
  await act(() => api(`/v1/clients/${c.id}`, { method: "PATCH", body: JSON.stringify({ kit: { ...kit, ...part } }) }), said)
}
async function fillClient(c) {
  toast(`Looking ${c.name} up…`)
  try {
    const r = await api(`/v1/clients/${c.id}/fill`, { method: "POST", body: "{}" })
    toast(r.filled?.length ? `Filled in from ${r.domain}: ${r.filled.join(", ")}` : `Nothing new on ${r.domain}: what's here is kept`)
    await load()
  } catch (e) { refused(e, "clients", "fill it in") }
}
async function editContact(c, at) {
  const list = [...(c.kit?.contacts ?? [])]
  const was = at === "new" ? null : list[Number(at)]
  const v = await form({ title: was ? `${was.name}` : `A contact at ${c.name}`, ok: was ? "Save" : "Add", fields: [
    { key: "name", label: "Name", type: "line", value: was?.name ?? "", placeholder: "Ada Park", required: false },
    { key: "email", label: "Email", type: "line", value: was?.email ?? "", placeholder: "ada@client.com", required: false },
    { key: "role", label: "What they do there", type: "line", value: was?.role ?? "", placeholder: "Brand lead", required: false, hint: was ? "Clear the name and email to remove them" : "" },
  ] })
  if (!v) return
  const next = { name: (v.name ?? "").trim(), email: (v.email ?? "").trim(), role: (v.role ?? "").trim() }
  if (was) { if (next.name || next.email) list[Number(at)] = next; else list.splice(Number(at), 1) }
  else if (next.name || next.email) list.push(next)
  else return
  await patchKit(c, { contacts: list }, was && !(next.name || next.email) ? "Removed" : "Saved")
}

/** the search: row by row, across the workspace's rows and the app's; a section whose name matches shows whole */
function applyFilter() {
  if (!root) return 0
  let any = 0
  root.querySelectorAll("section[data-sec], [data-detail]").forEach((sec) => {
    const head = sec.querySelector(".sec-head")?.textContent.toLowerCase() ?? ""
    let n = 0
    sec.querySelectorAll(".set-row, .set-add").forEach((r) => {
      const on = !filter || head.includes(filter) || (r.dataset.q ?? r.textContent.toLowerCase()).includes(filter)
      r.hidden = !on
      if (on) n++
    })
    if (sec.matches("section[data-sec]")) sec.hidden = filter ? n === 0 : sec.hidden && !sec.querySelector(".set-row")
    any += n
  })
  const none = root.querySelector("#set-none")
  if (none) none.hidden = any > 0
  syncJump()
  return any
}

/** the app's rows come in after their section is drawn: the search reads them as they do */
function watchApp() {
  watch?.disconnect()
  // (applyFilter only sets rows' hidden, an attribute, so it doesn't wake this again)
  watch = new MutationObserver(() => filter && applyFilter())
  watch.observe(root, { childList: true, subtree: true })
}

/* ---------- changes ---------- */

// (a change a plan doesn't include, custom branding, is the plan's card with the way to it: plan.js)
const act = async (fn, said) => { try { await fn(); if (said) toast(said); await load() } catch (e) { refused(e, "brand") } }

/** a sign-in's state: answering, not answering (and why), or not checked because the box didn't answer (it still runs) */
const unchecked = (m) => /^couldn't check/i.test(m.note ?? "")
const pillOf = (m) => (m.ok && unchecked(m) ? `<span class="pill" title="${esc(m.note)}">Couldn't check</span>` : `<span class="pill${m.ok ? " ok" : " wait"}">${m.ok ? "Answering" : esc(m.note || "Not answering")}</span>`)

/** a sign-in checked now (11-25, Shane: "when i press check i want to immediately know if its checking"): its button
 *  and pill say Checking at once, with the seconds counting (a sleeping box takes a while to wake), and the answer
 *  is said when it comes */
async function checkModel(id) {
  const btn = root?.querySelector(`[data-check="${id}"]`)
  const row = btn?.closest(".set-row")
  const pill = row?.querySelector(".pill")
  const was = pill ? { text: pill.textContent, cls: pill.className } : null
  const t0 = Date.now()
  const say = () => { if (btn) btn.innerHTML = `<span class="set-spin"></span>Checking${Date.now() - t0 > 2500 ? ` ${Math.round((Date.now() - t0) / 1000)}s` : "…"}` }
  if (btn) { btn.disabled = true; btn.classList.add("busy"); say() }
  if (pill) { pill.className = "pill checking"; pill.textContent = "Checking…" }
  const tick = setInterval(say, 1000)
  try {
    const k = await api(`/v1/settings/models/${id}/check`, { method: "POST", body: "{}" })
    toast(k.ok && unchecked(k) ? `Couldn't check ${k.label || "it"}: raea's agent computer isn't answering. It stays connected` : k.ok ? `${k.label || "It"} is answering` : `${k.label || "It"} isn't answering: ${k.note || "no answer"}`)
    await load()
  } catch (e) {
    toast(`Couldn't check: ${e.message}`)
    if (pill && was) { pill.className = was.cls; pill.textContent = was.text }
    if (btn) { btn.disabled = false; btn.classList.remove("busy"); btn.textContent = "Check" }
  } finally { clearInterval(tick) }
}

/** the workspace's logo from its site: the brand's icon, else the site's (POST /v1/workspaces/:id/logo/find) */
async function findLogo() {
  const d = await ask({ title: "Find your logo", body: "Your site, like halden.studio. Leave it empty to use your team's work email.", input: "line", placeholder: "yourcompany.com", ok: "Find it", required: false })
  if (d === null) return
  act(async () => { await api(`/v1/workspaces/${state.ws}/logo/find`, { method: "POST", body: JSON.stringify(d ? { domain: d } : {}) }); forgetWsLogo(state.ws) }, "Logo found")
}
function uploadPhoto() {
  const i = Object.assign(document.createElement("input"), { type: "file", accept: "image/png,image/jpeg,image/webp" })
  i.onchange = () => i.files[0] && act(async () => {
    const f = i.files[0]
    if (f.size > 1024 * 1024) throw new Error("a photo is at most 1 MB")
    const r = await fetch(`${BASE}/v1/me/picture`, { method: "PUT", body: f, credentials: "include", headers: { "content-type": f.type, "x-requested-with": "raea-studio" } })
    if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error?.message ?? `${r.status}`)
    myPhoto = { for: null, url: null }
  }, "Photo saved")
  i.click()
}
function uploadLogo() {
  const i = Object.assign(document.createElement("input"), { type: "file", accept: "image/png,image/jpeg,image/webp,image/svg+xml" })
  i.onchange = () => i.files[0] && act(async () => {
    const f = i.files[0]
    if (f.size > 1024 * 1024) throw new Error("a logo is at most 1 MB")
    const r = await fetch(`${BASE}/v1/workspaces/${state.ws}/logo`, { method: "PUT", body: f, credentials: "include", headers: { "content-type": f.type, "x-requested-with": "raea-studio" } })
    if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error?.message ?? `${r.status}`)
    forgetWsLogo(state.ws)
  }, "Logo saved")
  i.click()
}

async function invite() {
  const v = await form({ title: "Invite people", fields: [
    { key: "emails", label: "Emails", type: "emails", placeholder: "name@company.com" },
    { key: "role", label: "Role", type: "choice", segmented: true, options: [{ value: "member", label: "Member", icon: icon("user", 14) }, { value: "admin", label: "Admin", icon: icon("key", 14) }, ...(canOwn() ? [{ value: "owner", label: "Owner", icon: icon("star", 14) }] : [])], value: "member" },
  ], ok: "Send invites" })
  // one invite each (POST /v1/settings/people takes one address); each says how it went
  if (v) act(async () => { for (const email of v.emails) sent(await api("/v1/settings/people", { method: "POST", body: JSON.stringify({ email, role: v.role }) }), email) })
}
/** how an invite went: emailed, or (no email here, or it bounced) its link copied to send by hand */
function sent(r, email) {
  if (r.sent === false && r.link) { copy(r.link, `Couldn't email ${email}: their invite link is copied, send it yourself`); return }
  toast(`Invite sent to ${email}. They sign in with Google${r.mode === "workos" ? " as that address" : ""}.`)
}
/** the tab a sign-in opens in, while the box starts it (it can take a few seconds): the provider's mark in a turning
 *  ring and what's happening, in the dashboard's type and colours, light or dark; it goes on to claude.com or Google
 *  once the sign-in is ready. Opened on the click, as Safari blocks a tab opened after an await */
function connectingTab(who) {
  const tab = window.open("about:blank", "_blank")
  if (!tab) return null
  tab.opener = null
  const p = who === "google" ? { name: "Gemini", site: "Google", mark: geminiLogo(30) } : { name: "Claude", site: "claude.com", mark: claudeLogo(30) }
  const font = `${location.origin}/fonts/geist.woff2`
  tab.document.open()
  tab.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connecting ${p.name}…</title><meta name="color-scheme" content="light dark"><style>
@font-face{font-family:Geist;src:url(${font}) format("woff2");font-weight:100 900;font-display:swap}
:root{--page:#f9f7f3;--card:#fff;--ink:#141416;--ink-3:#75747b;--line:#e6e5e1;--ring:#141416}
@media (prefers-color-scheme:dark){:root{--page:#121214;--card:#1c1c1f;--ink:#f3f2ef;--ink-3:#9a99a0;--line:#2c2c30;--ring:#f3f2ef}}
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{display:grid;place-items:center;background:var(--page);color:var(--ink);font:15px/1.5 Geist,ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{display:grid;justify-items:center;gap:22px;padding:32px;text-align:center}
.mark{position:relative;width:88px;height:88px;display:grid;place-items:center}
.tile{width:60px;height:60px;border-radius:18px;background:var(--card);border:1px solid var(--line);display:grid;place-items:center;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px rgba(0,0,0,.06);animation:breathe 2.4s ease-in-out infinite}
.ring{position:absolute;inset:0;animation:spin 1.1s linear infinite}
.ring circle{fill:none;stroke-width:2;stroke-linecap:round}
.ring .track{stroke:var(--line)}.ring .arc{stroke:var(--ring);stroke-dasharray:70 207}
h1{margin:0;font-size:20px;font-weight:600;letter-spacing:-.01em}
p{margin:6px 0 0;color:var(--ink-3);min-height:1.5em;transition:opacity .3s}
.brand{position:fixed;bottom:22px;left:0;right:0;text-align:center;color:var(--ink-3);font-size:12.5px;letter-spacing:.02em}
@keyframes spin{to{transform:rotate(360deg)}}@keyframes breathe{50%{transform:scale(.96)}}
@media (prefers-reduced-motion:reduce){.ring,.tile{animation:none}}
</style></head><body><main role="status" aria-live="polite">
<div class="mark"><svg class="ring" viewBox="0 0 88 88" aria-hidden="true"><circle class="track" cx="44" cy="44" r="43"/><circle class="arc" cx="44" cy="44" r="43"/></svg><div class="tile">${p.mark}</div></div>
<div><h1>Connecting ${p.name}</h1><p id="say">Starting a secure sign-in…</p></div>
</main><div class="brand">raea cloud</div></body></html>`)
  tab.document.close()
  // what it says while it waits: the box is starting the sign-in, then it's on its way to the provider
  const lines = [[2500, `Getting ${p.site}'s sign-in ready…`], [7000, "Almost there. This can take a few seconds."], [16000, "Still working on it. Keep this tab open."]]
  for (const [ms, line] of lines) setTimeout(() => { try { const el = tab.document.getElementById("say"); if (el) el.textContent = line } catch {} }, ms)
  return tab
}

function connectClaude() {
  return flow(async () => {
    const how = await choose({ title: "Connect Claude", body: "A Claude Pro or Max plan", options: [
      { value: "me", icon: icon("claude"), label: "Sign in myself", hint: "Then paste its code here" },
      { value: "link", icon: icon("send"), label: "Send someone a link", hint: "For whoever has it" },
    ] })
    if (how === "link") {
      // the link is the next step, to copy: it works once, so it's never only on the clipboard
      try { const l = await api("/v1/settings/models/claude/links", { method: "POST", body: "{}" }); await ask({ title: "Send this link", body: "It works once, for a while.", reveal: l.url, ok: "Done" }) } catch (e) { toast(`Couldn't: ${e.message}`) }
      return
    }
    if (how !== "me") return
    // the tab is opened now, on the click (Safari blocks one opened after the box answers), and pointed at claude.com
    // once the sign-in has started; if it was blocked anyway, the next step has the link as a button
    const tab = connectingTab("claude")
    try {
      const si = await api("/v1/settings/models/claude/sign-in", { method: "POST", body: "{}" })
      if (tab && !tab.closed) tab.location.href = si.url
      const v = await form({
        title: "Paste the code",
        body: { text: "Copy the code claude.com shows.", link: { href: si.url, label: tab && !tab.closed ? "Open claude.com again" : "Open claude.com", icon: icon("claude") } },
        fields: [{ key: "code", label: "Code", type: "line", required: true, placeholder: "Paste the code from claude.com" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Claude", required: false }],
        ok: "Connect",
      })
      if (!v) return
      v.code = v.code.trim()
      await act(() => api(`/v1/settings/models/claude/sign-in/${si.id}`, { method: "POST", body: JSON.stringify(v) }), "Claude connected")
    } catch (e) { tab?.close(); toast(`Couldn't start the sign-in: ${e.message}`) }
  })
}
/** what a Google account's check found: whether Gemini 4 Neon is among the models Google offers it */
const neonOf = (ms) => (ms.some((m) => /neon/i.test(`${m.id} ${m.name}`)) ? "Gemini 4 Neon available" : `${ms.length} models, no Neon`)

/** while the Google sign-in waits for its address: the tab's title says so (it's the tab they come back to), the field
 *  takes focus when they do, and a pasted address that has Google's code in it is sent at once, with no button to find */
function waitForAddress() {
  const was = document.title
  document.title = "Paste the Google address · raea cloud"
  const input = () => document.getElementById("sh-f0")
  const onFocus = () => input()?.focus()
  const onPaste = (e) => {
    const box = input()
    if (!box || e.target !== box) return
    const text = (e.clipboardData?.getData("text") ?? "").trim()
    if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\/?\S*[?&]code=/.test(text)) return
    e.preventDefault()
    box.value = text
    box.dispatchEvent(new Event("input", { bubbles: true }))
    setTimeout(() => box.form?.requestSubmit(), 0)
  }
  window.addEventListener("focus", onFocus)
  document.addEventListener("paste", onPaste, true)
  return { done() { document.title = was; window.removeEventListener("focus", onFocus); document.removeEventListener("paste", onPaste, true) } }
}

function connectGemini() {
  return flow(async () => {
    const how = await choose({ title: "Connect Gemini", body: "A Google AI subscription, or a key from Google AI Studio", options: [
      { value: "google", icon: icon("gemini"), label: "Sign in with Google", hint: "Google One AI Pro or Ultra" },
      { value: "key", icon: icon("key"), label: "Paste a Gemini API key", hint: "AIza…, billed by Google" },
    ] })
    if (how === "key") {
      const v = await form({ title: "Gemini API key", fields: [{ key: "key", label: "Key", type: "line", required: true, placeholder: "AIza…" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Gemini", required: false }], ok: "Connect" })
      if (v) await act(() => api("/v1/settings/models", { method: "POST", body: JSON.stringify({ ...v, key: v.key.trim() }) }), "Gemini connected")
      return
    }
    if (how !== "google") return
    // in raea cloud's own browser, shown here (googlesignin.js): nothing to copy or paste. A box without one falls
    // back to the person's browser and the pasted address, below
    const { googleScreen } = await import("/googlesignin.js")
    const made = await googleScreen()
    if (!made) return
    if (!made.fallback) { toast("Gemini connected"); load(); return }
    const si = made.fallback
    // as with Claude: the tab opens on the click, and goes to Google once the box has a sign-in for it
    const tab = connectingTab("google")
    let back
    try {
      if (tab && !tab.closed) tab.location.href = si.url
      back = waitForAddress()
      const v = await form({
        title: "Paste the address",
        body: { text: "1. Approve on Google. 2. You land on a page saying 127.0.0.1 refused to connect. That's expected: Google sent its code to that address. 3. Copy the whole address from that tab's address bar (it starts http://127.0.0.1) and paste it here. It connects as soon as it's pasted.", link: { href: si.url, label: tab && !tab.closed ? "Open Google again" : "Open Google", icon: icon("gemini") } },
        fields: [{ key: "address", label: "Address", type: "line", required: true, placeholder: "http://127.0.0.1:…/?state=…&code=…" }, { key: "label", label: "Call it", type: "line", placeholder: "Our Gemini", required: false }],
        ok: "Connect",
      })
      back.done()
      if (!v) return
      v.address = v.address.trim()
      await act(() => api(`/v1/settings/models/google/sign-in/${si.id}`, { method: "POST", body: JSON.stringify(v) }), "Gemini connected")
    } catch (e) { back?.done(); tab?.close(); toast(`Couldn't start the sign-in: ${e.message}`) }
  })
}
export function connectApp() {
  return flow(async () => {
    const slug = await choose({ title: "Connect an app", compact: true, options: CONNECTABLE.map(([value, app, label]) => ({ value, label, icon: logo(app, 18) })) })
    if (!slug) return
    try {
      const r = await api("/v1/composio/connect", { method: "POST", body: JSON.stringify({ toolkit: slug }) })
      if (r.redirect_url) { window.open(r.redirect_url, "_blank", "noopener"); toast("Finish signing in on the tab that opened") } else toast("Connected")
      load()
    } catch (e) { toast(`Couldn't: ${e.message}`) }
  })
}
/* a client's details (11-23, Shane: "clients ... created with a contact email or default for that client on where we
   deliver"): its name, who its deliveries are emailed to, and a place in one of its tools they're sent by default */
const clientFields = (c) => [
  { key: "name", label: "Name", type: "line", placeholder: "Inkwhorl", required: true, value: c?.name ?? "" },
  { key: "email", label: "Delivery contact", type: "line", required: false, value: c?.email ?? "", placeholder: "producer@client.com", hint: "Deliveries for this client are emailed here by default" },
  { key: "app", label: "Also send deliveries to", type: "choice", value: c?.deliver?.app ?? "", options: [{ value: "", label: "Nowhere else" }, ...DELIVER_APPS.map(([value, label]) => ({ value, label, icon: logo(value, 16) }))] },
  { key: "path", label: "Where in it", type: "line", required: false, value: c?.deliver?.path ?? "", placeholder: "Clients/Inkwhorl/Delivered", hint: "A folder, project or channel, as it's named there" },
]
const clientBody = (v) => ({ name: v.name, email: v.email || null, deliver: v.app ? { app: v.app, path: v.path ?? "" } : null })
export async function addClient() {
  const v = await form({ title: "Add a client", fields: clientFields(null), ok: "Add", submit: (x) => api("/v1/clients", { method: "POST", body: JSON.stringify(clientBody(x)) }) })
  if (v) { toast(`Added ${v.name}`); load() }
}

/** a row's menu: the same order as every menu (actions, edit, copy, delete last) */
function rowMenu(key) {
  const [kind, id] = key.split(":")
  const del = (path, what, body) => ({ label: `${what}…`, danger: true, onSelect: async () => (await ask({ title: `${what}?`, body, ok: what, danger: true })) && act(() => api(path, { method: "DELETE" }), "Done") })
  if (kind === "me") return [
    { label: "Upload a photo…", icon: "image", onSelect: uploadPhoto },
    { label: "Remove the photo", danger: true, hidden: data?.me?.picture !== "uploaded", onSelect: () => act(async () => { await api("/v1/me/picture", { method: "DELETE" }); myPhoto = { for: null, url: null } }, "Removed") },
  ]
  if (kind === "logo") return [
    { label: "Find it from our site…", icon: "search", onSelect: findLogo },
    { label: "Upload an image…", icon: "image", onSelect: uploadLogo },
    { label: "Remove the logo", danger: true, hidden: !wsLogo(state.ws), onSelect: () => act(async () => { await api(`/v1/workspaces/${state.ws}/logo`, { method: "DELETE" }); forgetWsLogo(state.ws) }, "Removed") },
  ]
  if (kind === "person") {
    const p = data.people.find((x) => x.id === id)
    return [
      { label: "Resend invite", hidden: p.status === "active", onSelect: () => act(async () => sent(await api(`/v1/settings/people/${id}/resend`, { method: "POST", body: "{}" }), p.email)) },
      ...["owner", "admin", "member"].filter((r) => r !== p.role).map((r) => ({ label: `Make ${ROLE_NAME[r].toLowerCase()}`, hidden: p.status !== "active" || ((r !== "member" || p.role !== "member") && !canOwn()), onSelect: () => act(() => api(`/v1/settings/people/${id}`, { method: "PATCH", body: JSON.stringify({ role: r }) }), "Role changed") })),
      { label: "Copy email", onSelect: () => copy(p.email, "Copied") },
      "-",
      del(`/v1/settings/people/${id}`, p.status === "active" ? "Remove from workspace" : "Revoke invite", `${p.email} loses access to this workspace.`),
    ]
  }
  if (kind === "model") return [{ label: "Check now", icon: "again", onSelect: () => checkModel(id) }, "-", del(`/v1/settings/models/${id}`, "Disconnect", "Projects stop running on this subscription.")]
  if (kind === "account") {
    const a = data.accounts.find((x) => x.id === id)
    const app = CONNECTABLE.find((c) => c[2] === a.name)
    return [
      { label: "Connect again", hidden: a.status === "active" || !app, onSelect: () => api("/v1/composio/connect", { method: "POST", body: JSON.stringify({ toolkit: app[0] }) }).then((r) => r.redirect_url && window.open(r.redirect_url, "_blank", "noopener")) },
      "-",
      del(`/v1/composio/accounts/${id}`, "Disconnect", `Agents can no longer read or post in ${a.name} with this account.`),
    ]
  }
  return []
}

/* ---------- inline: a row turned into its field or its confirm, and back ---------- */

const open = (kind, id = null) => { inline = { kind, id }; render(); root?.querySelector("[data-inline-field], [data-client-form] [data-f=name]")?.focus() }
const close = () => { inline = null; render() }

async function saveLimit() {
  const v = root.querySelector("[data-inline-field]")?.value.trim() ?? ""
  const n = parseFloat(v)
  if (v && !(n >= 0)) return toast("That isn't an amount")
  inline = null
  await act(() => api("/v1/settings", { method: "PATCH", body: JSON.stringify({ limit_usd: v ? n : null }) }), v ? `Limit: $${n} a month` : "No limit")
}
async function saveClient(id) {
  const f = root.querySelector(`[data-client-form="${CSS.escape(id)}"]`)
  const v = Object.fromEntries([...f.querySelectorAll("[data-f]")].map((x) => [x.dataset.f, x.value.trim()]))
  if (!v.name) return toast("A client needs a name")
  const body = JSON.stringify({ name: v.name, email: v.email || null, deliver: v.app ? { app: v.app, path: v.path ?? "" } : null })
  inline = null
  await act(() => (id === "new" ? api("/v1/clients", { method: "POST", body }) : api(`/v1/clients/${id}`, { method: "PATCH", body })), id === "new" ? `Added ${v.name}` : "Saved")
}
async function pause(on) {
  inline = null
  await act(() => api(`/v1/settings/${on ? "pause" : "resume"}`, { method: "POST", body: "{}" }), on ? "Paused" : "Running again")
}

function wire() {
  const on = (sel, fn) => root.querySelectorAll(sel).forEach((b) => (b.onclick = fn))
  const sw = root.querySelector("#ws-switch")
  if (sw) dropdown(sw, () => [
    ...state.workspaces.map((w) => ({ label: w.name, icon: wsMark(w.name, w.id), checked: w.id === state.ws, hint: w.id, onSelect: () => switchTo(w.id) })),
    ...(state.staff ? ["-", { label: "Admin: every client", icon: "key", onSelect: () => (location.hash = "#/admin") }] : []),
  ], { align: "end" })
  root.querySelectorAll("[data-edit]").forEach((el) => (el.onclick = (e) => {
    e.preventDefault()
    const k = el.dataset.edit
    if (k === "ws-name") editInPlace(el, { value: data.s?.workspace?.name ?? "", placeholder: "Workspace name", save: async (v) => {
      if (!v) throw new Error("a workspace needs a name")
      await api(`/v1/workspaces/${state.ws}`, { method: "PATCH", body: JSON.stringify({ name: v }) })
      const w = state.workspaces.find((x) => x.id === state.ws)
      if (w) w.name = v
    } })
    const cl = view?.startsWith("client-") ? data.clients.find((x) => x.id === view.slice(7)) : null
    if (cl && k === "cl-site") editInPlace(el, { value: cl.kit?.site ?? "", placeholder: "embertoffee.com", save: (v) => patchKit(cl, { site: v }) })
    if (cl && k === "cl-about") editInPlace(el, { value: cl.kit?.about ?? "", multiline: true, placeholder: `What it does, in a line or two. ${mac ? "⌘↩" : "Ctrl+Enter"} to keep it`, save: (v) => patchKit(cl, { about: v }) })
    if (k === "me-name") editInPlace(el, { value: data.me?.name ?? "", placeholder: "Your name", save: (v) => api("/v1/me", { method: "PATCH", body: JSON.stringify({ name: v }) }) })
    if (k === "me-about") editInPlace(el, { value: data.me?.about ?? "", multiline: true, placeholder: `What you do, what you look after. ${mac ? "⌘↩" : "Ctrl+Enter"} to keep it`, save: (v) => api("/v1/me", { method: "PATCH", body: JSON.stringify({ about: v }) }) })
  }))
  const cl = view?.startsWith("client-") ? data.clients.find((x) => x.id === view.slice(7)) : null
  if (cl) {
    on("[data-cl-fill]", () => fillClient(cl))
    on("[data-zn-copy]", () => znLink(cl, "copy"))
    on("[data-zn-send]", () => znLink(cl, "email"))
    on("[data-zn-stop]", async () => (await ask({ title: "Stop the link?", body: `${cl.name}'s link stops working. What they connected stays connected.`, ok: "Stop", danger: true })) && api(`/v1/zernio/link?client=${encodeURIComponent(cl.id)}`, { method: "DELETE" }).then(() => { toast("Stopped"); znAgain(cl.id) }, (e) => toast(`Couldn't: ${e.message}`)))
    on("[data-cl-contact]", (e) => editContact(cl, e.currentTarget.dataset.clContact))
    on("[data-cl-color]", (e) => patchKit(cl, { colors: (cl.kit?.colors ?? []).filter((h) => h !== e.currentTarget.dataset.clColor) }, "Colour removed"))
    root.querySelector("[data-cl-newcolor]")?.addEventListener("change", (e) => { const h = e.target.value.toLowerCase(); if (!(cl.kit?.colors ?? []).includes(h)) patchKit(cl, { colors: [...(cl.kit?.colors ?? []), h] }, `Added ${h}`) })
    on("[data-cl=logo]", async () => {
      const v = await ask({ title: `${cl.name}'s logo`, body: "An image's address (https://…). Leave it empty to use its fingerprint's or its site's icon; Fill in from the web finds it.", input: "line", value: cl.kit?.logo ?? "", placeholder: "https://…/logo.png", required: false, ok: "Save" })
      if (v != null) patchKit(cl, { logo: v })
    })
    on("[data-cl=deliver]", async () => {
      const v = await form({ title: `Deliveries for ${cl.name}`, fields: clientFields(cl).slice(1), ok: "Save" })
      if (v) act(() => api(`/v1/clients/${cl.id}`, { method: "PATCH", body: JSON.stringify({ email: v.email || null, deliver: v.app ? { app: v.app, path: v.path ?? "" } : null }) }), "Saved")
    })
    on("[data-cl=remove]", async () => {
      if (!(await ask({ title: `Remove ${cl.name}?`, body: "Its files, forms and apps move to the workspace. Nothing is deleted with it.", ok: "Remove", danger: true }))) return
      await act(() => api(`/v1/clients/${cl.id}`, { method: "DELETE" }), "Removed")
      location.hash = "#/settings/clients"
    })
  }
  on("[data-invite]", invite)
  on("[data-claude]", connectClaude)
  on("[data-gemini]", connectGemini)
  on("[data-connect]", connectApp)
  on("[data-zn-connect]", (e) => znConnect(e.currentTarget.dataset.znConnect || null))
  on("[data-zn-remove]", async (e) => {
    const { znRemove: id, znClient: client } = e.currentTarget.dataset
    if (!(await ask({ title: "Disconnect this account?", body: "Agents can no longer run ads or post with it. It can be connected again.", ok: "Disconnect", danger: true }))) return
    try { await api(`/v1/zernio/accounts/${encodeURIComponent(id)}${client ? `?client=${encodeURIComponent(client)}` : ""}`, { method: "DELETE" }); toast("Disconnected"); znAgain(client || null) } catch (err) { toast(`Couldn't: ${err.message}`) }
  })
  // Pause all work: turning it on asks in the row first; turning it off doesn't
  on("[data-pause]", () => (data.s?.paused ? pause(false) : open("pause")))
  on("[data-inline]", (e) => open(e.currentTarget.dataset.inline, e.currentTarget.dataset.id ?? null))
  on("[data-inline-cancel]", close)
  on("[data-inline-ok]", () => (inline?.kind === "pause" ? pause(true) : inline?.kind === "limit" ? saveLimit() : close()))
  on("[data-client-save]", (e) => saveClient(e.currentTarget.closest("[data-client-form]").dataset.clientForm))
  on("[data-client-remove]", () => { inline = { kind: "client-remove", id: inline.id }; render() })
  on("[data-client-keep]", () => { inline = { kind: "client", id: inline.id }; render() })
  on("[data-client-remove-ok]", () => { const id = inline.id; inline = null; act(() => api(`/v1/clients/${id}`, { method: "DELETE" }), "Removed") })
  root.querySelectorAll("[data-inline-field], [data-client-form] input").forEach((f) => (f.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); close() }
    else if (e.key === "Enter") { e.preventDefault(); f.matches("[data-inline-field]") ? saveLimit() : saveClient(f.closest("[data-client-form]").dataset.clientForm) }
  }))
  root.querySelectorAll("[data-check]").forEach((b) => (b.onclick = () => checkModel(b.dataset.check)))
  root.querySelectorAll("[data-more]").forEach((b) => dropdown(b, () => rowMenu(b.dataset.more)))
}

/** where an argument lands: a detail page, a section of the first view, or the first view */
function show(arg) {
  // (the router hands over one part of the hash, "app": the old section is the next part, #/settings/app/<section>)
  const old = arg === "app" ? (location.hash.split("/")[3] ?? "") : arg?.startsWith("app/") ? arg.split("/")[1] : null
  const a = old !== null ? OLD_APP[old] ?? "account" : arg
  const next = a && (DETAILS[a] || /^client-cl-[0-9a-f]+$/.test(a)) && (desk() || !APP_DETAILS.includes(a)) ? a : null
  if (next !== view || !root.querySelector(".settings")) {
    view = next
    inline = null
    frame()
    render()
  }
  if (!next && a) scrollToSec(OLD_APP[a] ?? a)
  else root.closest("main, #main")?.scrollTo?.(0, 0)
}

/** a section brought to the top (#/settings/ai, the avatar's Signed in as): the app's sections fill in after the page
 *  is drawn, so it's kept at the top while they do, for a moment or until the person scrolls */
function scrollToSec(id) {
  const go = () => root?.querySelector(`[data-sec="${id}"]`)?.scrollIntoView({ block: "start" })
  go()
  const page = root?.querySelector(".settings")
  if (!page || typeof ResizeObserver !== "function") return
  const ro = new ResizeObserver(go)
  ro.observe(page)
  const stop = () => { ro.disconnect(); removeEventListener("wheel", stop, true); removeEventListener("keydown", stop, true); removeEventListener("pointerdown", stop, true) }
  addEventListener("wheel", stop, true); addEventListener("keydown", stop, true); addEventListener("pointerdown", stop, true)
  setTimeout(stop, 2000)
}

export default {
  title: "Settings",
  placeholder: "Search settings",
  // #/settings/<detail> opens that page, #/settings/<section> its section; #/settings/invite opens the invite form
  mount(el, arg) {
    root = el
    filter = ""
    view = undefined
    show(arg === "invite" ? null : arg)
    watchApp()
    loading = load().then(() => { if (arg === "invite" && root) invite() })
  },
  open(arg) { if (arg === "invite") loading?.then(() => invite()); else show(arg) },
  ready: () => loading,
  unmount() { offs.forEach((off) => typeof off === "function" && off()); watch?.disconnect(); spyOff?.(); spyOff = null; root = null; allProjects = null; offs = []; wsBody = {}; view = null; inline = null; watch = null },
  search(q, meta) { filter = q.toLowerCase(); const n = applyFilter(); if (q) meta(n ? `${n} setting${n === 1 ? "" : "s"}` : "Nothing found") },
  menu(t) { const b = t.closest(".set-row")?.querySelector("[data-more]"); return b ? rowMenu(b.dataset.more) : null },
}
