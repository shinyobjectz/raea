// What every page of the dashboard shares, without the dashboard: the API and how it's reached, the workspace it's in,
// and the few helpers every module draws with (esc, md, ago). app.js re-exports all of it, so a page imports it from
// either; the review (review.js) and what it needs import it from here, so a client's review link can run them
// without the rail, the routing and the sign-in (guest.js, served by the API: review-shell.ts).
export const $ = (s, el = document) => el.querySelector(s)
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
export const mac = /Mac|iP(hone|ad)/.test(navigator.platform)
/** what the computer the page is on is called, as the desktop app says it (apps/app src/lib/machine.ts osWords):
 *  "this Mac", "this PC" on Windows, "this computer" on Linux (11-26: Windows' menu said "This PC (on this Mac)") */
/** whether the open workspace reaches apps through Composio: raea cloud's (Enterprise) do; a workspace on this computer
 *  doesn't (11-26, Shane: "desktop connections are separate from cloud and enterprise ones, we only use composio for
 *  enterprise/cloud"). Its connections are raea.app's own Connections page (#/connections). */
export const composioHere = () => !globalThis.raeaDesktop?.onThisComputer?.()
/** the open workspace is this computer's own (raea.app's local cloud): no account, plan, invites or Composio of its own */
export const onThisComputer = () => !composioHere()
export const toolId = (t) => (t === "judge" ? "check" : t) // a tool group's id: raea-platform's check group was "judge" until 0.2.0 (read for one release: B124)
export const thisMachine = mac ? "this Mac" : /^Win/.test(navigator.platform) ? "this PC" : "this computer"
export const ago = (ms) => { if (!ms) return ""; const s = (Date.now() - ms) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago` }
export function md(s) {
  const lines = esc(s).split("\n")
  let out = "", list = null
  const inline = (t) => t.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>").replace(/`([^`]+)`/g, "<code>$1</code>")
  // a table as agents write them (a script's shot list, 11-26: it showed as rows of pipes): a row of cells, its rule
  // (|---|:---:|), then rows, each a line with a pipe in it
  const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim())
  const rule = (l) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l ?? "")
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.includes("|") && rule(lines[i + 1])) {
      if (list) { out += `</${list}>`; list = null }
      const head = cells(l), rows = []
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) rows.push(cells(lines[i]))
      i--
      out += `<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
      continue
    }
    const m = /^\s*(?:[-*]|(\d+)\.)\s+(.*)/.exec(l)
    if (m) { const t = m[1] ? "ol" : "ul"; if (list !== t) { if (list) out += `</${list}>`; out += `<${t}>`; list = t } out += `<li>${inline(m[2])}</li>`; continue }
    if (list) { out += `</${list}>`; list = null }
    const h = /^(#{1,3})\s+(.*)/.exec(l)
    if (h) { out += `<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`; continue }
    if (l.trim()) out += `<p>${inline(l)}</p>`
  }
  return out + (list ? `</${list}>` : "")
}

export const state = { ws: localStorage.getItem("board-ws") || "", workspaces: [], settings: null, staff: false, me: null }
// The network is transport.js's (sdk/contract: one contract, a transport per base): re-exported, so a page asks base.js
export { DESKTOP, LOCAL, BASE, KEY, authHeader, steady, api, request, fetchUrl, has, onWrite, useTransport, onSignedOut } from "/transport.js"
import { workspaceIs } from "/transport.js"
workspaceIs(() => state.ws)

// a project's status in one word, and where the board draws it: status.js (no page in it, so the tests read it too)
import { STATUS, STATUS_GROUP, statusWord, boardGroup } from "/status.js"
export { STATUS, STATUS_GROUP, statusWord, boardGroup }
