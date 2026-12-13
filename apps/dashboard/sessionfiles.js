// A session's Files (Shane 11-14, v2's Source: "one system for adding files and inspecting things"; its to-do list,
// 11-13; and Tidy, what raea's scan says isn't connected): what the session's folder on its box holds, opened from the
// chat's header. Read from GET /v1/chats/:bot/:session/source (bot.ts sessionSource):
//   To do       the tasks of the folder's brief's plan (raea's task list, `raea goal tasks`), read by the server (bot.ts sessionSource)
//   Tidy        `raea project scan`'s findings, each with its file and its fix, in words
//   Compositions  what raea reads as the project's compositions, with their size and frame rate
//   Files       every file, by folder; a picture, a video or a text file opens over the page (chats.js openMedia)
import { api, esc, panel } from "/app.js"
import { icon, copy } from "/ui.js"
import { mediaRow, wireMedia, MEDIA_FILE } from "/chatmedia.js"
import { findingsOf } from "/finding.js"

const MEDIA = MEDIA_FILE
// what opens to be read (chats.js openMedia hands these to the library's file reader)
const TEXT = /\.(md|markdown|txt|org|csv|ts|tsx|js|mjs|jsx|json|css|html|py|sh|ya?ml|rs|toml|feature)$/i
const size = (n) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : n < 1 << 30 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / (1 << 30)).toFixed(1)} GB`)

function todoHtml(plan) {
  const tasks = (plan ?? []).filter((t) => t.state)
  if (!tasks.length) return `<p class="sf-none">No tasks in this folder's plan. An agent that plans its work writes them in brief.ts's plan.</p>`
  const open = tasks.filter((t) => t.state !== "done" && t.state !== "dropped").length
  return `<p class="sf-n">${open} open of ${tasks.length}</p><ul class="sf-todo">${tasks.map((t) => `<li class="${t.state}" style="padding-left:${(t.depth - 1) * 14}px">
      <span class="box">${t.state === "done" ? icon("check", 12) : ""}</span><span class="t">${esc(t.text)}</span>${t.state === "making" || t.state === "review" ? `<span class="st">${t.state === "making" ? "Doing" : "Waiting"}</span>` : ""}${t.tags.map((g) => `<span class="tag">${esc(g)}</span>`).join("")}</li>`).join("")}</ul>`
}

function tidyHtml(scan) {
  if (!scan) return `<p class="sf-none">raea couldn't read this folder as a project.</p>`
  // `lint` is a raea from before the one finding; `findings` v1 or v2, each about its file, keyed file:line
  const lint = scan.lint ?? findingsOf(scan.findings).map((f) => {
    const a = f.where.about[0]
    return { file: a && a.name !== "." ? a.name : "", line: Number(a?.key?.split(":").pop()) || 0, says: f.what, fix: f.fix ?? "" }
  })
  if (!lint.length) return `<p class="sf-none">Everything raea reads here is connected.</p>`
  return `<ul class="sf-lint">${lint.map((l) => `<li><span class="w">${esc(l.says)}</span>${l.file ? `<span class="f">${esc(l.file)}${l.line ? `:${l.line}` : ""}</span>` : ""}${l.fix ? `<span class="fx">${esc(l.fix)}</span>` : ""}</li>`).join("")}</ul>`
}

function compsHtml(scan) {
  const cs = scan?.compositions ?? []
  if (!cs.length) return ""
  // a size the file writes out, or "known when it renders" for one only the render works out
  const known = (x) => typeof x === "number" || (typeof x === "string" && x !== "")
  const say = (c) => (known(c.width) && known(c.height) && known(c.fps) ? `${c.width}×${c.height} · ${c.fps} fps` : "size known when it renders")
  return `<h3>Compositions</h3><ul class="sf-comps">${cs.map((c) => `<li><b>${esc(c.id)}</b><span class="f">${esc(c.file)}</span><span class="m">${esc(say(c))}</span></li>`).join("")}</ul>`
}

