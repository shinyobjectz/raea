import { projectCredit } from "/space-model.js"
import { chatState, connectedSession } from "/inbox-event.js"
// Connected sessions (Shane 11-28: "connected agent sessions at the top of the inbox by default: the in-app agent
// sessions plus outside ones like Claude Code"), and what reaches a session that has closed ("notes reach closed
// sessions ... if the session is gone, it asks 'Move this into raea?' with 'Don't ask again'; sessions that only ran
// inside the app skip the question").
//   connected(entries)    the sessions to show: this computer's open Claude Code sessions (the desktop host reads them,
//                         raea-feed host/outside.ts), the app's own agent sessions working, waiting on you or busy
//                         today (/v1/chats), and on raea cloud the outside sessions that posted today (the inbox's
//                         entries: the cloud only knows them by what they showed)
//   acpTurns(updates)     an outside session's transcript (ACP updates, raea-feed host/outside-chat.ts) as the Chats
//                         page's turns
//   sessionOf(project)    the session that showed a project, open or closed (desktop only)
//   afterNotes(p, note)   notes just sent on a project an outside session showed: when that session is closed, the
//                         notes wait in its inbox for raea's hook (SessionStart), and the person is asked whether to
//                         move the work into raea instead
//   moveIn(s, notes)      a new chat with raea's agent that takes the session's work up, with the notes
import { api } from "/app.js"
import * as ST from "/store.js"
import { choose, toast } from "/ui.js"

const desk = () => globalThis.raeaDesktop
/** the desktop host's outside route (raea-feed host/server.ts /host/outside); null off the desktop */
export async function host(body) {
  const d = desk()
  if (!d?.host) return null
  return d.host("outside", body)
}

const HARNESS = { "Claude Code": "claude", claude: "claude", codex: "codex", Codex: "codex", gemini: "gemini" }
export const harnessOf = (name) => HARNESS[name] ?? (/claude/i.test(name ?? "") ? "claude" : /codex/i.test(name ?? "") ? "codex" : null)
const DAY = 864e5

/** what's connected now, working first, then waiting on you, then the latest */
export async function connected(entries = []) {
  const now = Date.now()
  const [chats, outside] = await Promise.all([
    ST.load("chats", { maxAge: 10_000 }).then((j) => j.data ?? []).catch(() => []),
    host({}).then((j) => j?.sessions ?? null).catch(() => null),
  ])
  const app = chats
    .filter((s) => connectedSession(s, now - DAY))
    .map((s) => ({
      key: `${s.bot}~${s.id}`, where: "app", name: projectCredit(s.project), agent: s.agent ?? null,
      title: s.project?.title || s.title || "A chat", state: chatState(s, now - DAY),
      said: (s.last?.answer || s.last?.asked || "").trim(), at: s.updated_at * 1000, href: `#/chats/${s.bot}~${s.id}`, project: s.project?.id ?? null,
    }))
  // the desktop sees its open sessions themselves; raea cloud only what they posted
  const out = outside
    ? outside.map((o) => ({
        key: `outside~${o.id}`, where: "outside", harness: harnessOf(o.harness) ?? "claude", name: o.harness || "Claude Code",
        title: o.topic || o.name || folderName(o.cwd), state: o.state === "working" ? "working" : "idle",
        said: (o.doing || o.said || "").trim(), at: Date.parse(o.updated) || now, href: `#/chats/outside~${o.id}`, folder: folderName(o.cwd),
      }))
    : postersOf(entries, now)
  const rank = { working: 0, you: 1, idle: 2, previous: 2 }
  return [...out, ...app].sort((a, b) => rank[a.state] - rank[b.state] || b.at - a.at).slice(0, 12)
}
const folderName = (cwd) => String(cwd ?? "").split(/[\\/]/).filter(Boolean).pop() ?? ""

/** raea cloud: each outside session that posted today, by its newest post */
function postersOf(entries, now) {
  const seen = new Map()
  for (const e of entries) {
    if (!e.poster || !e.project || now - e.at > DAY || seen.has(e.poster)) continue
    seen.set(e.poster, {
      key: `outside~${e.project}`, where: "outside", harness: harnessOf(e.poster), name: e.poster, title: e.title,
      state: e.open && e.kind === "check" ? "you" : "idle", said: e.step || e.summary || "", at: e.at, href: `#/chats/outside~${encodeURIComponent(e.project)}`, fromFeed: true,
    })
  }
  return [...seen.values()]
}

/* ---------- an outside session's transcript as the Chats page's turns ---------- */

const trimStart = (s) => String(s ?? "").replace(/^\n\n/, "")
/** ACP session updates (user words, its words and thinking, tool calls and their results) as turns: one per thing
 *  the person said, the agent's output under it in the Responses shape the Chats page draws */
