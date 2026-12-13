// A project's page while its agent works (11-25, Shane: "can we see it working on things"; then "too much cruft and
// technical jargon everywhere ... make sure no animation is half assed"; 11-30: "show what its doing rather than our
// robot/avatar/lottie style animations and instead show us a sort of a fake OS view of what its working on").
//
// What it shows is in a client's words: the agent's steps (its ACP tool calls) are named by the narrator
// (POST /v1/projects/:id/narrate, src/harness/narrate.ts), which also groups them into chapters ("Studying the
// interview footage": what it's doing and why). A step not named yet gets a plain name here; a command, a path or a
// file name is never shown.
//
// The work is drawn as an editor being used (workos.js; 11-30, Shane: "more timeline and cursor oriented ... show not
// tell"): the cut it's on in a program monitor, its timeline (pictures, no words), the component it's on alone when
// it's on one, and the agent's cursor doing each step there. The pictures come from the agent's box (worklive.js). Its steps aren't listed: the top line is all the words there are (the
// chapter it's in, raea's last check as a pill, its stops, how long it's been at this stage). The pixel bot is only
// its mark, beside the chapter and on its cursor. A note you send lifts out of the box below and lands at its cursor.
// Loops stop while the tab is hidden; with reduced motion, the editor changes without moving.
//
// Data: the stage's earlier steps from its runs' traces (GET .../trace), then the running step live (GET .../watch).
// The composer sends a note and files (POST .../note): its step stops, it reads them and carries on. Stop ends it.
//
//   mountWorking(el, { p, agent, live, demo, stop, cuts })   draws it in el and keeps it up; returns the unmount
//   function. cuts: the newest stop's videos [{ src, name }] (review.js), the pictures the viewer shows of each cut
//   ctx.guest + ctx.source(): a client's review link that shows the work (guest.js): read only (no note, no Stop), its
//   steps already named by the server (GET /review/:token/work, guest-work.ts), asked for every few seconds
import { api, esc, BASE, LOCAL, state, authHeader } from "/base.js"
import { toast } from "/ui.js"
import { glyph } from "/glyphs.js"
import { short } from "/plain.js"
import { mountDesk } from "/workos.js"
import { headIcon } from "/faceicon.js"
import { askedOf } from "/workread.js"

const reduce = matchMedia("(prefers-reduced-motion: reduce)")

/* ---------- a step, before the narrator names it ---------- */

const IMG = /\.(png|jpe?g|webp|gif|avif|heic)$/i
const VID = /\.(mov|mp4|m4v|webm|mxf)$/i
const DOC = /\.(pdf|docx?|pages|txt|rtf|key|pptx?)$/i

/** the files a step touches, by name */
function filesOf(u) {
  const i = u.rawInput ?? {}
  const paths = [...(u.locations ?? []).map((l) => l.path), i.file_path, i.path, i.notebook_path].filter((x) => typeof x === "string" && x)
  return [...new Set(paths)].map((p) => p.replace(/\/+$/, "").split("/").pop()).filter(Boolean)
}

/** what it's doing, as a scene, from the call's kind and tool (never its words) */
function sceneOf(u) {
  const kind = u.kind ?? ""
  const tool = String(u?._meta?.claudeCode?.toolName ?? "")
  const cmd = String(u.rawInput?.command ?? u.rawInput?.command_line ?? (kind === "execute" ? u.title : "") ?? "")
  const files = filesOf(u)
  if (/\brender|raea (make|render|media)|ffmpeg/i.test(`${tool} ${cmd}`)) return "render"
  if (/publish|deliver|upload/i.test(tool)) return "send"
  if (files.some((f) => IMG.test(f) || VID.test(f)) && (kind === "read" || /view_file/i.test(u.title ?? ""))) return "look"
  if (/look|screenshot|view_?image/i.test(tool)) return "look"
  if (kind === "fetch" || /web|fetch|browse/i.test(tool)) return "web"
  if (kind === "read") return "read"
  if (kind === "edit" || kind === "delete" || kind === "move" || /^(write|edit|multiedit)$/i.test(tool)) return "write"
  if (kind === "search" || /grep|glob/i.test(tool)) return "search"
  if (kind === "think" || /todo/i.test(tool)) return "think"
  return "run"
}