function filesHtml(files, truncated) {
  if (!files.length) return `<p class="sf-none">The folder is empty.</p>`
  const by = new Map()
  for (const f of files) {
    const top = f.path.includes("/") ? f.path.slice(0, f.path.indexOf("/")) : ""
    if (!by.has(top)) by.set(top, [])
    by.get(top).push(f)
  }
  const groups = [...by].sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
  return groups.map(([top, fs]) => `<details class="sf-dir"${top === "" || groups.length < 4 ? " open" : ""}><summary>${top ? `${esc(top)}/` : "This folder"} <span class="n">${fs.length}</span></summary>
    <ul>${fs.map((f) => `<li>${MEDIA.test(f.path) || (TEXT.test(f.path) && f.bytes <= 400_000) ? `<button type="button" class="linkish" data-sf-open="${esc(f.path)}">${esc(top ? f.path.slice(top.length + 1) : f.path)}</button>` : `<span>${esc(top ? f.path.slice(top.length + 1) : f.path)}</span>`}<span class="b">${size(f.bytes)}</span></li>`).join("")}</ul></details>`).join("") + (truncated ? `<p class="sf-none">Only the first ${files.length} files are listed.</p>` : "")
}

/** the folder's pictures, video, sound and documents first, as tiles (12-03: every asset of a chat's, to look at): what
 *  it made (out/, renders/, cuts/) before what it was given, newest folders' order kept, at most 48 */
