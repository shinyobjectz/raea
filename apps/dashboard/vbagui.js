// Ideate's AG-UI client (the API's src/harness/agui.ts has the protocol's map): the composer's turn is a run on
// POST /v1/voicebox/agui. This reads the run's events (docs.ag-ui.com: one JSON event a `data:` line) and hands the
// composer the ones it already knows how to act on, so a rehearsal's scripted events and a real run's go the same way:
//   TEXT_MESSAGE_CONTENT          -> say
//   TOOL_CALL_START/ARGS/END      -> act (a component or an edit to the brief), or looking (a lookup under way)
//   TOOL_CALL_RESULT              -> looked (the lookup's note)
//   ACTIVITY_SNAPSHOT raea.*      -> examples (a deck), act ask / task / add_reference
//   STATE_SNAPSHOT / STATE_DELTA  -> kept as run.state (JSON Patch applied); a patch to /making that no call of the
//                                    agent's made (the API settled brief or deck from what was said) -> act set_making
//   MESSAGES_SNAPSHOT             -> run.messages, the conversation the composer keeps and sends back
//   RUN_FINISHED                  -> done, with the interrupts the run left open; RUN_ERROR -> thrown
// No library: the protocol is a handful of events, and the dashboard ships without a bundler.
import { turnEvents } from "/voicelive.js"

/** what the composer draws or applies itself; any other of Ideate's tools is a lookup, shown in the tool stack */
export const COMPONENTS = new Set(["write_section", "remove_section", "move_section", "show_choices", "storyboard", "set_answer", "place", "scratch", "concepts", "script", "read_script", "first_step", "sign_off", "show", "ready", "set_making", "write_deck", "add_slide", "rewrite_slide", "move_slide", "remove_slide", "open_view", "set_goal", "hand_off", "design_slide", "set_look", "think"])

const uid = (p) => `${p}_${(crypto.randomUUID?.() ?? `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`).replace(/-/g, "").slice(0, 16)}`
export const messageId = () => uid("msg")

/** a JSON Pointer's steps */
const steps = (path) => String(path).split("/").slice(1).map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"))
/** RFC 6902 on a plain object: add, replace, remove (what STATE_DELTA carries); anything else is skipped */
export function applyPatch(state, delta) {
  const out = structuredClone(state ?? {})
  for (const op of Array.isArray(delta) ? delta : []) {
    const path = steps(op.path)
    if (!path.length) { if (op.op !== "remove") return applyPatch(op.value, []) ; continue }
    let at = out
    for (const k of path.slice(0, -1)) {
      if (at[k] === null || typeof at[k] !== "object") at[k] = {}
      at = at[k]
    }
    const k = path[path.length - 1]
    if (op.op === "add" || op.op === "replace") {
      if (Array.isArray(at)) k === "-" ? at.push(op.value) : op.op === "add" ? at.splice(Number(k), 0, op.value) : (at[Number(k)] = op.value)
      else at[k] = op.value
    } else if (op.op === "remove") Array.isArray(at) ? at.splice(Number(k), 1) : delete at[k]
  }
  return out
}

/** what a RunAgentInput needs from the composer
 *  runInput({ thread, messages, said, state, resume, heard }) -> the body to post */
export function runInput({ thread, messages, said = "", state = {}, resume = [], heard = 0, spoken = false, tools = [], context = [] }) {
  return {
    threadId: thread,
    runId: uid("run"),
    state,
    messages: said ? [...messages, { id: messageId(), role: "user", content: said }] : messages,
    tools,
    context,
    // spoken: the voice is on (raea's fast model on the desktop); typed turns there are the person's own agent's
    forwardedProps: { heard_seconds: heard, ...(spoken ? { spoken: true } : {}) },
    ...(resume.length ? { resume } : {}),
  }
}

/** a run's response as the composer's events. The last is { type: "done", messages, interrupts, state }; a RUN_ERROR
 *  is thrown as an Error with its code (and, when the thread waits on answers, the interrupts' ids). */
export async function* aguiTurn(res) {
  const calls = new Map()
  let state = {}, messages = null
  for await (const e of turnEvents(res)) {
    const t = e.type
    if (t === "TEXT_MESSAGE_CONTENT") yield { type: "say", text: e.delta ?? "" }
    else if (t === "TEXT_MESSAGE_CHUNK" && e.delta) yield { type: "say", text: e.delta }
    else if (t === "TOOL_CALL_START") calls.set(e.toolCallId, { name: e.toolCallName, args: "" })
    else if (t === "TOOL_CALL_ARGS") { const c = calls.get(e.toolCallId); if (c) c.args += e.delta ?? "" }
    else if (t === "TOOL_CALL_END") {
      const c = calls.get(e.toolCallId)
      if (!c) continue
      let args = {}
      try { args = JSON.parse(c.args || "{}") } catch {}
      if (COMPONENTS.has(c.name)) yield { type: "act", id: e.toolCallId, name: c.name, args }
      else { c.looking = true; yield { type: "looking", id: e.toolCallId, name: c.name, args } }
    }
    else if (t === "TOOL_CALL_RESULT") {
      const c = calls.get(e.toolCallId)
      if (c?.looking) yield { type: "looked", id: e.toolCallId, name: c.name, note: e.metadata?.raea?.note ?? "" }
    }
    else if (t === "ACTIVITY_SNAPSHOT") {
      const c = e.content ?? {}
      if (e.activityType === "raea.examples") yield { type: "examples", id: c.toolCallId, query: c.query, why: c.why, kind: c.kind, aspect: c.aspect, items: c.items ?? [] }
      else if (e.activityType === "raea.ask") yield { type: "act", id: c.toolCallId, name: "ask", args: { ask: c } }
      else if (e.activityType === "raea.task") yield { type: "act", id: c.toolCallId, name: "task", args: { task: c } }
      else if (e.activityType === "raea.reference") yield { type: "act", id: c.toolCallId, name: "add_reference", args: { card: c } }
    }
    // who is answering (a typed turn on the desktop: the agent the person connected)
    else if (t === "CUSTOM" && e.name === "raea.brain") yield { type: "brain", name: e.value?.name ?? "", model: e.value?.model ?? "", where: e.value?.where ?? "" }
    else if (t === "STATE_SNAPSHOT") state = e.snapshot ?? {}
    else if (t === "STATE_DELTA") {
      const was = state.making
      state = applyPatch(state, e.delta)
      // what the session makes, settled: the composer shows it (its own set_making call says the same, harmlessly)
      if (state.making && state.making !== was) yield { type: "act", id: `making-${state.making}`, name: "set_making", args: { making: state.making } }
    }
    else if (t === "MESSAGES_SNAPSHOT") messages = e.messages ?? []
    else if (t === "RUN_ERROR") throw Object.assign(new Error(e.message ?? "the run failed"), { code: e.code, interrupts: e.rawEvent?.interrupts ?? [] })
    else if (t === "RUN_FINISHED") yield { type: "done", messages, state, interrupts: e.outcome?.type === "interrupt" ? (e.outcome.interrupts ?? []) : [], usage: e.result?.spend ?? {} }
  }
}

/** the answers to what the last run left open: the one being answered resolved with its payload, the rest put away */
export const resumeFor = (pending, answer) => pending.map((i) => (answer && i.toolCallId === answer.toolCallId ? { interruptId: i.id, status: "resolved", payload: answer.payload } : { interruptId: i.id, status: "cancelled" }))