/** a plain name for a step the narrator hasn't named yet */
function fallbackTitle(s) {
  const doc = s.files.find((f) => DOC.test(f))
  const stem = doc ? doc.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().toLowerCase() : ""
  switch (s.scene) {
    case "read": return stem ? `Reading the ${stem}` : "Reading its notes"
    case "look": return s.files.some((f) => VID.test(f)) ? "Watching the footage" : "Looking at a picture"
    case "write": return "Making changes"
    case "render": return "Making a preview"
    case "search": return "Looking through its files"
    case "web": return "Looking something up"
    case "think": return "Thinking it through"
    case "send": return "Sending it over"
    default: return "Working with its tools"
  }
}

/* ---------- time ---------- */

const mins = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 1) return "just started"
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`
}
/** when this stage started: its last start, approval or sent-back note */
const stageStart = (p) => [...(p.events || [])].reverse().find((e) => ["started", "approved", "changes"].includes(e.kind))?.at ?? p.created_at ?? Date.now()
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })

/* ---------- the page ---------- */

export function mountWorking(el, ctx) {
  const queued = ctx.p.status === "queued"
  const W = {
    alive: true,
    log: [], // {id, scene, title?, kind, tool, text, files, at, end, chapter?}
    byId: new Map(),
    chapters: [],
    said: "",
    mood: null, // "think" or "talk" between steps
    attached: [],
    ac: null,
  }
  const agentName = ctx.agent?.name ?? "The agent"
  const steps = ctx.p.steps || []
  // a review link's project carries no events: its feed says when the stage started (pull)
  let since = stageStart(ctx.p)
  el.innerHTML = `<div class="wk${queued ? " queued" : ""}">
    <header class="wk-top">
      <span class="wk-me" title="${esc(agentName)}">${ctx.agent ? headIcon(ctx.agent.look, 20) : glyph("bot", 20)}</span>
      <h2 class="wk-ch" id="wk-ch" aria-live="polite"></h2>
      <span class="wk-pill" id="wk-pill"></span>
      <ol class="wk-steps" aria-label="Its checks">${steps.map((s, i) => `<li class="${i < ctx.p.passed ? "done" : i === ctx.p.passed ? "now" : ""}" title="${esc(s)}"><i></i><span>${esc(short(s))}</span></li>`).join("")}${steps.length ? `<li class="${ctx.p.passed >= steps.length ? "now" : ""}"><i></i><span>Delivered</span></li>` : ""}</ol>
      <p class="wk-meta" id="wk-meta"></p>
    </header>
    <div class="wk-os" id="wk-os"></div>
    <form class="wk-compose" id="wk-compose" autocomplete="off"${ctx.p.status !== "working" || ctx.guest ? " hidden" : ""}>
      <ul class="wk-att" id="wk-att" hidden></ul>
      <textarea id="wk-text" rows="1" placeholder="Add a note for ${esc(agentName)}: something you forgot, a change, a link…" aria-label="A note for ${esc(agentName)}"></textarea>
      <div class="wk-crow">
        <label class="wk-ibtn" title="Add files (or drop them here)">${glyph("upload", 16)}<input type="file" id="wk-file" multiple hidden></label>
        <span class="wk-hint">${esc(agentName)} pauses to read it, then carries on.</span>
        <button type="button" class="wk-stop" id="wk-stop">${glyph("stop", 13)}<span>Stop</span></button>
        <button type="submit" class="wk-send" id="wk-send" disabled>${glyph("send", 15)}<span>Send</span></button>
      </div>
    </form>
  </div>`
  const q = (s) => el.querySelector(s)
  const root = q(".wk")
  // the workstation: each step lands in the window it changes (workos.js)
  const desk = mountDesk(q("#wk-os"), { agent: ctx.agent, cuts: ctx.cuts, p: ctx.p, guest: !!ctx.guest, queued, demo: !!ctx.demo, pill: q("#wk-pill") })
  // what was asked when it was sent back this stage: the fixes it's working through
  const sentBack = [...(ctx.p.events || [])].reverse().find((e) => e.kind === "changes" && (e.at ?? 0) >= since - 5000)
  if (sentBack) desk.asked(askedOf(sentBack.text))

  /* ----- the words ----- */
  const titleOf = (s) => s.title || fallbackTitle(s)
  function drawWords() {
    const last = W.log.at(-1)
    const named = [...W.log].reverse().find((s) => s.chapter)
    const ch = W.chapters.find((c) => c.n === named?.chapter) ?? W.chapters.at(-1)
    swap(q("#wk-ch"), ch?.title || (queued ? "Waiting to start" : W.log.length ? `${agentName} at work` : "Getting started"))
    const stepText = W.mood === "think" ? "Thinking it through" : W.mood === "talk" ? "Writing up what it's found" : last ? titleOf(last) : ""
    desk.log(W.log, W.mood)
    // the thread's "At work" line says the same (review.js #rv-live)
    const side = document.getElementById("rv-live")
    if (side && stepText) side.textContent = stepText
  }
  /** a line's words changed: the new ones rise into place */
  function swap(node, text) {
    if (!node || node.textContent === text) return
    node.textContent = text
    if (!reduce.matches && text) node.animate([{ opacity: 0, transform: "translateY(8px)", filter: "blur(4px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" })
  }
  function drawMeta() {
    // "1 min" alone read as how long is left (12-01, feedback): it's how long this stage has run
    const m = mins(Date.now() - since)
    q("#wk-meta").textContent = queued ? "Queued" : m === "just started" ? "Just started" : `Working for ${m}`
  }
  // the story so far is the side's timeline alone (11-28, Shane: "the timeline is only on the right sidebar, we don't need it
  // also above the input composer or in the center")
  let pending = 0
  const later = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; drawWords(); drawMeta() }) }
  const tick = setInterval(drawMeta, 20_000)
  drawMeta()

  /* ----- the narrator: steps named in a client's words, a few seconds behind ----- */
  let asking = false, again = false, naming = 0, failed = 0
  function nameSoon(ms = 1800) { clearTimeout(naming); naming = setTimeout(askNarrator, ms) }
  async function peek() {
    try {
      const r = await api(`/v1/projects/${encodeURIComponent(ctx.p.id)}/narrate`, { method: "POST", body: JSON.stringify({ steps: [] }) })
      if (W.alive && !W.chapters.length && r.chapters?.length) { W.chapters = r.chapters; drawWords() }
    } catch {}
  }
  async function askNarrator() {
    if (!W.alive) return
    if (asking) { again = true; return }
    // the newest steps only: what it's on now is what's worth words, and a late joiner's first answer comes in one ask
    const want = W.log.slice(-30).filter((s) => !s.title && !s.asked && !s.id.startsWith("note-"))
    if (!want.length) return
    asking = true
    want.forEach((s) => (s.asked = true))
    try {
      const r = await api(`/v1/projects/${encodeURIComponent(ctx.p.id)}/narrate`, { method: "POST", body: JSON.stringify({ said: W.said, steps: want.map(({ id, kind, tool, text, files }) => ({ id, kind, tool, text, files })) }) })
      for (const n of r.steps || []) { const s = W.byId.get(n.id); if (s) { s.title = n.title; s.scene = n.scene || s.scene; s.chapter = n.chapter } }
      W.chapters = r.chapters || W.chapters
      failed = 0
      drawWords()
    } catch {
      want.forEach((s) => (s.asked = false))
      failed++
    } finally {
      asking = false
      // asked again, slower each time it fails (it was every 2.5 s without end while the narrator was down)
      if (again || W.log.slice(-30).some((s) => !s.title && !s.asked && !s.id.startsWith("note-"))) { again = false; nameSoon(Math.min(60_000, 2500 * 2 ** Math.min(failed, 5))) }
    }
  }

  /* ----- the agent's own stream ----- */
  function onAcp(u, live = true) {
    const k = u?.sessionUpdate
    if (k === "tool_call") {
      const s = W.byId.get(u.toolCallId)
      if (s) { if (!s.end && (u.status === "completed" || u.status === "failed")) { s.end = Date.now(); desk.result(s, u) } return later() }
      // the agent's next step means it has read your note (its clock kept running after newer steps ended)
      for (const n of W.log) if (!n.end && n.id.startsWith("note-")) n.end = Date.now()
      const i = u.rawInput ?? {}
      const step = { id: u.toolCallId, scene: sceneOf(u), kind: u.kind ?? "", tool: String(u?._meta?.claudeCode?.toolName ?? ""), text: [i.description, i.command, i.command_line, i.query, i.url, u.title].filter((x) => typeof x === "string" && x).join(" | ").slice(0, 400), files: filesOf(u), at: Date.now(), end: u.status === "completed" || u.status === "failed" ? Date.now() : 0 }
      W.byId.set(step.id, step)
      W.log.push(step)
      W.mood = null
      // the desk plays it where it lands in the editor
      desk.log(W.log, W.mood)
      desk.call(step, u)
      if (step.end) desk.result(step, u)
      if (live) nameSoon()
    } else if (k === "tool_call_update") {
      const s = W.byId.get(u.toolCallId)
      if (s && (u.status === "completed" || u.status === "failed")) s.end = Date.now()
      // what it printed (a check's findings, a cut's words, a render's end) changes the windows
      if (s && (u.rawOutput != null || u.content || s.end)) desk.result(s, u)
    } else if (k === "agent_thought_chunk") {
      if (!W.log.at(-1) || W.log.at(-1).end) W.mood = "think"
    } else if (k === "agent_message_chunk") {
      W.said = (W.said + (u.content?.text ?? "")).slice(-800)
      if (!W.log.at(-1) || W.log.at(-1).end) W.mood = "talk"
    }
    later()
  }

  /** what this stage did before the page opened, from its runs' traces: the live stream only replays its last few
   *  thousand updates, and an agent's words fill those fast */
  async function backfill() {
    const runs = await api(`/v1/projects/${encodeURIComponent(ctx.p.id)}/trace`).then((j) => j.data || []).catch(() => [])
    for (const r of runs.filter((r) => r.head && Date.parse(r.head.started_at) >= since - 5000)) {
      const tr = await api(`/v1/projects/${encodeURIComponent(ctx.p.id)}/trace?response=${encodeURIComponent(r.response)}`).catch(() => null)
      if (!W.alive) return
      for (const e of tr?.events || []) if (e.kind === "acp") onAcp(e.data, false)
      if (r.end) for (const s of W.log) if (!s.end) s.end = s.at
    }
  }
  /** one stream at a time: a newer follow() (after a note) retires the one before */
  let gen = 0
  async function follow() {
    const mine = ++gen
    let quiet = 0
    while (W.alive && mine === gen) {
      W.ac = new AbortController()
      let got = 0
      try {
        const res = await fetch(`${BASE}/v1/projects/${encodeURIComponent(ctx.p.id)}/watch`, { signal: W.ac.signal, credentials: LOCAL ? "same-origin" : "include", headers: { ...(state.ws ? { "x-raea-workspace": state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) } })
        if (!res.ok || !res.body) throw new Error(String(res.status))
        const rd = res.body.getReader(), dec = new TextDecoder()
        let buf = ""
        for (;;) {
          const { done, value } = await rd.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let i
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, i)
            buf = buf.slice(i + 2)
            let type = "", data = ""
            for (const l of block.split("\n")) { if (l.startsWith("event: ")) type = l.slice(7); else if (l.startsWith("data: ")) data += l.slice(6) }
            if (type === "acp" && data) { got++; try { onAcp(JSON.parse(data)) } catch {} }
          }
        }
      } catch {
        if (!W.alive || mine !== gen) return
      }
      if (mine !== gen) return
      // the step ended (a note started the next, it reached a stop, its computer restarted): look again, slower each
      // time nothing came
      quiet = got ? 0 : Math.min(quiet + 1, 6)
      await new Promise((r) => setTimeout(r, [600, 1500, 3000, 5000, 8000, 12000, 15000][quiet]))
    }
  }
  /** a demo (#/projects/ID?demo=working): the project's last traced run played again, quicker than it ran */
  async function replay() {
    const runs = await api(`/v1/projects/${encodeURIComponent(ctx.p.id)}/trace`).then((j) => j.data || []).catch(() => [])
    const run = [...runs].reverse().find((r) => r.head)
    if (!run) return
    const tr = await api(`/v1/projects/${encodeURIComponent(ctx.p.id)}/trace?response=${encodeURIComponent(run.response)}`).catch(() => null)
    let t = 0
    for (const e of (tr?.events || []).filter((e) => e.kind === "acp")) {
      if (!W.alive) return
      const gap = Math.min(1400, Math.max(0, e.t - t) / 5)
      t = e.t
      if (gap > 30) await new Promise((r) => setTimeout(r, gap))
      onAcp(e.data)
    }
  }
  /** a review link's: the steps as the server names them, asked for again every few seconds while the page is seen */
  let polling = 0
  async function pull() {
    if (!W.alive) return
    try {
      const r = await ctx.source()
      if (!W.alive || !r) return
      for (const n of r.steps || []) {
        const s = W.byId.get(n.id)
        if (s) { s.title = n.title || s.title; s.scene = n.scene || s.scene; s.chapter = n.chapter ?? s.chapter; s.end = n.end || s.end; continue }
        const step = { id: n.id, scene: n.scene || "run", title: n.title || "", kind: "", tool: "", text: "", files: [], at: n.at, end: n.end, chapter: n.chapter ?? undefined, asked: true }
        W.byId.set(step.id, step)
        W.log.push(step)
        desk.named(step)
      }
      W.chapters = r.chapters || W.chapters
      W.mood = r.mood ?? null
      if (r.since) since = r.since
      drawWords(); drawMeta()
    } catch {}
    finally { if (W.alive) again5() }
  }
  const again5 = () => { polling = setTimeout(() => (document.hidden ? again5() : pull()), 5000) }
  if (ctx.demo) replay()
  else if (ctx.guest) { if (ctx.p.status === "working" && ctx.source) pull() }
  // the chapters already named come first, so a late joiner sees where the work is before its steps arrive
  else if (ctx.p.status === "working") (peek(), backfill()).then(() => { later(); nameSoon(0) }).finally(() => W.alive && follow())
  later()

  /* ----- loops rest while no one can see them ----- */
  const vis = () => root.classList.toggle("rest", document.hidden)
  document.addEventListener("visibilitychange", vis)

  /* ----- the composer ----- */
  const text = q("#wk-text"), send = q("#wk-send"), att = q("#wk-att"), file = q("#wk-file")
  const ready = () => { send.disabled = W.busy || (!text.value.trim() && !W.attached.some((a) => a.url)) || W.attached.some((a) => !a.url && !a.failed) }
  const grow = () => { text.style.height = "auto"; text.style.height = `${Math.min(text.scrollHeight, 160)}px` }
  text.oninput = () => { grow(); ready() }
  text.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!send.disabled) submit() } }
  function drawAtt() {
    att.hidden = !W.attached.length
    att.innerHTML = W.attached.map((a, i) => `<li class="${a.url ? "" : a.failed ? "failed" : "up"}">${glyph(a.url ? "file" : "upload", 12)}<span>${esc(a.name)}</span><button type="button" data-i="${i}" aria-label="Remove ${esc(a.name)}">${glyph("x", 11)}</button></li>`).join("")
    ready()
  }
  att.onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) { W.attached.splice(Number(b.dataset.i), 1); drawAtt() } }
  function upload(files) {
    for (const f of files) {
      const a = { name: f.name, url: "", failed: false }
      W.attached.push(a)
      drawAtt()
      const form = new FormData()
      form.append("file", f, f.name)
      form.append("purpose", "note")
      api("/v1/files", { method: "POST", body: form }).then((r) => { a.url = r.url || ""; a.failed = !a.url }).catch((e) => { a.failed = true; toast(`Couldn't add ${f.name}: ${e.message}`) }).finally(drawAtt)
    }
  }
  file.onchange = () => { upload([...file.files]); file.value = "" }
  root.addEventListener("dragover", (e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); root.classList.add("drop") } })
  root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove("drop") })
  root.addEventListener("drop", (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); root.classList.remove("drop"); upload([...e.dataTransfer.files]) })
  text.addEventListener("paste", (e) => { const fs = [...(e.clipboardData?.files ?? [])]; if (fs.length) { e.preventDefault(); upload(fs) } })

  async function submit() {
    const words = text.value.trim()
    const files = W.attached.filter((a) => a.url).map(({ name, url }) => ({ name, url }))
    if (!words && !files.length) return
    if (ctx.demo) { fly(words, files.length); text.value = ""; grow(); ready(); return toast("Demo: nothing was sent") }
    W.busy = true
    root.classList.add("sending")
    ready()
    send.querySelector("span").textContent = "Sending"
    try {
      await api(`/v1/projects/${encodeURIComponent(ctx.p.id)}/note`, { method: "POST", body: JSON.stringify({ text: words, files }) })
      fly(words, files.length)
      text.value = ""; W.attached = []; drawAtt(); grow()
      W.ac?.abort()
      if (W.alive) follow()
    } catch (e) {
      toast(`Couldn't send it: ${e.message}`)
    } finally {
      W.busy = false
      root.classList.remove("sending")
      send.querySelector("span").textContent = "Send"
      ready()
    }
  }
  /** the note lifts out of the box and lands at its cursor, where the agent reads it */
  function fly(words, n) {
    const from = text.getBoundingClientRect(), to = desk.landing().getBoundingClientRect()
    const note = document.createElement("div")
    note.className = "wk-fly"
    note.textContent = words || `${n} file${n === 1 ? "" : "s"}`
    const w = Math.min(280, Math.max(160, from.width * 0.5)), x0 = from.left, y0 = from.top - 8
    note.style.left = `${x0}px`; note.style.top = `${y0}px`; note.style.width = `${w}px`
    document.body.append(note)
    const h = note.offsetHeight
    const dx = to.left + to.width / 2 - (x0 + w / 2), dy = to.top + to.height / 2 - (y0 + h / 2)
    const land = () => {
      note.remove()
      const s = { id: `note-${Date.now()}`, scene: "read", title: "Reading your note", kind: "", tool: "", text: "", files: [], at: Date.now(), end: 0, chapter: W.chapters.at(-1)?.n }
      W.byId.set(s.id, s); W.log.push(s); W.mood = null
      drawWords()
    }
    if (reduce.matches) return land()
    note.animate([
      { transform: "translate(0,0) scale(.96) rotate(0deg)", opacity: 0, offset: 0 },
      { transform: "translate(0,-22px) scale(1) rotate(-1.5deg)", opacity: 1, offset: 0.16 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.55 - 70}px) scale(.78) rotate(-7deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${dx}px, ${dy}px) scale(.3) rotate(5deg)`, opacity: 0, offset: 1 },
    ], { duration: 980, easing: "cubic-bezier(.45,0,.2,1)" }).finished.then(land, land)
  }
  q("#wk-compose").onsubmit = (e) => { e.preventDefault(); if (!send.disabled) submit() }
  q("#wk-stop").onclick = () => ctx.stop?.()

  return function unmount() {
    W.alive = false
    W.ac?.abort()
    desk.destroy()
    clearInterval(tick)
    clearTimeout(naming)
    clearTimeout(polling)
    if (pending) cancelAnimationFrame(pending)
    document.removeEventListener("visibilitychange", vis)
  }
}