export function acpTurns(updates, into = []) {
  const turns = into
  const calls = new Map()
  for (const t of turns) for (const o of t.output) if (o.type === "mcp_call") calls.set(o.id, o)
  let t = turns.at(-1) ?? null
  const cur = () => t ?? (turns.push((t = { id: `o${turns.length}`, asked: "", who: null, status: "completed", output: [] })), t)
  for (const u of updates ?? []) {
    const k = u?.sessionUpdate
    const text = u?.content?.text ?? ""
    if (k === "user_message_chunk") {
      // a second paragraph of the same words
      if (t && !t.output.length && t.asked && text.startsWith("\n\n")) { t.asked += text; continue }
      turns.push((t = { id: `o${turns.length}`, asked: trimStart(text), who: null, status: "completed", output: [] }))
    } else if (k === "agent_message_chunk" || k === "agent_thought_chunk") {
      const tt = cur(), last = tt.output.at(-1)
      if (k === "agent_message_chunk") {
        if (last?.type === "message" && text.startsWith("\n\n")) last.content[0].text += text
        else tt.output.push({ type: "message", content: [{ type: "output_text", text: trimStart(text) }] })
      } else if (last?.type === "reasoning") last.summary[0].text += text
      else tt.output.push({ type: "reasoning", summary: [{ type: "summary_text", text: trimStart(text) }] })
    } else if (k === "tool_call") {
      const name = String(u.title ?? "").split(":")[0] || u.kind || "tool"
      const it = { type: "mcp_call", id: u.toolCallId, name, server_label: "", arguments: JSON.stringify(u.rawInput ?? { description: String(u.title ?? "").split(": ").slice(1).join(": ") }), status: "in_progress", output: null, error: null }
      calls.set(u.toolCallId, it)
      cur().output.push(it)
    } else if (k === "tool_call_update") {
      const it = calls.get(u.toolCallId)
      if (!it) continue
      const said = (u.content ?? []).map((c) => c?.content?.text ?? "").filter(Boolean).join("\n")
      if (u.status === "failed") { it.status = "completed"; it.error = said || "It failed" }
      else { if (u.status) it.status = u.status; if (said) it.output = said }
    }
  }
  return turns
}

/* ---------- a closed session, and moving its work into raea ---------- */

/** the session that showed a project: {inbox, id?, cwd?, open}; null off the desktop or when it isn't known */
export async function sessionOf(project) {
  const s = await host({ op: "of", project }).catch(() => null)
  return s?.inbox ? s : null
}

const NEVER = "raea.outside.never-ask"
const MOVED = "raea.outside.moved"
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null") } catch { return null } }
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }
export const neverAsk = () => read(NEVER) === true
export const movedTo = (id) => read(MOVED)?.[id] ?? null

/** notes just sent on project p: if the session that showed it has closed, they wait in its inbox (its hook hands them
 *  over when it starts again); the person may move the work into raea instead. Sessions of raea's own are never asked
 *  about (they aren't outside). Resolves what was chosen: "moved" | "wait" | null (nothing asked) */
export async function afterNotes(p, note) {
  if (p?.from !== "outside" || !desk() || neverAsk()) return null
  const s = await sessionOf(p.id)
  if (!s || s.open || (s.id && movedTo(s.id))) return null
  return askMove({ ...s, title: p.title, poster: p.poster }, note)
}

/** the question itself, for a closed session `s` ({id?, cwd?, poster, title}) just written to */
export async function askMove(s, note) {
  if (neverAsk()) return null
  const who = s.poster || "The session"
  const pick = await choose({
    title: "Move this into raea?",
    body: `${who} that showed this isn't running. Your notes wait in its inbox and reach it when it starts again. Or raea's agent can take the work up here, with your notes.`,
    options: [
      { value: "move", label: "Move it into raea", hint: "A chat with raea's agent picks it up now", icon: "" },
      { value: "wait", label: `Leave it for ${who}`, hint: "Your notes reach it when it starts again" },
      { value: "never", label: "Leave it, and don't ask again", hint: "Notes to a closed session always wait for it" },
    ],
  })
  if (pick === "never") { keep(NEVER, true); return "wait" }
  if (pick !== "move") return pick ? "wait" : null
  await moveIn(s, note)
  return "moved"
}

/** a new chat with raea's agent, its box holding the session's work and the notes, to read and send */
export async function moveIn(s, notes = "") {
  let last = ""
  if (s.id && s.cwd) {
    const r = await host({ op: "look", id: s.id, cwd: s.cwd }).catch(() => null)
    const turns = acpTurns(r?.updates ?? [])
    const words = (t) => t.output.filter((o) => o.type === "message").map((o) => o.content[0].text).join("\n").trim()
    last = turns.slice(-3).map((t) => [t.asked && `They asked: ${t.asked.slice(0, 400)}`, words(t) && `It said: ${words(t).slice(-700)}`].filter(Boolean).join("\n")).join("\n\n")
  }
  const ask = [
    `Take up the work ${s.poster || "a Claude Code session"} was doing${s.title ? ` on "${s.title}"` : ""}${s.cwd ? ` in ${s.cwd}` : ""}. That session has closed; carry it on from where it stopped.`,
    last && `Where it stopped:\n${last}`,
    notes && `My notes:\n${notes}`,
  ].filter(Boolean).join("\n\n").slice(0, 6000)
  if (s.id) keep(MOVED, { ...(read(MOVED) ?? {}), [s.id]: new Date().toISOString() })
  location.hash = `#/chats/new?ask=${encodeURIComponent(ask)}`
  toast("Moved into raea: read it over, then send")
}