function shelfHtml(files) {
  const media = files.filter((f) => MEDIA.test(f.path) && !/(^|\/)(\.raea|node_modules|\.cache)\//.test(f.path))
  if (!media.length) return ""
  const made = (p) => (/^(out|renders?|cuts|exports?|deliver\w*)\//i.test(p) ? 0 : 1)
  const pick = [...media].sort((a, b) => made(a.path) - made(b.path)).slice(0, 48).map((f) => f.path)
  return `<h3>Pictures, video and sound <span class="n">${media.length}</span></h3>${mediaRow(pick)}`
}

/** the Files of a session drawn into `host` (the chat's dock, beside it): the same as the panel, its media as tiles on
 *  top, and the agent's ACP session id (acp: { id, live }) to copy */
export async function filesInto(host, v, openMedia, memory, acp) {
  host.innerHTML = `<div class="sf sf-docked"><p class="sf-none">Reading the folder…</p></div>`
  let s
  try {
    s = await api(`/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}/source`)
  } catch (e) {
    host.innerHTML = `<div class="sf sf-docked"><p class="sf-none">${esc(e.message)}</p></div>`
    return
  }
  if (!host.isConnected) return
  host.innerHTML = `<div class="sf sf-docked" data-testid="session-files">
    <p class="sf-where">${icon("folder", 13)}<span>${esc(s.folder ?? "")}</span>${acp ? `<button type="button" class="sf-acp" title="The agent's ACP session on its box: copy the id">${acp.live ? "ACP · live" : `ACP · ${esc(acp.id.slice(0, 8))}`}${icon("copy", 12)}</button>` : ""}</p>
    ${memory ? `<div class="sf-memory"></div>` : ""}
    ${shelfHtml(s.files ?? [])}
    <h3>To do</h3>${todoHtml(s.plan)}
    <h3>Tidy</h3>${tidyHtml(s.scan)}
    ${compsHtml(s.scan)}
    <h3>Files</h3>${filesHtml(s.files ?? [], s.truncated)}</div>`
  host.querySelectorAll("[data-sf-open]").forEach((b) => (b.onclick = () => openMedia(b.dataset.sfOpen)))
  const a = host.querySelector(".sf-acp")
  if (a) a.onclick = () => copy(acp.id, "ACP session id copied")
  const m = host.querySelector(".sf-memory")
  if (m && memory) memory(m)
  wireMedia(v, host, {})
}

/** the panel for one session, read now; `openMedia(path)` shows a picture or video from its folder */
/** `memory`, when the chat's agent has said how full its context is: draws that into the element it's given */
export async function showFiles(v, openMedia, memory) {
  const id = `files:${v.bot}~${v.id}`
  panel.show({ id, title: "Files", sub: "This session's folder", body: `<div class="sf"><p class="sf-none">Reading the folder…</p></div>` })
  let s
  try {
    s = await api(`/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}/source`)
  } catch (e) {
    if (panel.id === id) panel.show({ id, title: "Files", body: `<div class="sf"><p class="sf-none">${esc(e.message)}</p></div>` })
    return
  }
  if (panel.id !== id) return
  panel.show({
    id,
    key: Date.now(),
    title: "Files",
    sub: esc(s.folder ?? ""),
    body: `<div class="sf" data-testid="session-files">
      ${memory ? `<div class="sf-memory"></div>` : ""}
      <h3>To do</h3>${todoHtml(s.plan)}
      <h3>Tidy</h3>${tidyHtml(s.scan)}
      ${compsHtml(s.scan)}
      <h3>Files</h3>${filesHtml(s.files ?? [], s.truncated)}</div>`,
    wire: (el) => {
      el.querySelectorAll("[data-sf-open]").forEach((b) => (b.onclick = () => openMedia(b.dataset.sfOpen)))
      const m = el.querySelector(".sf-memory")
      if (m && memory) memory(m)
    },
  })
}

export const SESSION_FILES_CSS = `
.sf-docked { padding: 14px 18px 32px; }
.sf-docked h3 .n { font-weight: 400; color: var(--ink-4, #a3a2a8); margin-left: 4px; }
.sf-where { display: flex; align-items: center; gap: 6px; margin: 0 0 6px; font-size: 12px; color: var(--ink-3); min-width: 0; }
.sf-where > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--mono, ui-monospace, monospace); }
.sf-acp { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 8px; border: 1px solid var(--line); border-radius: 6px; background: none; color: var(--ink-3); font: 500 11.5px var(--sans, inherit); cursor: pointer; }
.sf-acp:hover { color: var(--ink); }
.sf h3 { font-size: 12px; font-weight: 600; color: var(--ink-2); margin: 18px 0 6px; }
.sf h3:first-child { margin-top: 0; }
.sf-memory { margin-bottom: 18px; }
.sf-none, .sf-n { font-size: 12px; color: var(--ink-4); margin: 0; }
.sf ul { list-style: none; margin: 0; padding: 0; }
.sf-todo li { display: flex; align-items: baseline; gap: 8px; font-size: 13px; padding: 3px 0; color: var(--ink-2); }
.sf-todo .box { width: 12px; height: 12px; border: 1px solid var(--ink-4); border-radius: 3px; display: inline-grid; place-items: center; flex: none; transform: translateY(2px); }
.sf-todo li.done .t, .sf-todo li.dropped .t { color: var(--ink-4); text-decoration: line-through; }
.sf-todo .st, .sf-todo .tag { font-size: 11px; color: var(--ink-3); }
.sf-lint li { display: flex; flex-direction: column; gap: 2px; font-size: 13px; padding: 6px 0; border-bottom: 1px solid var(--line, rgba(127,127,127,.15)); }
.sf-lint .f, .sf-comps .f { font-size: 11px; color: var(--ink-4); font-family: var(--mono, ui-monospace, monospace); }
.sf-lint .fx { font-size: 12px; color: var(--ink-3); }
.sf-comps li { display: flex; gap: 8px; align-items: baseline; font-size: 13px; padding: 3px 0; flex-wrap: wrap; }
.sf-comps .m { color: var(--ink-4); font-size: 12px; }
.sf-dir summary { cursor: pointer; font-size: 13px; padding: 4px 0; color: var(--ink-2); }
.sf-dir summary .n { color: var(--ink-4); font-size: 11px; }
.sf-dir li { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 2px 0 2px 12px; color: var(--ink-3); }
.sf-dir li .b { color: var(--ink-4); white-space: nowrap; }
.sf .linkish { font: inherit; color: var(--ink-2); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-align: left; }
`
