// Ideate (Shane, 11-24; built as "Voice Boxing", the API's name for it): an ideation session, a full-page composer where a voice agent helps the person put a project's brief together
// by talking it through: it asks for the spark, offers directions, finds examples out in the wild (into the brief's References, each opened there to watch and comment on), writes the brief as
// they go, and storyboards it. It opens from the +'s Ideate, and as New project on a workflow with Ideate on (newproject.js).
// The page holds only the goal, the brief and the conversation (Shane: "sleek, high end, clean and minimalist … only
// focusing on the conversation and brief and goal at hand"): no panels, no transcript, no form. What the conversation
// needs rises over the brief and goes when it's answered: choices, or one question (swipe.js), which is
// also how the workflow's own questions get asked, spoken by the agent or by Submit when something is still missing.
// Answers sit under the title as small tokens; tapping one asks it again.
//
// A session makes a brief or a pitch deck (Shane 11-24: "at the onset i can select either a brief or a deck as it opens
// and then if i dont say either the agent will pick for me"): two small buttons under the title offer it once as a
// fresh session opens and go as soon as one is tapped or anything is said; unchosen, the agent decides from what they
// say (set_making) and says which, and it switches when asked. A deck is the document's Slides block (briefdoc.js):
// slides in order, written and revised by the agent (write_deck, add_slide, rewrite_slide, move_slide, remove_slide;
// the API hands back the deck as it stands), edited in place, reordered from the outline, kept in the session with the
// rest of the document, and submitted as the project's brief with a deck.json beside it.
//
//   openVoicebox({ board, prefill, keep, resolveWorkflow, past }) ->
//       { values, attachments, title, markdown, files, making, placement, placedOn, project, workflow, workflowName, clear(project) } | null
//     board    the workflow (boards.js load: id, name, fields, client…); none: an Ideate session its agent places
//     keep     where files go ({ library }, newproject.js keepFor): brief.ts and script.ts are uploaded there
//     past     a past session to pick up ({ id, workflow, snapshot }); otherwise it always starts fresh (Shane 11-24:
//              "make sure ideation does not continue a conversation if fresh")
//     clear()  marks the session submitted, with the project it started (the caller calls it once the project exists)
//
// The API's voicebox.ts runs each turn; voicelive.js hears and speaks. Each session is saved in the account as it goes
// (PUT /v1/voicebox/sessions/:id): the clock in the corner lists past sessions to read back or pick up again, and the
// speech bubble shows this one's conversation. Both, and everything the agent raises, sit in the middle of the screen.
// Rehearsal (#…?voicebox=rehearsal, or localStorage vb-rehearsal=1): a scripted agent with no voice, microphone or
// keys, so the whole composer can be tried and tested offline.
import { briefDoc, mountOutline, aspectCss, cleanSlides, noteAt as clockOf } from "/briefdoc.js"
import { thread } from "/chats.js"
import { choices, ask } from "/swipe.js"
import { voice as openVoice } from "/voicelive.js"
import { aguiTurn, runInput, resumeFor } from "/vbagui.js"
import { blockStack, answerText, BLOCKS_CSS } from "/vbblocks.js"
import { api, state, BASE, LOCAL, authHeader, esc } from "/app.js"
import { toast, icon } from "/ui.js"
import { toolStack, askCard } from "/vbtools.js"
import { voiceThread } from "/vbvoice.js"
import { sound } from "/vbsound.js"
import { taskBadge, scratchPad } from "/vbtasks.js"
import { DONE_WHEN, goalMd, goalOf } from "/vbgoal.js"
import { drawPost, postRows, stillNeeded } from "/vbpost.js"
import { conceptCards, scriptMd, wordsOf, WORDS_PER_SECOND, dropFiles, timedRead, STUDIO_CSS } from "/vbstudio.js"
import { stage, NAMES as VIEW_NAMES, STAGE_CSS } from "/vbstage.js"
import { storyboardView, boardView, cutView, sceneView, VIEWS_CSS } from "/vbviews.js"
import { rehearseView } from "/vbsamples.js"

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const MIC = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
const MICOFF = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9V6a3 3 0 015.8-1M15 11.5V12a3 3 0 01-4.6 2.5M5.5 11a6.5 6.5 0 0010.4 5.2M18.5 11a6.4 6.4 0 01-.6 2.7M12 17.5V21M4 4l16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
const SIDE = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9.5 4.5v15" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`
const SEND = `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m0 0-6 6m6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const DOC = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h7l4.5 4.5v11a1.5 1.5 0 01-1.5 1.5H7A1.5 1.5 0 015.5 19V5A1.5 1.5 0 017 3.5zM14 3.5V8h4.5M8.5 12.5h7M8.5 16h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const DECK = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5h15A1.5 1.5 0 0121 6.500v9a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 15.5v-9A1.500 1.5 0 014.5 5zM8.500 20.500h7M12 17v3.500" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const TALK = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5.5h14a1.5 1.5 0 011.5 1.5v8a1.5 1.5 0 01-1.5 1.5h-7l-4 3.5v-3.5H5A1.5 1.5 0 013.5 15V7A1.5 1.5 0 015 5.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`
const HANGUP = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 14.2c-.5-.5-.6-1.3-.1-1.8C5.8 10 8.8 8.8 12 8.8s6.2 1.2 8.5 3.6c.5.5.4 1.3-.1 1.8l-1.6 1.4c-.4.4-1.1.4-1.6.1l-1.9-1.2c-.4-.3-.6-.7-.6-1.2v-1.6c-.9-.3-1.8-.4-2.7-.4s-1.8.1-2.7.4v1.6c0 .5-.2.9-.6 1.2l-1.9 1.2c-.5.3-1.2.3-1.6-.1z" fill="currentColor"/></svg>`
/** the composer's own settings, kept in this browser */
const PREFS_KEY = "vb-prefs"
const prefsOf = () => ({ music: true, chime: true, captions: true, talk: true, ...(() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") } catch { return {} } })() })
const BACK = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5.5M11 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const PLUS = `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`
const CLOSE = `<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`
/** the dock's line says what's happening, and that typing works too */
const ASK = "What are we making? Type, or tap the mic to talk"
const ASK_AGENT = "Ask the agent to do or find something"
const STATE = { connecting: ASK, listening: "Listening, or type", thinking: "Thinking…", speaking: "Speaking…", muted: "Muted. Type instead", off: ASK, error: "Type here", typing: ASK }
const YES = /^(yes|yeah|yep|like( it| that| this)?|love (it|that|this)|i like (it|that|this)( one)?|keep (it|that)|that one|nice|good one)[.!]*$/i
const NO = /^(no|nope|nah|pass|next|skip|not (that|this)( one)?|don'?t like (it|that|this))[.!]*$/i
const put = (path, body) => fetch(BASE + path, { method: "PUT", keepalive: true, body: JSON.stringify(body ?? {}), credentials: LOCAL ? "same-origin" : "include", headers: { "content-type": "application/json", ...headers() } })
/** rehearsal's past sessions: kept in this browser, the way the account keeps real ones */
// the rehearsal's workspace: something of each kind to choose from
const REHEARSAL_FOR = {
  client: [{ id: "cl-harbor", name: "Harbor & Co" }, { id: "cl-tidewater", name: "Tidewater Games" }],
  workflow: [{ id: "wf-ads", name: "Mobile game ads" }, { id: "wf-pitch", name: "Pitch decks" }],
  board: [{ id: "bd-spring", name: "Spring launch" }, { id: "bd-always", name: "Always on" }],
  project: [{ id: "t-gull", name: "Keeper and gull: 30s cut" }, { id: "t-castle", name: "Castle teaser" }],
}
const rehearsalPast = {
  key: () => `vb-rehearsal-past:${state.ws}`,
  all() { try { return JSON.parse(localStorage.getItem(this.key()) || "[]") } catch { return [] } },
  save(id, rec) {
    const xs = this.all()
    const was = xs.find((x) => x.id === id) ?? { id, started_at: Date.now(), status: "talking", workflow: null }
    try { localStorage.setItem(this.key(), JSON.stringify([{ ...was, ...rec, id, last_at: Date.now() }, ...xs.filter((x) => x.id !== id)].slice(0, 30))) } catch {}
  },
  remove(id) { try { localStorage.setItem(this.key(), JSON.stringify(this.all().filter((x) => x.id !== id))) } catch {} },
  // as the API lists them: what each holds, and with `q` only those with its words (and the line found in)
  list(q = "") {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const strings = (n, out = []) => { if (typeof n === "string") out.push(n); else if (n && typeof n === "object") for (const [k, v] of Object.entries(n)) if (k !== "type" && k !== "id") strings(v, out); return out }
    return this.all().flatMap(({ snapshot, ...x }) => {
      const doc = strings(snapshot?.doc).filter((t) => t.trim()), deck = JSON.stringify(snapshot?.doc ?? "").includes('"type":"slides"')
      const holds = [...(doc.length && !deck ? ["brief"] : []), ...(deck ? ["deck"] : []), ...(x.kind === "chat" || snapshot?.chat || snapshot?.turns ? ["chat"] : [])]
      const lines = [x.title ?? "", ...doc, ...strings(snapshot?.history?.map((m) => m.content)), ...strings(snapshot?.turns)]
      if (!words.every((w) => lines.join("\n").toLowerCase().includes(w))) return []
      const found = words.length ? lines.slice(1).find((l) => words.some((w) => l.toLowerCase().includes(w))) : null
      return [{ ...x, holds, ...(found ? { found: found.slice(0, 110) } : {}) }]
    })
  },
  get(id) { return this.all().find((x) => x.id === id) ?? null },
}
const STATUS_WORD = { talking: "", left: "Left", submitted: "Started a project" }
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return "just now"
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d < 7 ? `${d} d ago` : new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}
export const rehearsing = () => /[?&]voicebox=rehearsal/.test(location.hash + location.search) || localStorage.getItem("vb-rehearsal") === "1"

const headers = () => ({ ...(state.ws ? { "x-raea-workspace": state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) })
const post = (path, body, signal) => fetch(BASE + path, { method: "POST", signal, body: JSON.stringify(body ?? {}), credentials: LOCAL ? "same-origin" : "include", headers: { "content-type": "application/json", ...headers() } })
async function upload(name, text, library, folder = null) {
  const fd = new FormData()
  fd.append("file", new File([text], name, { type: "text/plain" }))
  if (library) fd.append("library", library)
  if (folder) fd.append("folder", folder)
  const r = await fetch(`${BASE}/v1/library/upload`, { method: "POST", body: fd, credentials: LOCAL ? "same-origin" : "include", headers: headers() })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.src) throw new Error(j?.error?.message ?? `upload ${r.status}`)
  return { name: j.name ?? name, url: j.src }
}

/** a file dropped or pasted on the page, into the session's library: its item */
async function uploadFile(file, library) {
  const fd = new FormData()
  fd.append("file", file, file.name)
  if (library) fd.append("library", library)
  const r = await fetch(`${BASE}/v1/library/upload`, { method: "POST", body: fd, credentials: LOCAL ? "same-origin" : "include", headers: headers() })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.id) throw new Error(j?.error?.message ?? `upload ${r.status}`)
  return j
}
const sizeOf = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** which question the brief itself answers: the workflow's Document or File question, else its first long one */
export const briefKey = (fields) => (fields.find((f) => f.type === "document") ?? fields.find((f) => f.type === "file") ?? fields.find((f) => f.type === "long"))?.key ?? null

export function openVoicebox({ board, prefill = "", keep = null, resolveWorkflow = null, past = null } = {}) {
  style()
  // opened on no workflow (Ideate from the +): its agent places it (the place tool), and a workflow it places it on
  // brings its questions; placement is what Submit starts it on (newproject.js ideate)
  const open = !board
  let placement = null, placedOn = null
  let fields = board?.fields ?? []
  let target = briefKey(fields)
  let asked = fields.filter((f) => f.key !== target)
  // fresh unless a past session was picked: then its brief, conversation, answers and placement come back
  const draft = past?.snapshot ?? null
  const d = document.createElement("dialog")
  d.className = "vb bare"
  d.dataset.state = "connecting"
  d.setAttribute("aria-label", `Ideation session${board ? `: ${board.name}` : ""}`)
  d.innerHTML = `
    <header class="vb-top">
      <button type="button" class="vb-ico vb-exit" aria-label="Back to the dashboard" title="Back">${BACK}</button>
      <button type="button" class="vb-ico vb-past" aria-label="Briefs and sessions" title="Briefs and sessions" aria-expanded="false" aria-controls="vb-side">${SIDE}</button>
      <span class="vb-saved" aria-live="polite"></span>
      <button type="button" class="vb-ico vb-talk" aria-label="Transcript" title="Transcript: everything said, by you and by Ideate" aria-expanded="false" aria-controls="vb-script">${TALK}</button>
      <button type="button" class="vb-submit" hidden>Submit</button>
    </header>
    <div class="vb-side" id="vb-side" role="complementary" aria-label="Briefs and sessions" hidden>
      <button type="button" class="vb-new">New</button>
      <input type="search" class="vb-find" placeholder="Search" aria-label="Search briefs, decks and conversations" autocomplete="off" spellcheck="false">
      <ul class="vb-list"></ul>
    </div>
    <div class="vb-script" id="vb-script" role="complementary" aria-label="Transcript" hidden>
      <div class="vb-script-h"><b>Transcript</b><button type="button" class="vb-ico vb-script-x" aria-label="Close the transcript" title="Close">${CLOSE}</button></div>
      <ol class="vb-lines"></ol><p class="vb-none">Nothing said yet.</p>
    </div>
    <nav class="vb-outline" aria-label="Sections"></nav>
    <nav class="vs-rail" aria-label="The session's views"></nav>
    <section class="vb-stage" aria-label="The stage"></section>
    <main class="vb-paper">
      <div class="vb-docwrap">
        <p class="vb-goal">${board ? esc(board.name) : "Ideation session"}</p>
        <h1 class="vb-title" contenteditable="plaintext-only" spellcheck="false" data-placeholder="Untitled" aria-label="The brief's title"></h1>
        <div class="vb-for" role="group" aria-label="What this is for"></div>
        <p class="vb-facts" hidden></p>
        <div class="vb-tasks" aria-live="polite" aria-label="Work going on in the background"></div>
        <section class="vb-work" hidden aria-label="Work sent to the workspace's agent" data-state="running">
          <div class="vb-work-h"><span class="vb-tk-dot" aria-hidden="true"></span><div class="vb-work-t"><b>Sent to the workspace's agent</b><small class="vb-work-ask"></small></div><i class="vb-work-s" aria-live="polite">working</i><button type="button" class="vb-work-stop">Stop</button><button type="button" class="vb-work-open" aria-expanded="false">Show</button></div>
          <div class="vb-chat" hidden aria-label="What the workspace's agent did and said" aria-live="polite"></div>
        </section>
        <div class="vb-doc"></div>
        <div class="vb-margin">
          <section class="vb-topost" aria-label="What posting it as a project takes"></section>
          <aside class="vb-notes" aria-label="Scratch notes"></aside>
        </div>
      </div>
    </main>
    <div class="vb-layer"></div>
    <footer class="vb-dock">
      <div class="vb-tools" aria-live="polite"></div>
      <p class="vb-hello" aria-hidden="true">What should we make?</p>
      <p class="vb-cap" aria-live="polite"></p>
      <div class="vb-plan" hidden role="status"></div>
      <div class="vb-thread" aria-hidden="true"></div>
      <div class="vb-call">
        <div class="vb-barwrap"><form class="vb-bar">
          <textarea class="vb-say" rows="1" autofocus placeholder="${ASK}" aria-label="Type or talk" autocomplete="off"></textarea>
          <div class="vb-acts">
            <button type="button" class="vb-tool vb-add" aria-label="Add files" title="Add files: pictures, video, documents">${PLUS}</button>
            <span class="vb-gap"></span>
            <button type="button" class="vb-tool vb-set" aria-label="Settings" title="Settings" aria-expanded="false">${icon("gear", 17)}</button>
            <button type="button" class="vb-orb" aria-label="Talk" title="Talk"><span class="vb-ring"></span><span class="vb-core">${MICOFF}</span></button>
            <button type="submit" class="vb-send" aria-label="Send" disabled>${SEND}</button>
          </div>
        </form></div>
        <div class="vb-prefs" hidden role="menu"></div>
      </div>
      <button type="button" class="vb-write">or write it yourself</button>
    </footer>
    <div class="vb-box" hidden></div>`
  document.body.append(d)
  d.showModal()
  const $ = (s) => d.querySelector(s)
  const layer = $(".vb-layer")
  // what's risen is put away by its own close, by Escape, or by picking a view to look at: the veil round it takes no
  // clicks, so the list and the voice stay usable while it's up (12-02, a real run's choices blocked the list)
  layer.addEventListener("click", (e) => { if (e.target === layer) overlay?.close() })
  const title = $(".vb-title")
  title.textContent = draft?.title ?? ""
  const titleText = () => title.textContent.trim()
  title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); title.blur() } })
  // the deck's designer (React, vendor/deck: loaded when first asked for): the slides as they'll be shown, over the page.
  // The deck stays the document's: every change comes back here, and the agent's changes are handed on to it
  let designer = null
  /** whose deck it is: the client the session is tagged with, and its brand's colours (they make the designer's
   *  themes named for it). null when it's for no client, or the client has no colours */
  async function brandOf() {
    if (!rel.client) return null
    if (rehearsing()) return { name: rel.client.name, colors: ["#0b3d5c", "#f2b01e", "#ffffff"] }
    const c = await api(`/v1/clients`).then((j) => (j.data ?? []).find((x) => x.id === rel.client.id), () => null)
    return c?.kit?.colors?.length ? { name: c.name ?? rel.client.name, colors: c.kit.colors } : null
  }
  async function design(at) {
    if (designer) return
    const host = Object.assign(document.createElement("div"), { className: "vb-design" })
    d.append(host)
    try {
      const [{ mountDesigner }, brand] = await Promise.all([import("/vendor/deck/designer.js"), brandOf()])
      const shut = () => { designer?.close(); designer = null; host.remove() }
      designer = mountDesigner(host, {
        title: titleText(), slides: cleanSlides(doc.slides()), theme: doc.theme(), refs: () => doc.refs(), ...(at ? { at } : {}), brand,
        picture: (u) => fetch(`${BASE}/v1/voicebox/picture?url=${encodeURIComponent(u)}`, { credentials: LOCAL ? "same-origin" : "include", headers: headers() }).then((r) => (r.ok ? r.blob() : null), () => null),
        onSlides: (list) => { doc.setSlides(list); keepDraft() },
        onTheme: (id) => { doc.setTheme(id); keepDraft() },
        onClose: shut,
      })
      designer.shut = shut
    } catch (e) { host.remove(); caption("The designer didn't load. Try again") }
  }
  title.addEventListener("input", () => { delete title.dataset.by; keepDraft() })

  /* ---------- the brief ---------- */
  let saveT = 0, listSaved = () => {}
  // a change to the brief may bring Create project up (drawCta, once the page below has set it up)
  /** the stage (set up below, once the document is) */
  let st = null
  const doc = briefDoc($(".vb-doc"), { content: draft?.doc ?? null, onChange: () => { keepDraft(); try { drawCta() } catch {}; syncViews() }, onOpen: (x) => lightbox(x), onDesign: (at) => design(at), title: () => titleText(),
    // the deck's block shows its slides as they'll be presented (the designer's bundle draws them)
    viewer: async (host, o) => (await import("/vendor/deck/designer.js")).mountViewer(host, o) })
  const notes = scratchPad($(".vb-notes"), { notes: Array.isArray(draft?.scratch) ? draft.scratch : [], onChange: () => keepDraft() })
  const outline = mountOutline($(".vb-outline"), doc)
  /* the brief's sections move by keyboard in the brief itself (the outline beside it gave way to the stage's views,
     12-02): Alt+Up or Alt+Down with the caret in a section, and the caret goes with it */
  $(".vb-doc").addEventListener("keydown", (e) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || !doc.editor) return
    const at = doc.editor.state.selection.from, secs = doc.sections()
    const i = secs.findIndex((s) => at > s.from && at <= s.to)
    const to = secs[e.key === "ArrowUp" ? i - 1 : i + 1]
    if (i < 0 || !to) return
    e.preventDefault()
    const h = secs[i].heading
    if (!doc.moveSection(h, e.key === "ArrowUp" ? { before: to.heading } : { after: to.heading })) return
    const moved = doc.sections().find((s) => s.heading === h)
    if (moved) doc.editor.chain().setTextSelection(moved.from + 1).focus().run()
  }, true)

  /* ---------- the stage (vbstage.js, vbviews.js; the API's voice-views.ts): the session's views of the work listed down
     the left, one big at a time. The brief, the deck and the storyboard are the document's own (written by the agent's
     tools and by hand); a mood board, a rough cut and a 3D scene are made by the API's maker from what the agent asks
     for (open_view), streamed in an item at a time and kept with the session. What the agent shows to think out loud
     (show, choices, concepts) is never a view: it rises over the stage and goes. ---------- */
  const MADE_KINDS = ["board", "cut", "scene"]
  const WORD = { brief: "brief", deck: "deck", storyboard: "storyboard", board: "mood board", cut: "rough cut", scene: "scene", agent: "agent's work" }
  /** a mood board, a cut or a scene: as made, and kept */
  const made = Object.fromEntries(Object.entries(draft?.views?.made ?? {}).filter(([k, v]) => MADE_KINDS.includes(k) && v?.data).map(([k, v]) => [k, { title: String(v.title ?? ""), data: v.data }]))
  const drawn = {}
  /** the brief opened by hand from the empty room (or for a title typed): listed though nothing's written yet */
  let briefOpen = !!titleText()
  /** the list's "Start the brief", while there's no brief listed (set up below) */
  let addBrief = null
  /** who put the view now up there: "them" (a tap) or "agent" */
  let pickedBy = "agent"
  st = stage($(".vs-rail"), $(".vb-stage"), { onFocus: (k, by) => { pickedBy = by; $(".vb-say").blur?.(); if (by === "them") overlay?.close(); if (k === "work") drawProcs(); keepDraft() }, onWorking: () => openWorking() })
  st.put("brief", { hidden: true })
  st.slot("brief").append($(".vb-paper"))
  // work in the background lives under the views: what Ideate started, and what went to the workspace's agent
  $(".vs-rail").append($(".vb-tasks"), $(".vb-work"))
  /** a view's own drawing, made the first time it's shown */
  function drawer(kind) {
    if (drawn[kind]) return drawn[kind]
    const el = st.slot(kind)
    if (!el) return null
    const refs = () => doc.refs()
    if (kind === "storyboard") drawn[kind] = storyboardView(el, { refs })
    else if (kind === "board") drawn[kind] = boardView(el, { refs })
    else if (kind === "cut") drawn[kind] = cutView(el, { refs, frames: () => doc.board()?.frames ?? [] })
    else if (kind === "scene") drawn[kind] = sceneView(el)
    else if (kind === "deck") {
      // the deck as it'll be presented (the designer's own viewer), sized to the stage; Edit opens the designer
      const host = Object.assign(document.createElement("div"), { className: "vb-deckview" })
      const edit = Object.assign(document.createElement("button"), { type: "button", className: "vb-deckedit", textContent: "Edit slides" })
      edit.onclick = () => st.focus("brief", { by: "them" })
      el.append(host, edit)
      let v = null, want = null
      import("/vendor/deck/designer.js").then(({ mountViewer }) => {
        v = mountViewer(host, { title: titleText(), slides: cleanSlides(doc.slides()), theme: doc.theme(), refs: () => doc.refs(), onAt: () => {}, onOpen: (id) => design(id) })
        if (want) v.set(want)
      }, () => { host.textContent = "The deck didn't load." })
      drawn[kind] = { set: (x) => (v ? v.set(x) : (want = x)), close: () => v?.close() }
    }
    return drawn[kind] ?? null
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`
  const secsOf = (xs) => Math.round(xs.reduce((a, x) => a + (Number(x.seconds) || 0), 0))
  /** a line on what's in a view, for the list and for the agent */
  function subOf(kind, data) {
    if (!data) return ""
    if (kind === "cut") return [plural(data.shots?.length ?? 0, "shot"), secsOf(data.shots ?? []) ? `${secsOf(data.shots)} s` : ""].filter(Boolean).join(" · ")
    if (kind === "scene") return [plural(data.objects?.length ?? 0, "thing"), data.light?.time ?? ""].filter(Boolean).join(" · ")
    if (kind === "board") return [data.palette?.length ? plural(data.palette.length, "colour") : "", data.refs?.length ? plural(data.refs.length, "picture") : "", !data.palette?.length && !data.refs?.length && data.words?.length ? plural(data.words.length, "word") : ""].filter(Boolean).join(" · ")
    return ""
  }
  /** the document's views, listed as it holds them: the brief once it says something of its own, the deck once it has
   *  slides, the storyboard once it has frames */
  function syncViews() {
    if (!st) return
    const own = doc.markdown({ slides: false }).replace(/^##\s+(Storyboard|References|Deck)\s*$/gim, "").trim()
    // a deck's document is its slides, edited by hand here (the Deck view presents them)
    const slidesOnly = !own && doc.slides().length
    if (slidesOnly) st.put("brief", { hidden: false, title: "Slides", sub: `${plural(doc.slides().length, "slide")} · edit` })
    else st.put("brief", { hidden: !own && !briefOpen, title: titleText() || "Brief", sub: own ? plural((own.match(/^## /gm) ?? []).length || 1, "section") : "Empty so far" })
    const slides = doc.slides()
    if (slides.length) {
      st.put("deck", { title: "Deck", sub: plural(slides.length, "slide") })
      drawer("deck")?.set({ title: titleText(), slides: cleanSlides(slides), theme: doc.theme() })
    } else if (st.has("deck")) { drawn.deck?.close(); delete drawn.deck; st.remove("deck") }
    const sb = doc.board()
    if (sb?.frames?.length) {
      st.put("storyboard", { title: sb.title || "Storyboard", sub: [plural(sb.frames.length, "frame"), secsOf(sb.frames) ? `${secsOf(sb.frames)} s` : ""].filter(Boolean).join(" · ") })
      drawer("storyboard")?.set(sb)
    } else if (st.has("storyboard")) { drawn.storyboard?.close(); delete drawn.storyboard; st.remove("storyboard") }
    if (!st.focused()) { const first = st.listed()[0]; if (first) st.focus(first.kind) }
    if (addBrief) addBrief.hidden = st.listed().some((v) => v.kind === "brief")
  }
  /** a view the agent wrote to: on the stage (unless they've just picked another one themselves) */
  function bring(kind) {
    syncViews()
    // they're in the slides by hand: the agent's change to them shows where they are
    if (kind === "deck" && st.focused() === "brief" && pickedBy === "them" && doc.slides().length) return
    if (st.listed().some((v) => v.kind === kind)) st.focus(kind)
  }
  // a session picked up again: its made views come back as they were
  for (const [k, v] of Object.entries(made)) { st.put(k, { title: v.title || VIEW_NAMES[k], sub: subOf(k, v.data) }); drawer(k)?.set(v.data) }
  // and the one that was up when it was left
  syncViews()
  if (draft?.views?.on) st.focus(draft.views.on)
  // nothing has to be said: the brief can be started by hand, from the empty room or from the end of the list
  const writeBrief = () => {
    briefOpen = true
    syncViews()
    st.focus("brief", { by: "them" })
    title.focus()
  }
  $(".vb-write").onclick = writeBrief
  addBrief = Object.assign(document.createElement("button"), { type: "button", className: "vs-addbrief", textContent: "+ Start the brief", hidden: true })
  addBrief.onclick = writeBrief
  $(".vs-rail .vs-list").after(addBrief)
  addBrief.hidden = st.listed().some((v) => v.kind === "brief")
  /** the stage as the agent is told it (voice-views.ts stageOf) */
  const stageState = () => ({ views: st.listed().map((v) => ({ kind: v.kind === "agent" ? "brief" : v.kind, title: v.title, sub: v.sub })).filter((v, i, xs) => xs.findIndex((x) => x.kind === v.kind) === i), on: st.focused() === "agent" ? null : st.focused() })

  /* ---------- the maker: a mood board, a rough cut or a scene built from what the agent asked for, drawn as it comes ---------- */
  const makers = {}
  /** the maker's events: the API's (POST …/views, server-sent), or rehearsal's samples */
  async function* streamView(kind, body, signal) {
    const res = await post(`/v1/voicebox/sessions/${session.id}/views`, { kind, ...body }, signal)
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j?.error?.message ?? `the ${WORD[kind]} couldn't be made (${res.status})`) }
    const reader = res.body.getReader(), dec = new TextDecoder()
    let buf = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      const parts = buf.split("\n\n")
      buf = parts.pop() ?? ""
      for (const p of parts) if (p.startsWith("data: ")) { try { yield JSON.parse(p.slice(6)) } catch {} }
    }
  }
  /** the view as far as it has come: a change shows what it had until the new comes (a scene keeps its objects that
   *  haven't been written again yet, so nothing blinks out and back) */
  function assemble(kind, head, items, was) {
    if (kind === "cut") return { ...(was ?? {}), ...(head ?? {}), shots: items.length || !was ? items : was.shots }
    if (kind === "scene") { const ids = new Set(items.map((x) => x.id)); return { ...(was ?? {}), ...(head ?? {}), objects: [...items, ...(was?.objects ?? []).filter((o) => !ids.has(o.id))] } }
    const of = (k) => items.flatMap((x) => (x[k] !== undefined ? [x[k]] : []))
    return { ...(was ?? {}), ...(head ?? {}), words: of("word").length || !was ? of("word") : was.words, palette: of("swatch").length || !was ? of("swatch") : was.palette, refs: of("ref").length || !was ? of("ref") : was.refs, notes: of("note").length || !was ? of("note") : was.notes }
  }
  async function build(kind, ask, title) {
    makers[kind]?.abort()
    const ctl = Object.assign(new AbortController(), { ask: ask.trim() })
    makers[kind] = ctl
    let was = made[kind]?.data ?? null
    const name = title || made[kind]?.title || VIEW_NAMES[kind]
    st.put(kind, { title: name, state: "making" })
    st.focus(kind)
    const id = `make-${kind}`
    st.work(id, { label: `${was ? "Changing" : "Making"} the ${WORD[kind]}`, sub: ask.slice(0, 90), state: "running", onStop: () => ctl.abort() })
    let head = null, raf = 0, final = null, usedModel = "", note = "", check = null
    const items = []
    // on the stage while it's made: what's being made and from what ask, big until the first of it is drawn, then a
    // small tag in the corner counting up, so it's never a blank screen and never looks finished before it is
    const tag = makingCard(kind, ask, !!was)
    const draw = () => { raf = 0; drawer(kind)?.set(assemble(kind, head, items, was)); tag.drawn(items.length) }
    const later = () => { if (!raf) raf = requestAnimationFrame(draw) }
    try {
      const body = { ask, title: name, brief: briefMd(), storyboard: doc.board(), refs: doc.refs().map((x) => ({ id: x.id, title: x.title })), current: was }
      for await (const e of rehearsing() ? rehearseView(kind, { ask, was }) : streamView(kind, body, ctl.signal)) {
        if (ctl.signal.aborted) break
        if (e.type === "head") { head = e.head; tag.head(); later() }
        else if (e.type === "item") { items.push(e.item); st.work(id, { sub: kind === "scene" ? plural(items.length, "thing") : kind === "cut" ? plural(items.length, "shot") : ask.slice(0, 90) }); later() }
        // checked before it's called done (voice-check.ts): measured, read against the ask, and fixed once when anything's off
        else if (e.type === "check") {
          const n = e.found?.length ?? 0
          const label = e.state === "checking" ? `Checking the ${WORD[kind]}` : e.state === "fixing" ? `Fixing ${plural(n, "thing")} in the ${WORD[kind]}` : `Checking the fix`
          st.work(id, { label, sub: e.state === "fixing" ? e.found[0]?.what ?? "" : "against the ask, and measured" })
          tag.check(e.state, e.found ?? [])
        }
        // the second go: drawn over the first, which stays until each of its things is written again
        else if (e.type === "revise") { cancelAnimationFrame(raf); raf = 0; was = assemble(kind, head, items, was); head = null; items.length = 0 }
        else if (e.type === "done") { final = e.view?.[kind] ?? null; usedModel = e.model ?? ""; note = e.note ?? ""; check = e.check ?? null }
        else if (e.type === "error") throw new Error(e.message)
      }
      if (ctl.signal.aborted) throw Object.assign(new Error("stopped"), { stopped: true })
      if (!final) throw new Error("nothing came back")
      cancelAnimationFrame(raf)
      made[kind] = { title: title || final.title || name, data: final, ask: ask.trim(), check }
      drawer(kind)?.set(final)
      const sub = subOf(kind, final)
      tag.done(usedModel, sub, check)
      st.put(kind, { title: made[kind].title, sub, state: "ready" })
      st.work(id, { label: `The ${WORD[kind]} is up`, sub, state: "done" })
      keepDraft()
      hearLater(`[On the stage now: the ${WORD[kind]} "${made[kind].title}"${sub ? `, ${sub}` : ""}. ${note || "It wasn't checked: don't say it's right; say you'll look at it with them."} Say in a sentence what's there, what the check found and fixed and anything still off, then what you'd try next, and ask what they'd change.]`)
    } catch (e) {
      cancelAnimationFrame(raf)
      tag.fail(e.stopped || ctl.signal.aborted ? "Stopped" : e.message)
      if (makers[kind] === ctl) delete makers[kind]
      if (was) drawer(kind)?.set(was)
      if (e.stopped || ctl.signal.aborted) { st.work(id, null); if (made[kind]) st.put(kind, { state: "ready" }); else st.remove(kind); return }
      if (made[kind]) st.put(kind, { state: "ready" }); else st.put(kind, { state: "failed" })
      st.work(id, { label: `The ${WORD[kind]} didn't come out`, sub: e.message, state: "failed" })
      hearLater(`[The ${WORD[kind]} couldn't be made: ${e.message}. Say so in a few words; offer to try again.]`)
    } finally { if (makers[kind] === ctl) delete makers[kind] }
  }
  /* ---------- what's working: every agent Ideate has going (the makers, background tasks, the workspace's agent) in
     one run tree on the stage, opened from Working's heading (12-02, Shane: "we see those process UI") ---------- */
  const procs = new Map()
  /** one agent's entry (null takes it off): { name, status, step, steps, task, output, startedAt, endedAt } */
  function proc(id, node) {
    if (node === null) procs.delete(id)
    else procs.set(id, { startedAt: Date.now(), ...procs.get(id), ...node, id })
    st?.working([...procs.values()].filter((p) => p.status === "running").length + (procs.size ? 1 : 0))
    drawProcs()
  }
  function drawProcs() {
    const slot = st?.slot("work")
    if (!slot || st.focused() !== "work") return
    const all = [...procs.values()], busy = all.filter((p) => p.status === "running").length
    // the thinking is listed in the tree, but it isn't a job: it's not counted as one going or done
    const jobs = all.filter((p) => p.id !== "think").length
    slot.querySelector(".vv-h small").textContent = !jobs ? (thinking.thoughts.length ? "Nothing being made yet" : "Nothing yet: ask for a view, a picture, or something done in the workspace") : busy ? `${plural(busy, "thing")} going, ${jobs - busy} done` : jobs === 1 ? "Done" : `All ${jobs} done`
    const map = slot.querySelector(".vb-think")
    if (map) {
      map.hidden = !thinking.thoughts.length
      if (thinking.thoughts.length) runTreeLib().then((m) => m?.thinkMap(map, { thoughts: thinking.thoughts, links: thinking.links, height: "min(46vh, 420px)" }))
    }
    runTreeLib().then((m) => m?.runTree(slot.querySelector(".vb-procs"), {
      agents: [{ id: "ideate", name: "Ideate", status: busy ? "running" : "done", step: busy ? "Talking it through while the rest works" : "Listening", agents: all, startedAt: Math.min(Date.now(), ...all.map((p) => p.startedAt)) }],
      defaultExpanded: ["ideate", ...all.filter((p) => p.status !== "done").map((p) => p.id)], working: busy > 0,
    }))
  }
  function openWorking() {
    if (!st.has("work")) {
      st.put("work", { title: "Working", hidden: true })
      st.slot("work").innerHTML = `<header class="vv-h"><h2>What's working</h2><small></small><button type="button" class="vb-ico vb-work-x" aria-label="Close What's working" title="Close">${CLOSE}</button></header><div class="vb-think" hidden></div><div class="vb-procs"></div>`
      st.slot("work").querySelector(".vb-work-x").addEventListener("click", () => { for (const el of st.slot("work").querySelectorAll(".vb-think, .vb-procs")) runTreeLib().then((m) => m?.unmount(el)); st.remove("work") })
    }
    st.focus("work", { by: "them" })
    drawProcs()
  }
  /* ---------- the agent's thinking (12-02): the map is What's working's, and the newest thoughts drift across the
     room as they come, small, dotted and fading, so they read as its thinking and never as the work ---------- */
  function noteThinking() {
    const n = thinking.thoughts.length
    if (!n) return proc("think", null)
    proc("think", { name: "Thinking it through", status: "done", step: `${plural(n, "thought")}, ${plural(thinking.links.length, "link")} · ${thinking.thoughts.at(-1)?.label ?? ""}`, steps: [] })
  }
  const THOUGHT_WORD = { idea: "idea", audience: "for", tension: "tension", question: "asking", reference: "like", constraint: "must" }
  function drift(added) {
    if (!added.length || still()) return
    let box = $(".vb-thoughts")
    if (!box) { box = Object.assign(document.createElement("div"), { className: "vb-thoughts" }); box.setAttribute("aria-hidden", "true"); d.append(box) }
    added.slice(0, 4).forEach((x, i) => {
      const chip = document.createElement("button")
      chip.type = "button"
      chip.className = "vb-thought"
      chip.dataset.kind = x.kind
      chip.style.setProperty("--d", `${i * 420}ms`)
      chip.innerHTML = `<i>${esc(THOUGHT_WORD[x.kind] ?? "idea")}</i>${esc(x.label)}`
      chip.addEventListener("click", () => openWorking())
      box.append(chip)
      chip.addEventListener("animationend", (e) => { if (e.animationName === "vb-thought-out") chip.remove() })
    })
    while (box.children.length > 6) box.firstElementChild.remove()
  }
  const NAMES_OF = { scene: "The scene", cut: "The cut", board: "The board" }
  const MAKING = {
    scene: ["Blocking out the place", "Changing the place", "thing", "Scene maker", "Set the sky, the light and the camera"],
    cut: ["Cutting it together", "Recutting it", "shot", "Cut maker", "Set the shape, the length and the music"],
    board: ["Gathering the feel", "Changing the board", "piece", "Board maker", "Named the feel"],
  }
  // the run tree (the dashboard's AI kit, vendor/ai-stage): the maker as an agent, its steps as it
  // goes and its time. Loaded the first time a view is made; until then (or if it can't load) the words alone show
  let runLib = null
  const runTreeLib = () => (runLib ??= (async () => {
    if (!document.querySelector('link[href="/vendor/ai/ai.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/vendor/ai/ai.css" }))
    return import("/vendor/ai-stage/stage.js")
  })().catch(() => null))
  /** a view's making on the stage (build above): { head(), drawn(n), done(model), fail(why) } */
  function makingCard(kind, ask, changing) {
    const slot = st.slot(kind)
    slot?.querySelector(".vb-making")?.remove()
    if (!slot) return { head() {}, drawn() {}, check() {}, done() {}, fail() {} }
    // the view's own drawing first: a view fills its slot when it's made, which would take this card with it
    drawer(kind)
    const [verb, again, unit, who, set] = MAKING[kind]
    const el = Object.assign(document.createElement("div"), { className: `vb-making${changing ? " drawn" : ""}` })
    el.setAttribute("role", "status")
    el.innerHTML = `<i aria-hidden="true"></i><b>${esc(changing ? again : verb)}…</b><small>${esc(ask.slice(0, 140))}</small><div class="vb-run"></div>`
    slot.append(el)
    const run = el.querySelector(".vb-run"), t0 = Date.now()
    let status = "running", steps = [{ id: "read", label: changing ? "Reading the view and the change" : "Reading the brief and the ask", status: "running" }], model = "", n = 0
    let lib = null
    const node = () => ({ id: `make-${kind}`, name: model ? `${who} · ${model.replace(/^[^/]+\//, "")}` : who, status, steps, task: ask, startedAt: t0, ...(status !== "running" ? { endedAt: Date.now() } : {}) })
    const draw = () => { proc(`make-${kind}`, node()); lib?.runTree(run, { agents: [{ ...node(), task: undefined }], defaultExpanded: [`make-${kind}`] }) }
    draw()
    runTreeLib().then((m) => { if (!m || !el.isConnected) return; lib = m; draw() })
    const step = (id, label, s) => { const i = steps.findIndex((x) => x.id === id); const x = { id, label, status: s }; i < 0 ? steps.push(x) : (steps[i] = x); steps = [...steps]; draw() }
    return {
      head() { step("read", steps[0].label.replace(/^Read/, "Read"), "done"); step("set", set, "done"); step("place", `Placing ${unit}s`, "running") },
      drawn(k) { if (!k) return; n = k; el.classList.add("drawn"); el.querySelector("b").textContent = `${changing ? again : verb} · ${plural(n, unit)}`; step("place", `Placed ${plural(n, unit)}`, "running") },
      check(state, found) {
        if (state === "checking") { if (n) step("place", `Placed ${plural(n, unit)}`, "done"); step("check", "Checking it against the ask, and measuring it", "running") }
        else if (state === "fixing") { step("check", `Found ${plural(found.length, "thing")} off: ${found[0]?.what ?? ""}`, "done"); step("fix", `Fixing ${plural(found.length, "thing")}`, "running"); el.querySelector("b").textContent = `Fixing ${plural(found.length, "thing")}…` }
        else { step("fix", "Fixed", "done"); step("recheck", "Checking the fix", "running") }
      },
      done(m, sub, c) {
        model = m || ""; status = "done"
        if (sub) el.querySelector("b").textContent = `${NAMES_OF[kind]} is up · ${sub}`
        if (n) step("place", `Placed ${plural(n, unit)}`, "done")
        const left = c?.left?.length ?? 0, fixed = c?.fixed?.length ?? 0
        const said = !c ? "Not checked" : left ? `Still off: ${c.left[0].what}${left > 1 ? ` (and ${left - 1} more)` : ""}` : fixed ? `Checked: ${plural(fixed, "thing")} fixed` : "Checked: nothing off"
        step(c?.found?.length ? "recheck" : "check", said, left ? "error" : "done")
        setTimeout(() => { el.classList.add("out"); setTimeout(() => { lib?.unmount(run); el.remove() }, 500) }, left ? 4200 : 1600)
      },
      fail(why) { status = "error"; step("fail", why || "It didn't come out", "error"); setTimeout(() => { el.classList.add("out"); setTimeout(() => { lib?.unmount(run); el.remove() }, 500) }, 2500) },
    }
  }
  /** the agent's open_view: a made view built (or changed), any other brought up */
  function openView(a) {
    const kind = a?.kind
    // the agent has moved on to the work: thinking left up from an earlier turn makes way for it
    if (overlay && overlay.turn !== turns) overlay.replace ? overlay.replace() : overlay.close()
    if (MADE_KINDS.includes(kind)) {
      // the same ask as made what's up (or is being made) shows it: a model that asks twice doesn't make it over and over
      const same = a.ask && a.ask.trim() === (makers[kind]?.ask ?? made[kind]?.ask)
      if (a.ask && !same || !made[kind] && !makers[kind]) return void build(kind, a.ask || "from the brief", a.title || "")
      return void st.focus(kind)
    }
    if (kind === "brief") { st.put("brief", { hidden: false }); return void st.focus("brief") }
    bring(kind)
  }
  // the script as written (read aloud from here) and who signs it off for the client (sent the project on Submit)
  let script = draft?.script ?? null, signoff = draft?.signoff ?? null, reading = null, readNext = false
  // what the session makes: brief.ts's goal (set_goal, vbgoal.js), shown in the document as its Done when section
  let goal = draft?.goal ? goalOf(draft.goal) : null
  const snapshot = () => ({ doc: doc.json(), history, answers, title: titleText(), placement, scratch: notes.list(), thinking, script, signoff, mode, cta, goal, chat: chat?.ref() ?? draft?.chat ?? null, ...(rehearsing() && chat ? { turns: chat.turns() } : {}), making, for: rel, views: { made: Object.fromEntries(Object.entries(made).map(([k, v]) => [k, { title: v.title, data: v.data }])), on: st?.focused() ?? null }, at: Date.now() })

  /* ---------- what it makes: a brief or a pitch deck; offered once as it opens, the agent's to decide otherwise ---------- */
  // a session picked up again makes what it made; one from before there was a choice made a brief
  /* ---------- what it's for: a client, a workflow, a board, a project. Chosen under the title (+ For) or by typing @
     in the composer; kept with the session, told to the agent, and what the agent's own placing builds on ---------- */
  const KINDS = [["client", "Client"], ["workflow", "Workflow"], ["board", "Board"], ["project", "Project"]]
  const rel = Object.fromEntries(KINDS.map(([k]) => [k, draft?.for?.[k]?.id ? { id: String(draft.for[k].id), name: String(draft.for[k].name ?? "") } : null]))
  const relWords = () => KINDS.flatMap(([k, w]) => (rel[k] ? [`${w.toLowerCase()} "${rel[k].name}" (${rel[k].id})`] : [])).join("; ")
  let lists = null
  /** the workspace's clients, workflows, boards and projects, by name (asked for once a session) */
  const relLists = () => (lists ??= (async () => {
    if (rehearsing()) return REHEARSAL_FOR
    const rows = (path, name = "name") => api(path).then((j) => (j.data ?? []).map((x) => ({ id: x.id, name: x[name] || x.name || x.title || x.id, kind: x.kind }))).catch(() => [])
    const [clients, triggers, boards, projects] = await Promise.all([rows("/v1/clients"), rows("/v1/triggers"), rows("/v1/boards"), rows("/v1/projects?limit=100", "title")])
    return { client: clients, workflow: triggers.filter((t) => t.kind === "form"), board: boards, project: projects }
  })())
  function drawFor() {
    const el = $(".vb-for")
    el.innerHTML = KINDS.flatMap(([k, w]) => (rel[k] ? [`<span class="vb-tag" data-k="${k}"><small>${w}</small><b>${esc(rel[k].name)}</b><button type="button" aria-label="Remove ${w.toLowerCase()} ${esc(rel[k].name)}" title="Remove">${CLOSE}</button></span>`] : [])).join("") +
      `<button type="button" class="vb-tag vb-tag-add" aria-haspopup="listbox" title="What this is for: a client, a workflow, a board, a project (or type @ below)">${PLUS}<span>${KINDS.some(([k]) => rel[k]) ? "" : "For"}</span></button>`
    el.querySelectorAll(".vb-tag[data-k] button").forEach((b) => (b.onclick = () => setRel(b.parentElement.dataset.k, null)))
    el.querySelector(".vb-tag-add").onclick = (e) => { e.stopPropagation(); pick.el ? pick.close() : pick.open(e.currentTarget, null) }
  }
  /** one chosen (or taken off): shown, kept, the agent told, and where it's going moved with it */
  function setRel(k, item) {
    if ((rel[k]?.id ?? null) === (item?.id ?? null)) return
    rel[k] = item ? { id: item.id, name: item.name } : null
    drawFor()
    if (k !== "project" && (item || placement)) place({ workflow: rel.workflow?.id ?? placement?.workflow, new_workflow: rel.workflow ? null : placement?.newWorkflow, client: rel.client?.id ?? placement?.client, board: rel.board?.id ?? placement?.board, new_board: rel.board ? null : placement?.newBoard, why: placement?.why ?? "chosen on the page" }, { quiet: true })
    else keepDraft()
    // the agent is told without being made to speak: a note in what's been said, replaced when it changes again
    const note = `[They set what this is for: ${relWords() || "nothing in particular now"}. Keep to it: don't place it anywhere else.]`
    if (running) return void waiting.push(note)
    if (history.at(-2)?.content?.startsWith("[They set what this is for:")) history.splice(-2, 2)
    history.push({ role: "user", content: note }, { role: "assistant", content: "Noted." })
    keepDraft()
  }
  /** the list to choose from: under the + (with its own filter), or over the composer as an @ is typed (the words
   *  after the @ filter it). Arrows and Enter choose, Escape puts it away. */
  const pick = {
    el: null, at: 0, rows: [], q: "", onPick: null,
    async open(anchor, typed) {
      this.close()
      const el = (this.el = document.createElement("div"))
      el.className = "vb-pick"
      el.setAttribute("role", "listbox")
      el.innerHTML = `${typed === null ? `<input type="search" class="vb-pick-q" placeholder="Client, workflow, board, project" aria-label="Find what this is for" autocomplete="off" spellcheck="false">` : ""}<div class="vb-pick-rows"><p class="vb-none">Looking…</p></div>`
      d.append(el)
      const r = anchor.getBoundingClientRect(), up = typed !== null
      el.style.left = `${Math.max(12, Math.min(r.left, innerWidth - 332))}px`
      if (up) el.style.bottom = `${innerHeight - r.top + 8}px`; else el.style.top = `${r.bottom + 6}px`
      el.addEventListener("click", (e) => e.stopPropagation())
      const q = el.querySelector(".vb-pick-q")
      if (q) { q.focus(); q.oninput = () => this.filter(q.value); q.onkeydown = (e) => { if (this.key(e)) { e.preventDefault(); e.stopPropagation() } } }
      // what's typed while the lists load is what they're filtered by when they come (it showed everything, and
      // Enter took the first row, whatever was typed after the @)
      this.q = typed ?? ""
      this.all = await relLists()
      if (this.el === el) this.filter(q ? q.value : this.q)
    },
    filter(q) {
      if (!this.el) return
      this.q = q.trim().toLowerCase()
      this.rows = KINDS.flatMap(([k, w]) => (this.all?.[k] ?? []).filter((x) => !this.q || x.name.toLowerCase().includes(this.q) || w.toLowerCase().startsWith(this.q)).slice(0, this.q ? 6 : 4).map((x) => ({ k, w, ...x })))
      this.at = 0
      this.draw()
    },
    draw() {
      const box = this.el.querySelector(".vb-pick-rows")
      let last = ""
      box.innerHTML = this.rows.length
        ? this.rows.map((x, i) => `${x.k !== last ? ((last = x.k), `<small class="vb-pick-h">${x.w}s</small>`) : ""}<button type="button" role="option" data-i="${i}" aria-selected="${i === this.at}"${rel[x.k]?.id === x.id ? ' data-on="1"' : ""}><b>${esc(x.name)}</b></button>`).join("")
        : `<p class="vb-none">${this.q ? "Nothing by that name." : "Nothing to choose from yet."}</p>`
      box.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => this.choose(Number(b.dataset.i))))
      box.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
    },
    /** a key while it's open: true when it was the list's */
    key(e) {
      if (!this.el) return false
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (this.rows.length) { this.at = (this.at + (e.key === "ArrowDown" ? 1 : this.rows.length - 1)) % this.rows.length; this.draw() } return true }
      if (e.key === "Enter" || e.key === "Tab") { if (!this.rows.length) return e.key === "Enter"; this.choose(this.at); return true }
      if (e.key === "Escape") { this.close(); return true }
      return false
    },
    choose(i) {
      const x = this.rows[i], then = this.onPick
      this.close()
      if (!x) return
      then?.()
      setRel(x.k, x)
      $(".vb-say").focus()
    },
    close() { this.el?.remove(); this.el = null; this.onPick = null },
  }
  d.addEventListener("click", () => pick.close())
  drawFor()
  // a conversation with the workspace's agent, or (brief) something being made with Ideate
  let mode = "brief", chat = null
  /** the deck's look as the agent last set it, until there's a deck to keep it on */
  let deckLook = null
  /** the agent's thinking map (voice-think.ts): drawn in What's working, never in the work */
  let thinking = draft?.thinking && Array.isArray(draft.thinking.thoughts) ? draft.thinking : { thoughts: [], links: [] }
  if (thinking.thoughts.length) queueMicrotask(() => noteThinking())
  let making = draft ? (draft.making === "deck" || draft.making === "brief" ? draft.making : doc.slides().length ? "deck" : doc.empty() ? null : "brief") : null
  // nothing is chosen up front (Shane, 11-25: "it should just be created in that document"): the agent decides from
  // what's said, and a deck is a block in the same document
  const makeEl = Object.assign(document.createElement("div"), { hidden: true })
  const WORDS = { brief: { title: "Untitled brief", doc: "The brief takes shape here as you talk. Write in it too.", label: "The brief's title" }, deck: { title: "Untitled deck", doc: "The deck takes shape here, slide by slide, as you talk.", label: "The deck's title" } }
  /** the composer's keys show what the session is: the workspace's agent, or what's being made (neither lit until
   *  it's chosen or the agent has said) */
  function drawKeys() { for (const b of d.querySelectorAll(".vb-mode button")) b.setAttribute("aria-pressed", String(b.dataset.m === (mode === "chat" ? "chat" : making))) }
  function drawMaking() {
    drawKeys()
    if (mode === "chat") return
    const w = WORDS[making ?? "brief"]
    d.dataset.making = making ?? ""
    title.dataset.placeholder = making ? w.title : "Untitled"
    title.setAttribute("aria-label", w.label)
    doc.setPlaceholder(making ? w.doc : "It takes shape here as you talk. Write in it too.")
  }
  /** the choice goes once it's made or passed over: it's offered at the start, never standing */
  function dropChoice() {
    if (makeEl.hidden || makeEl.classList.contains("out")) return
    makeEl.classList.add("out")
    setTimeout(() => { makeEl.hidden = true }, still() ? 0 : 220)
  }
  function setMaking(m) {
    if (m !== "brief" && m !== "deck") return
    dropChoice()
    if (making === m) return
    making = m
    drawMaking()
    keepDraft()
  }
  drawMaking()
  // saved in the account as it goes, once there's something in it (a session nobody spoke in or wrote in isn't listed)
  let unsaved = false
  const worth = () => !!chat || !doc.empty() || !!titleText() || history.some((m) => m.role === "user" && !/^\[They /.test(m.content))
  async function store(extra = {}) {
    if (!session) { unsaved = true; return false }
    if (!worth() && !extra.status) return false
    const rec = { title: titleText(), goal: $(".vb-goal").textContent, snapshot: snapshot(), kind: chat && mode === "chat" ? "chat" : "brief", ...(chat?.ref() ? { chat: chat.ref() } : {}), ...extra }
    // a conversation has nothing to submit: left, it is simply kept
    if (mode === "chat" && rec.status === "left") delete rec.status
    if (rehearsing()) { rehearsalPast.save(session.id, { ...rec, workflow: board?.id ?? null }); return true }
    return put(`/v1/voicebox/sessions/${session.id}`, rec).then((r) => r.ok, () => false)
  }
  function keepDraft() {
    clearTimeout(saveT)
    saveT = setTimeout(async () => {
      if (!(await store())) return
      listSaved()
      const el = $(".vb-saved")
      el.textContent = "Saved"
      el.classList.add("on")
      clearTimeout(el._t)
      el._t = setTimeout(() => el.classList.remove("on"), 1600)
    }, 800)
  }
  function keepDraftNow(extra = {}) {
    clearTimeout(saveT)
    return store(extra)
  }

  /* ---------- the workflow's questions: answered in the conversation, kept as tokens ---------- */
  const answers = { ...(draft?.answers ?? {}) }
  if (prefill && !Object.keys(answers).length) {
    const lead = asked.find((f) => f.type === "text" || f.type === "long" || !f.type)
    if (lead) answers[lead.key] = prefill
  }
  function drawFacts(lit) {
    try { drawPostNow() } catch {}
    const el = $(".vb-facts")
    const set = asked.filter((f) => String(answers[f.key] ?? "").trim())
    el.hidden = !set.length
    el.innerHTML = set.map((f) => `<button type="button" class="vb-fact${lit === f.key ? " lit" : ""}" data-k="${esc(f.key)}" title="${esc(f.label)}">${esc(String(answers[f.key]).slice(0, 60))}</button>`).join("")
    el.querySelectorAll(".vb-fact").forEach((b) => (b.onclick = () => question(asked.find((f) => f.key === b.dataset.k), { speak: false })))
  }
  drawFacts()
  const missing = () => asked.filter((f) => f.required && !String(answers[f.key] ?? "").trim())

  /* ---------- the conversation: one caption, the history kept for the agent ---------- */
  const history = Array.isArray(draft?.history) ? draft.history : []
  const cap = $(".vb-cap")
  let capT = 0
  /** the caption: what's being said (theirs dimmer). Spoken, it keeps pace with the voice a word at a time (Sonic's
   *  timestamps, voicelive.js onSpoken); its newest words always show, older ones scroll up under a fade; a tap on it
   *  opens the whole conversation. It fades once nothing is said. */
  function caption(text, who = "them") {
    clearTimeout(capT)
    const t = String(text ?? "")
    // cut off by the person (a barge-in): where it stopped, and that it's their turn now (Shane 11-28: "it's unclear if
    // it interrupts itself")
    cap.innerHTML = who === "cut" ? `<span>${esc(t)} —</span><small class="vb-cutin">You cut in · listening</small>` : `<span>${esc(t)}</span>`
    cap.dataset.who = who
    cap.classList.toggle("on", !!t)
    cap.classList.toggle("long", cap.scrollHeight > cap.clientHeight + 2)
    if (who !== "hearing") capT = setTimeout(() => cap.classList.remove("on"), 9000)
  }
  /* ---------- the voice is a plan's (the API's voice-minutes.ts): Studio 300 minutes a month, Enterprise without a
     limit, Pro and Free none (11-26). Without one, or with the month's spent, the microphone says what it takes and typing goes on ---------- */
  let minutes = null
  /** the seconds this session's microphone has been heard: what it had when it was picked up, and the voice now on */
  const heardNow = () => (session?.heard_seconds ?? 0) + (live?.heard() ?? 0)
  const PLANS_URL = globalThis.raeaDesktop ? "https://raea.io/account/billing/" : "https://raea.io/pricing/"
  const mins = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10)
  /** what the microphone's key says: the minutes left this month */
  function showMinutes(m) {
    if (m) minutes = m
    const orb = $(".vb-orb")
    if (!minutes || live) return
    const t = minutes.unlimited ? "Talk" : !minutes.included ? "Talk: comes with Studio" : minutes.left > 0 ? `Talk: ${mins(minutes.left)} of ${minutes.included} voice minutes left this month` : "Talk: this month's voice minutes are used up"
    orb.title = t
    orb.dataset.voice = minutes.unlimited || minutes.left > 0 ? "on" : "off"
  }
  function planNote(code) {
    const el = $(".vb-plan")
    const spent = code === "voice_spent"
    const when = minutes?.resets_at ? new Date(minutes.resets_at).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" }) : "the 1st"
    const more = spent && minutes?.included && minutes.included < 300
    el.innerHTML = `<div class="vb-plan-t"><b>${spent ? "This month's voice minutes are used up" : "Talk it through with Ideate"}</b><span>${spent ? `They come back on ${esc(when)}.${more ? " Studio has 300 a month." : ""} You can keep typing.` : "Voice comes with Studio (300 minutes a month). You can keep typing."}</span></div>${spent && !more ? "" : `<button type="button" class="vb-plan-go">${spent ? "See Studio" : "See plans"}</button>`}<button type="button" class="vb-plan-x" aria-label="Dismiss">×</button>`
    el.hidden = false
    el.querySelector(".vb-plan-go")?.addEventListener("click", () => window.open(PLANS_URL, "_blank", "noopener"))
    el.querySelector(".vb-plan-x").onclick = () => (el.hidden = true)
    $(".vb-say").focus()
  }
  /** after a spoken turn: the month's minutes as they stand; at none, the voice stops and typing goes on */
  async function checkMinutes() {
    if (!live || rehearsing()) return
    const m = await api("/v1/voicebox/minutes").catch(() => null)
    if (!m || !live) return
    minutes = m
    if (!m.unlimited && m.left <= 0) {
      session.heard_seconds = heardNow()
      live.close()
      live = null
      post(`/v1/voicebox/sessions/${session.id}/heard`, { heard_seconds: session.heard_seconds }).catch(() => {})
      $(".vb-core").innerHTML = MICOFF
      $(".vb-orb").setAttribute("aria-label", "Talk")
      setState("typing")
      showMinutes()
      planNote("voice_spent")
    }
  }
  /** this turn's words as they're heard (the voice on) */
  let heardWords = ""
  const light = voiceThread($(".vb-thread"))
  const prefs = prefsOf()
  const snd = sound({ music: prefs.music, chime: prefs.chime })
  d.classList.toggle("nocap", !prefs.captions)
  // the browser plays sound only after a gesture: the click that opened this, or the first one in it
  snd.prime()
  d.addEventListener("pointerdown", () => snd.prime(), { once: true })
  const tools = toolStack($(".vb-tools"))
  // rehearsal only: a test sets the light's state and level, as a live voice would
  if (rehearsing()) document.addEventListener("vb-test-state", (e) => { light.state(e.detail.st); light.level(e.detail.lv, e.detail.lv) })
  // the question is asked above the thread (or by the agent): the hint under it only says how to answer
  const setState = (s) => { d.dataset.state = s; $(".vb-say").placeholder = s === "muted" && micHeld ? "The mic is paused while it plays. Type, or pause it to talk" : STATE[s] === ASK ? "Talk, or just start typing" : STATE[s] ?? ""; light.state(s) }

  let session = null, live = null, running = null, overlay = null, ready = false, turns = 0
  /** a reference open to watch ({ id, title, site, url, at, playing }), and whether the player paused the microphone
   *  (not they): the viewer's, below */
  let watching = null, micHeld = false
  /* ---------- the next step's button (Shane, 11-25: "submit button is not always there and the agent has to create a
     CTA button ... based on the need"): nothing until the agent puts one up (ready), named for the step. A session
     started from a workflow's own form is the exception: making its project is what it's for. ---------- */
  const CTA = { create_project: "Create project", download: "Download", ask_agent: "Send" }
  const ctaOf = (a) => {
    const action = Object.hasOwn(CTA, a?.action) ? a.action : "create_project"
    const request = String(a?.request ?? "").trim().slice(0, 2000)
    if (action === "ask_agent" && !request) return null
    return { action, label: String(a?.label ?? "").replace(/\s+/g, " ").trim().slice(0, 28) || CTA[action], ...(request ? { request } : {}), ...(a?.summary ? { summary: String(a.summary).slice(0, 200) } : {}) }
  }
  let cta = draft?.cta ? ctaOf(draft.cta) : board ? ctaOf({ action: "create_project" }) : null
  /** the button: the agent's when it put one up (ready), else Create project once there's a brief or a goal to start
   *  from (11-29, Shane: "theres no way to turn the brief into a project" when the agent never called ready) */
  const shownCta = () => cta ?? (mode !== "chat" && (goal || !doc.empty()) ? ctaOf({ action: "create_project" }) : null)
  /** what posting it takes (vbpost.js), as the page and the agent both see it */
  let placedName = null
  function postNow() {
    const ws = session?.context?.workspace
    const where = board ? board.name : placedName ?? (rel.project ? `following “${rel.project.name}”` : null)
    const client = session?.context?.client?.name ?? (placement?.client ? ws?.clients?.find((c) => c.id === placement.client)?.name ?? null : null)
    return postRows({ where, client, goal, asked, answers, signoff })
  }
  function drawPostNow() {
    const el = $(".vb-topost")
    if (!el) return
    if (mode === "chat") { el.classList.remove("on"); return }
    drawPost(el, postNow(), (r) => {
      if (r.field) return question(r.field, { speak: false })
      turn(`[They tapped "${r.label}" on what posting it takes: ask them for it, in a line]`, { quiet: true })
    })
  }
  function drawCta() {
    try { drawPostNow() } catch {}
    const b = $(".vb-submit")
    const c = shownCta()
    b.hidden = !c
    if (!c) return
    b.textContent = c.label
    b.dataset.action = c.action
    b.title = c.summary ?? ""
  }
  /** the transcript panel, redrawn when something is said (set once the page's keys are wired) */
  let talkDrawn = () => {}
  /** the transcript opened or closed (showTalk), and whether the person closed it themselves: a typed conversation
   *  opens it, so what was answered stays on screen (11-26, Shane: a typed answer showed nothing but a title change:
   *  the caption it came in hid itself after 9 s) */
  let talkShown = () => {}, talkClosed = false
  /** who answers a typed turn on the desktop (raea.brain): the agent the person connected, shown at work */
  let brain = null
  const brainName = () => (brain?.name ? `${brain.name}${brain.model ? ` (${brain.model})` : ""}` : "Ideate")
  /* ---------- a conversation instead of a brief: the workspace's agent, working as them (chats.js thread) ----------
     Asked for something to do, Ideate's agent hands it off (hand_off): the page shows that chat's turns where the brief
     was, what's typed or said next goes to it, and the session keeps which chat it is. The chat itself is an ordinary
     workspace chat, kept with its agent's sessions. */
  const goalWas = $(".vb-goal").textContent
  const work = $(".vb-work")
  const WORK = { running: "working", done: "done", failed: "didn't work", stopped: "stopped" }
  /** the block in the page for work sent to the workspace's agent: what was asked, how it's going, a stop, and what the
   *  agent did (folded until asked for) */
  function drawWork(asked) {
    const turns = chat?.turns() ?? []
    const last = turns[turns.length - 1]
    if (asked) work.dataset.asked = asked
    // working while the agent's turn runs, whether this page asked it or found it running on opening (11-28, Shane:
    // "it will say it is and then not")
    const st = work.dataset.busy === "1" || chat?.running() ? "running" : last?.status === "failed" || last?.error ? "failed" : last?.status === "cancelled" ? "stopped" : "done"
    work.hidden = false
    work.dataset.state = st
    work.querySelector(".vb-work-ask").textContent = work.dataset.asked ?? last?.asked ?? ""
    work.querySelector(".vb-work-s").textContent = WORK[st]
    work.querySelector(".vb-work-stop").hidden = st !== "running"
    proc("agent", { name: "Workspace agent", status: st === "running" ? "running" : st === "done" ? "done" : "error", task: work.dataset.asked ?? last?.asked ?? "", step: WORK[st],
      steps: turns.map((x, i) => ({ id: x.id ?? `t${i}`, label: x.asked || "…", status: st === "running" && i === turns.length - 1 ? "running" : x.error || x.status === "failed" || x.status === "cancelled" ? "error" : "done" })),
      output: last?.output ? String(last.output).slice(0, 240) : undefined })
  }
  work.querySelector(".vb-work-stop").onclick = () => { chat?.stop().catch(() => {}) }
  // what the workspace's agent did is a view of its own on the stage, opened from its row under Working
  work.querySelector(".vb-work-open").onclick = () => {
    if (!st.has("agent")) { st.put("agent", { title: "Workspace agent", sub: (work.dataset.asked ?? "").slice(0, 60) }); st.slot("agent").append($(".vb-chat")) }
    $(".vb-chat").hidden = false
    st.focus("agent", { by: "them" })
  }
  const openChat = (agent = null) => (chat ??= thread($(".vb-chat"), { ...(draft?.chat ?? {}), agent, rehearse: rehearsing(), onChange: () => drawWork() }))
  /** a message to the workspace's agent; its last words are said aloud when the voice is on */
  async function askChat(text, agent = null) {
    openChat(agent)
    work.dataset.busy = "1"
    drawWork(text.slice(0, 200))
    work.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" })
    const first = !chat.ref() && !chat.turns().length && relWords()
    const said = await chat.ask(first ? `${text}\n\n(This is for: ${relWords()}.)` : text).catch((e) => { caption(`It couldn't be asked: ${e.message}`, "err"); return "" })
    work.dataset.busy = "0"
    drawWork()
    if (said && live && !live.muted) { const short = said.replace(/[#*_`>|]/g, "").split(/(?<=[.!?])\s+/).slice(0, 2).join(" ").slice(0, 320); live.stop(); live.say(short); live.end() }
    history.push({ role: "user", content: `[The workspace's agent was asked: ${text.slice(0, 600)}]` }, { role: "assistant", content: said ? said.slice(0, 1200) : "(no answer)" })
    keepDraft()
  }
  function handOff(args) {
    const ask = String(args?.request ?? "").trim()
    if (!ask) return
    if (!titleText() && args.title) title.textContent = String(args.title).trim().slice(0, 80)
    askChat(ask, typeof args.agent === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(args.agent) ? args.agent : null)
  }
  /** the voice, started by a tap on the microphone (the page opens on its composer, typed, with no sound) */
  let startVoice = null
  const liked = () => doc.refs().map((x) => ({ id: x.id, title: x.title, site: x.site }))
  /** the document as the agent reads it: the slides go beside it as data, so the deck isn't told twice */
  const briefMd = () => (doc.slides().length ? doc.markdown({ slides: false }) : doc.markdown())

  /* ---------- the wire is AG-UI (vbagui.js; the API's agui.ts): a turn is a run on /v1/voicebox/agui ---------- */
  /** what the last run left open (its interrupts): a component waiting on an answer */
  let pending = []
  const idle = () => new Promise((r) => { const t = () => (running ? setTimeout(t, 120) : r()); t() })
  /** one run: the conversation and the brief's facts in, the composer's events out. An answer to something the last
   *  run left open goes as its resume (the API says what was picked); anything else left open is put away. */
  async function* run(said, answer, signal) {
    const mine = !!answer && pending.some((i) => i.toolCallId === answer.toolCallId)
    let resume = resumeFor(pending, answer)
    pending = []
    for (let tries = 0; ; tries++) {
      const res = await post(`/v1/voicebox/agui`, runInput({ thread: session.id, spoken: !!live, messages: history, said: mine ? "" : said, state: { brief: briefMd(), title: titleText(), answers, liked: liked(), scratch: notes.list(), thinking, workflow: placedOn, placement, ready, making, slides: doc.slides(), theme: doc.theme() ?? deckLook, post: postNow().map(({ label, value, needed }) => ({ label, value, needed })), stage: stageState(), watching }, resume, heard: heardNow() }), signal)
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j?.error?.message ?? `the turn failed (${res.status})`) }
      try { yield* aguiTurn(res); return } catch (e) {
        // a run that was cut short left something open this page never heard of: put it away and go again
        if (e.code !== "interrupts_pending" || tries || !e.interrupts?.length) throw e
        resume = [...resume, ...e.interrupts.filter((id) => !resume.some((r) => r.interruptId === id)).map((id) => ({ interruptId: id, status: "cancelled" }))]
      }
    }
  }

  async function turn(said, { quiet = false, answer = null } = {}) {
    if (running) { running.abort(); live?.stop() }
    turns++
    const ctl = new AbortController()
    running = ctl
    // anything of theirs (said, typed, tapped) passes the opening choice by: the agent decides from it
    if (!/^\[They (started an ideation session|picked this session up)/.test(said)) dropChoice()
    if (!quiet) caption(said, "you")
    setState("thinking")
    tools.turn()
    snd.working()
    let spoken = "", answered = false
    heardWords = ""
    try {
      const events = rehearsing() ? rehearse(said) : run(said, answer, ctl.signal)
      for await (const e of events) {
        if (ctl.signal.aborted) break
        // with the voice on, the caption follows the voice (onSpoken); without it, the words show as they come
        if (e.type === "say") {
          // its first words after a wait: the ding, and the music goes
          if (!answered && e.text.trim()) { answered = true; snd.answering() }
          spoken += e.text
          if (live) live.say(e.text); else caption(spoken)
        }
        else if (e.type === "act") act(e)
        // their own agent is answering: named while it thinks (its first words take a second or two)
        else if (e.type === "brain") { brain = e; if (!answered && !live) caption(`${brainName()} is thinking${e.where ? `, on ${e.where}` : ""}`, "looking") }
        else if (e.type === "examples") { tools.done(e.id, e.items?.length ? `Found ${e.items.length} examples` : "Found no examples"); showDeck(e) }
        // a lookup or a search (voice-lookup.ts, voice-make.ts): a card in the stack while it runs, and the music again
        else if (e.type === "looking") { tools.start(e.id, e.name, e.args); answered = false; snd.working() }
        else if (e.type === "looked") { tools.done(e.id, e.note); spoken = spoken ? `${spoken} ` : "" }
        else if (e.type === "error") throw new Error(e.message)
        // the run's end: the conversation as the API has it now (a rehearsal's is appended), and what it waits on
        else if (e.type === "done") {
          if (e.messages) history.splice(0, history.length, ...e.messages); else history.push(...(e.append ?? []))
          pending = e.interrupts ?? []
          keepDraft(); overlay?.render?.()
          // the transcript opens only when asked for (the header's button, or a tap on the words): the room stays a blank
          // page with the words in the middle (12-02, Shane: "a blank slate… voice first")
          talkDrawn()
        }
      }
      if (!ctl.signal.aborted) live?.end()
      void checkMinutes()
      if (readNext && !ctl.signal.aborted) { readNext = false; readScript() }
      // no word timings came (an older voice, or nothing spoken yet): the words show anyway
      if (live && spoken.trim()) setTimeout(() => { if (!heardWords && running !== ctl && !ctl.signal.aborted) caption(spoken) }, 2500)
    } catch (err) {
      if (!ctl.signal.aborted) { caption(err.message, "err"); live?.end() }
    } finally {
      if (!answered) snd.idle()
      if (running === ctl) {
        running = null
        if (d.dataset.state === "thinking") setState(live ? (live.muted ? "muted" : live.speaking() ? "speaking" : "listening") : "typing")
        // background work that landed mid-turn is heard now
        if (waiting.length) setTimeout(() => { if (!running && waiting.length) turn(waiting.shift(), { quiet: true }) }, 400)
      }
    }
  }

  /* ---------- background work (voice-make.ts social, comments; an approved ask): a badge, and heard when it lands ---------- */
  const waiting = []
  const hearLater = (said) => (running ? waiting.push(said) : turn(said, { quiet: true }))
  const TASK_STATUS = { running: "running", done: "done", failed: "error", canceled: "error" }
  const jobs = taskBadge($(".vb-tasks"), {
    blocks: true,
    onChange: (all) => { for (const x of all) proc(`task-${x.id}`, { name: x.title, status: TASK_STATUS[x.status] ?? "running", step: x.status === "running" ? "Working in the background" : x.status === "canceled" ? "Stopped" : x.said ?? "", output: x.status === "running" ? undefined : x.said, startedAt: x.at, ...(x.end ? { endedAt: x.end } : {}) }) },
    list: async () => (rehearsing() ? rehearsalTasks.list() : ((await api(`/v1/voicebox/sessions/${session.id}/tasks`).catch(() => null))?.data ?? [])),
    cancel: (id) => (rehearsing() ? rehearsalTasks.cancel(id) : post(`/v1/voicebox/sessions/${session.id}/asks/${id}`, { cancel: true })),
    landed(t) {
      if (t.card) doc.addRefs([t.card])
      // found posts go into References, like find_examples' (nothing rises over what's up)
      if (t.items?.length) showDeck({ items: t.items, why: t.title, query: t.title })
      hearLater(t.status === "done" ? `[Done in the background: ${t.said ?? t.title}]` : `[A background task didn't work: ${t.title}. ${t.said ?? ""}]`)
    },
  })
  /** rehearsal's background work: each lands a moment after it starts, in the shapes real ones come back in */
  const rehearsalTasks = {
    at: new Map(),
    add(t) { this.at.set(t.id, { ...t, from: Date.now(), status: "running" }) },
    cancel(id) { const t = this.at.get(id); if (t) t.status = "canceled" },
    list() {
      return [...this.at.values()].map((t) => {
        if (t.status !== "running" || Date.now() - t.from < (still() ? 0 : 1200)) return t
        if (t.kind === "watch") return { ...t, status: "done", said: "Watched a file: 0:00 the gull lands on the lamp; 0:02 the keeper looks up." }
        return t.kind === "social"
          ? { ...t, status: "done", said: `${t.title}, the strongest first: the castle-crash clip at 2.1M views; the gull reaction at 840k.`, items: SAMPLE.slice(0, 3) }
          : { ...t, status: "done", said: `Made ${t.title.replace(/^Make\s*/i, "")}: it's in the brief's References.`, card: { ...SAMPLE[3], id: `it-made-${t.id}`, url: `https://example.com/made/${t.id}`, title: "Mood frame", site: "Made in this session" } }
      })
    },
  }
  /* ---------- what they send: files dropped or pasted on the page go into the library, and the agent hears of them ---------- */
  const stopDrop = dropFiles(d, (files) => takeIn(files))
  async function takeIn(files) {
    const got = []
    for (const f of files.slice(0, 8)) {
      if (f.size > 100 * 1048576) { caption(`${f.name} is over 100 MB: link it instead`, "err"); continue }
      const id = `up-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      tools.start(id, "upload", { query: f.name })
      try {
        const it = rehearsing() ? { id: `it-r${Date.now().toString(16)}`, name: f.name } : await uploadFile(f, keep?.library ?? null)
        tools.done(id, `Took in ${it.name ?? f.name}`)
        got.push(`${it.name ?? f.name} (${f.type || "a file"}, ${sizeOf(f.size)}), library item ${it.id}`)
      } catch (e) {
        tools.fail(id, `Couldn't take in ${f.name}`)
        caption(`Couldn't take in ${f.name}: ${e.message}`, "err")
      }
    }
    if (got.length) hearLater(`[They dropped in: ${got.join("; ")}]`)
  }
  const follow = (t) => { if (rehearsing()) rehearsalTasks.add(t); jobs.track(t) }
  // a session opened again: what it started and is still running shows as working, as it did before (11-28, Shane)
  // (by the id it was picked by: the session itself is only resumed further on, so `session` is still null here, and
  // reading its id threw and left every reopened session half-built, its composer deaf to Enter; 12-02)
  if (draft && past?.id && !rehearsing()) api(`/v1/voicebox/sessions/${past.id}/tasks`).then((j) => { for (const t of j?.data ?? []) if (t.status === "running") follow(t) }).catch(() => {})

  /** one overlay at a time: a new one closes the last */
  function rise(o) {
    // what was up makes way: put away, which for an approval is not a no (replace)
    overlay?.replace ? overlay.replace() : overlay?.close()
    // what's risen is the focus: the caption steps aside when it's said aloud (typed-only, it stays to be read)
    if (live && !live.muted) { clearTimeout(capT); cap.classList.remove("on") }
    overlay = o
    o.turn = turns
    d.classList.add("musing")
    o.done.finally(() => { if (overlay === o) { overlay = null; d.classList.remove("musing") } })
    return o
  }
  function act({ id, name, args }) {
    // the brief written with nothing chosen: it's a brief (the API settles the same, voicebox.ts)
    if (!making && BRIEF_ACTS.has(name)) setMaking("brief")
    if (name === "open_view") return openView(args)
    if (name === "write_section") {
      doc.writeSection(args.heading, args.markdown ?? "", args.after)
      bring("brief")
      // named at its first write, once the agent knows what it is (11-28, Shane): theirs once they've typed one
      if (typeof args.title === "string" && args.title.trim() && (!titleText() || title.dataset.by === "agent")) { title.textContent = args.title.trim().slice(0, 140); title.dataset.by = "agent" }
    }
    else if (name === "remove_section") doc.removeSection(args.heading)
    else if (name === "set_goal") {
      const g = goalOf(args)
      if (g) {
        goal = g
        doc.writeSection(DONE_WHEN, goalMd(g))
        drawCta()
        keepDraft()
      }
    }
    else if (name === "move_section") doc.moveSection(args.heading, { before: args.before, after: args.after })
    else if (name === "storyboard") { doc.setStoryboard({ title: args.title ?? "", aspect: args.aspect ?? "16:9", frames: Array.isArray(args.frames) ? args.frames : [], platform: args.platform ?? null, safe: args.safe ?? null }); bring("storyboard") }
    else if (name === "script" && Array.isArray(args.lines)) {
      script = { title: String(args.title ?? ""), seconds: Number(args.seconds) || 0, lines: args.lines.filter((l) => l?.says).slice(0, 80) }
      doc.writeSection("Script", scriptMd(script.lines, script.seconds))
      keepDraft()
    }
    else if (name === "read_script") readNext = true
    else if (name === "first_step" && args.step) doc.writeSection("First step", `${String(args.step).trim()}${args.why ? `\n\n*${String(args.why).trim()}*` : ""}`)
    else if (name === "sign_off" && /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(String(args.email ?? "").trim())) {
      signoff = { email: String(args.email).trim(), name: String(args.name ?? "").trim() || null }
      drawPostNow()
      doc.writeSection("Sign-off", `${signoff.name ? `${signoff.name} (${signoff.email})` : signoff.email} signs it off for the client. Before starting the work, stop for their sign-off on this brief and storyboard: they get the review link and comment there, and their comments come back on the project.`)
      keepDraft()
    }
    else if (name === "concepts" && Array.isArray(args.concepts) && args.concepts.length) {
      const c = conceptCards(layer, { question: args.question ?? "", concepts: args.concepts, refs: doc.refs() })
      rise({ kind: "concepts", done: c.done, close: c.close, answer: (t) => t.split(/\s+/).length <= 8 && c.pick(t) })
      c.done.then((v) => { if (v) { caption(v.title, "you"); turn(`[Picked concept: ${v.title}: ${v.idea ?? ""}${v.look ? ` Look: ${v.look}` : ""}${v.hook ? ` Opens: ${v.hook}` : ""}]`, { quiet: true, answer: { toolCallId: id, payload: { picked: v.title } } }) } })
    }
    else if (name === "place" && open) place({ ...args, ...(rel.workflow ? { workflow: rel.workflow.id, new_workflow: null } : {}), ...(rel.client ? { client: rel.client.id } : {}), ...(rel.board ? { board: rel.board.id, new_board: null } : {}) })
    else if (name === "hand_off") handOff(args)
    else if (name === "add_reference" && args?.card?.id) doc.addRefs([args.card])
    else if (name === "ask" && args?.ask?.id) showAsk(args.ask)
    // background work: followed by the badge while it runs; one that's already finished only brings its card
    else if (name === "task" && args?.task?.id) { if (!args.task.status || args.task.status === "running") follow(args.task); else if (args.task.card) doc.addRefs([args.task.card]) }
    // anything else the agent wants in front of them, composed from blocks (vbblocks.js)
    else if (name === "show" && Array.isArray(args.blocks) && args.blocks.length) {
      if (args.keep && args.markdown) doc.writeSection(args.keep, args.markdown)
      const s = blockStack(layer, args, { refs: doc.refs() })
      rise({ kind: "show", done: s.done, close: s.close, answer: s.answer })
      s.done.then((v) => {
        const said = v ? answerText(args, v) : ""
        if (said) turn(said, { quiet: true, answer: { toolCallId: id, payload: v } })
      })
    }
    else if (name === "scratch") { if (args?.remove) notes.remove(args.remove); else if (args?.note) notes.add(args.note) }
    // what it makes, chosen by the agent or switched when asked
    else if (name === "set_making") setMaking(args?.making)
    // the deck's look, from the client's brand kit or as they asked: every slide takes it
    else if (name === "think" && args?.thinking && Array.isArray(args.thinking.thoughts)) {
      thinking = args.thinking
      drift(Array.isArray(args.added) ? args.added : [])
      noteThinking()
      keepDraft()
    }
    else if (name === "set_look" && typeof args?.theme === "string") {
      setMaking("deck")
      // kept here too: the look lives on the deck, which may not be written yet
      deckLook = args.theme
      doc.setTheme(args.theme)
      bring("deck")
      drawer("deck")?.set({ title: titleText(), slides: cleanSlides(doc.slides()), theme: doc.theme() })
      designer?.set({ theme: doc.theme() })
      keepDraft()
    }
    // the pitch deck: the API applied the call and sends the deck as it now stands
    else if (SLIDE_ACTS.has(name) && Array.isArray(args?.slides)) {
      setMaking("deck")
      doc.setSlides(args.slides, { lit: Array.isArray(args.lit) ? args.lit : [] })
      if (deckLook && doc.theme() !== deckLook) doc.setTheme(deckLook)
      if (args.title && !titleText()) title.textContent = String(args.title).slice(0, 140)
      bring("deck")
      designer?.set({ slides: cleanSlides(doc.slides()), title: titleText() })
      keepDraft()
    }
    else if (name === "set_answer" && asked.some((f) => f.key === args.key)) { answers[args.key] = String(args.value ?? ""); drawFacts(args.key); keepDraft() }
    else if (name === "show_choices" && Array.isArray(args.options) && args.options.length) {
      const c = choices(layer, { question: args.question ?? "", options: args.options.map((o) => (typeof o === "string" ? { label: o } : o)).filter((o) => o?.label), multi: !!args.multi })
      rise({ kind: "choices", done: c.done, close: c.close, answer: (t) => t.split(/\s+/).length <= 6 && c.pick(t) })
      c.done.then((v) => { if (v.length) { caption(v.join(", "), "you"); turn(`[Picked: ${v.join(", ")}]`, { quiet: true, answer: { toolCallId: id, payload: { picked: v } } }) } })
    } else if (name === "ready") {
      const next = ctaOf(args)
      if (!next) return
      cta = next
      ready = true
      d.classList.add("ready")
      drawCta()
      keepDraft()
    }
  }

  /** the script read aloud in the voice, timed; typed only (no voice), it's estimated from its words */
  function readScript() {
    if (!script?.lines?.length) return hearLater("[Read aloud: there's no script yet. Write it with script first.]")
    const text = script.lines.map((l) => String(l.says).trim()).join(" ")
    const against = script.seconds ? ` against ${script.seconds} s` : ""
    if (!live || live.muted) return hearLater(`[Read aloud: the voice is off, so estimated from its ${wordsOf(script.lines)} words at about ${Math.round(wordsOf(script.lines) / WORDS_PER_SECOND)} s${against}]`)
    caption("")
    heardWords = ""
    reading = timedRead(live, text, (sec) => {
      reading = null
      caption(`${sec} s${script.seconds ? ` of ${script.seconds} s` : ""}`)
      hearLater(`[Read aloud: ${sec} s${against}, ${wordsOf(script.lines)} words]`)
    })
  }

  /** where the agent decided it goes: shown as the goal line; a workflow that exists brings its questions */
  async function place(args, { quiet = false } = {}) {
    const ws = session?.context?.workspace
    const s = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null)
    placement = { workflow: s(args.workflow), newWorkflow: s(args.new_workflow), client: s(args.client), board: s(args.board), newBoard: s(args.new_board), why: s(args.why) }
    let wf = null
    if (placement.workflow && resolveWorkflow) wf = await resolveWorkflow(placement.workflow).catch(() => null)
    if (placement.workflow && !wf) placement.workflow = null
    placedOn = wf?.id ?? null
    if (wf) {
      fields = wf.fields ?? []
      target = briefKey(fields)
      asked = fields.filter((f) => f.key !== target)
    }
    const boardName = placement.board ? ws?.boards?.find((b) => b.id === placement.board)?.name : placement.newBoard
    const name = wf?.name ?? placement.newWorkflow
    placedName = name ? `${name}${wf ? "" : " (new workflow)"}${boardName ? `, ${boardName}` : ""}` : null
    $(".vb-goal").textContent = name ? `${name}${wf ? "" : " · new workflow"}${boardName ? ` · ${boardName}${placement.newBoard ? " board" : ""}` : ""}` : "Ideation session"
    if (!quiet) { $(".vb-goal").classList.remove("lit"); void $(".vb-goal").offsetWidth; $(".vb-goal").classList.add("lit") }
    drawFacts()
    keepDraft()
  }

  /** examples found out in the wild go straight into the brief's References block (12-04, Shane: "get rid of the whole
   *  Tinder swipe thing … it just doesn't translate", "it would just add them to a block in the brief editor"): nothing
   *  rises and nothing waits; each opens there to watch and comment on */
  function showDeck(e) {
    if (!e.items?.length) return
    doc.addRefs(e.items.map(({ id, title, site, url, image, video, embed, aspect, w, h, views, posted, source }) => ({ id, title, site, url, image, ...(video ? { video } : {}), ...(embed ? { embed } : {}), ...(aspect ? { aspect } : {}), ...(w && h ? { w, h } : {}), ...(views != null ? { views } : {}), ...(posted ? { posted } : {}), ...(source ? { source } : {}) })))
  }

  /** one of the workflow's questions, risen over the brief (and said aloud when the voice is on) */
  function question(f, { speak = true } = {}) {
    if (!f) return Promise.resolve(null)
    const q = ask(layer, { question: f.label, options: f.type === "choice" ? f.options : null, value: answers[f.key] ?? "", placeholder: f.hint || "" })
    rise({ kind: "ask", done: q.done, close: q.close, answer: q.answer })
    if (speak && live && !live.muted) { live.stop(); live.say(f.label); live.end() }
    return q.done.then((v) => {
      if (v == null) return null
      answers[f.key] = v
      drawFacts(f.key)
      keepDraft()
      history.push({ role: "user", content: `[Answered "${f.label}": ${v}]` })
      return v
    })
  }

  /* ---------- hearing and typing ---------- */
  function heard(t) {
    // they started talking without choosing: the agent decides from what they say
    dropChoice()
    // what's risen takes its own answers (a yes to a card, a pick said aloud, a question's reply)
    if (overlay?.answer?.(t)) return
    turn(t)
  }
  // the composer: Enter sends, Shift+Enter is a new line, and the box grows with what's typed (to six lines)
  const say = $(".vb-say")
  const fit = () => { say.style.height = "auto"; say.style.height = `${Math.min(say.scrollHeight, 148)}px`; $(".vb-send").disabled = !say.value.trim() }
  say.addEventListener("input", fit)
  // an @ typed at a word's start opens the list of what this can be for, filtered by what follows it; one chosen
  // takes the @word out of what's typed
  const atWord = () => /(^|\s)@([^\s@]{0,40})$/.exec(say.value.slice(0, say.selectionStart ?? say.value.length))
  say.addEventListener("input", () => {
    const m = atWord()
    if (!m) return void (pick.el && pick.onPick && pick.close())
    if (pick.el && pick.onPick) return pick.filter(m[2])
    pick.open($(".vb-bar"), m[2]).then(() => {})
    pick.onPick = () => { const now = atWord(); if (!now) return; const end = say.selectionStart ?? say.value.length, start = end - now[2].length - 1; say.value = say.value.slice(0, start) + say.value.slice(end); say.setSelectionRange(start, start); fit() }
  })
  say.addEventListener("keydown", (e) => {
    if (pick.el && pick.onPick && pick.key(e)) return void e.preventDefault()
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $(".vb-bar").requestSubmit() }
  })
  $(".vb-bar").onsubmit = (e) => {
    e.preventDefault()
    const t = say.value.trim()
    if (!t) return
    say.value = ""
    fit()
    heard(t)
  }
  /* ---------- an ask: make it, pull it, connect it (voice-make.ts), at the price shown, on their tap ---------- */
  function showAsk(a) {
    const c = askCard(layer, a)
    rise({ kind: "ask", done: c.done, close: () => c.close(false), replace: () => c.close(null), answer: c.answer })
    c.done.then(async (yes) => {
      // put away by something else rising (the agent asked and showed in one turn), not by them: nobody said no, so
      // nothing is answered, and it comes back up once what replaced it is done with
      if (yes === null) { const by = overlay; if (by && by.kind !== "ask") by.done.finally(() => setTimeout(() => { if (!overlay && d.isConnected) showAsk(a) }, 0)); return }
      if (a.kind === "connect") {
        if (yes) caption("Sign in on the new tab, then come back", "looking")
        return
      }
      // the run that asked is still waiting on it: the answer resumes it (the API runs it on a yes, and the agent
      // hears a no), once whatever's being said is done
      await idle()
      if (!rehearsing() && a.toolCallId && pending.some((i) => i.toolCallId === a.toolCallId)) return turn(yes ? "" : `[They said no to: ${a.title}]`, { quiet: true, answer: { toolCallId: a.toolCallId, payload: { approved: yes } } })
      if (!yes) {
        answerAsk(a, false)
        return turn(`[They said no to: ${a.title}]`, { quiet: true })
      }
      const r = await answerAsk(a, true)
      // it runs in the background: the badge follows it, and the agent hears it when it lands
      if (r.status === "running") return follow({ id: a.id, kind: a.kind, title: a.title })
      if (r.card) doc.addRefs([r.card])
      turn(`[${r.said ?? "It finished."}]`, { quiet: true })
    })
  }
  async function answerAsk(a, yes) {
    if (rehearsing()) {
      if (yes) return { status: "running" }
      await new Promise((r) => setTimeout(r, still() ? 0 : 900))
      return yes ? { status: "done", said: `Made ${a.title.replace(/^Make\s*/i, "")}: it's in the brief's References.`, card: { ...SAMPLE[3], id: `it-made-${a.id}`, url: `https://example.com/made/${a.id}`, title: "Mood frame", site: "Made in this session" } } : { status: "declined" }
    }
    try {
      const res = await post(`/v1/voicebox/sessions/${session.id}/asks/${a.id}`, { yes })
      const j = await res.json().catch(() => ({}))
      return res.ok ? j : { status: "failed", said: `It didn't run: ${j?.error?.message ?? res.status}` }
    } catch (e) {
      return { status: "failed", said: `It didn't run: ${e.message}` }
    }
  }

  /* ---------- the call's keys: settings and hang up ---------- */
  const prefsEl = $(".vb-prefs")
  const ROWS = [["talk", "Start talking as it opens"], ["music", "Music while it works"], ["chime", "A chime before it answers"], ["captions", "Captions"]]
  function drawPrefs() {
    prefsEl.innerHTML = ROWS.map(([k, label]) => `<label class="vb-pref"><span>${label}</span><input type="checkbox" role="switch" data-k="${k}"${prefs[k] ? " checked" : ""}></label>`).join("")
  }
  function togglePrefs(open = prefsEl.hidden) {
    prefsEl.hidden = !open
    $(".vb-set").setAttribute("aria-expanded", String(open))
    if (open) { drawPrefs(); snd.prime() }
  }
  $(".vb-set").onclick = (e) => { e.stopPropagation(); togglePrefs() }
  prefsEl.addEventListener("click", (e) => e.stopPropagation())
  d.addEventListener("click", () => { if (!prefsEl.hidden) togglePrefs(false) })
  prefsEl.addEventListener("change", (e) => {
    const k = e.target?.dataset?.k
    if (!k) return
    prefs[k] = e.target.checked
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch {}
    snd.set({ music: prefs.music, chime: prefs.chime })
    d.classList.toggle("nocap", !prefs.captions)
  })
  // files from the composer's +, as when dropped on the page (the picker is made on the tap: the page keeps no form)
  $(".vb-add").onclick = () => {
    const f = Object.assign(document.createElement("input"), { type: "file", multiple: true })
    f.onchange = () => { if (f.files?.length) takeIn([...f.files]) }
    f.click()
  }

  $(".vb-orb").onclick = () => {
    if (!live) return startVoice ? startVoice() : $(".vb-say").focus()
    // their own tap: the player's hold on the microphone is theirs to lift, and theirs to put back
    micHeld = false
    live.mute(!live.muted)
    drawMic()
  }

  /* ---------- a reference open to watch: the agent sees it, they comment on it (12-04) ---------- */
  // Shane, 12-04: "we could click into the video. And then if we wanted to, we could comment on the video if it's open
  // and the agent would see that it's open. The one thing we would have to figure out is … mute the mic a bit."
  // What's open, and where in it they are, goes with every turn (state.watching); a typed comment goes as
  // "[On "<title>" (<site>) at m:ss: …]" and is kept on the reference's card in the brief. While it plays with its sound
  // on, the microphone is paused, so the agent doesn't hear the video as them; pausing it, muting it or closing it gives
  // the microphone back. A player whose state can't be read (an Instagram embed) holds the microphone while it's open,
  // and the chip under it gives it back.
  const drawMic = () => {
    if (!live) return
    $(".vb-orb").setAttribute("aria-label", live.muted ? "Unmute" : "Mute")
    $(".vb-core").innerHTML = live.muted ? MICOFF : MIC
    const chip = $(".vb-lbmic")
    if (chip) chip.hidden = !micHeld
  }
  function holdMic(on) {
    if (!live) return
    // held first: the state the mute sets reads it (the composer says why it's paused)
    if (on && !live.muted) { micHeld = true; live.stop(); live.mute(true) }
    else if (!on && micHeld) { micHeld = false; live.mute(false) }
    drawMic()
  }
  /** the player's own address: plays at once, heard, with its controls; YouTube's tells this page its state */
  const playerOf = (embed) => {
    const u = new URL(embed, location.href)
    u.searchParams.set("autoplay", "1")
    u.searchParams.delete("mute")
    u.searchParams.delete("muted")
    u.searchParams.set("controls", "1")
    u.searchParams.set("playsinline", "1")
    if (/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) { u.searchParams.set("enablejsapi", "1"); u.searchParams.set("origin", location.origin) }
    return u.toString()
  }
  function lightbox(x) {
    const box = $(".vb-box")
    const ar = aspectCss(x)
    const at = () => clockOf(watching?.at ?? 0)
    // a playable file first (its time and sound are readable), its platform's player when the file won't play (a
    // TikTok's file link lapses in hours), its picture last
    const frame = x.video ? `<video src="${esc(x.video)}" controls autoplay playsinline></video>` : x.embed ? `<iframe src="${esc(playerOf(x.embed))}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" title="${esc(x.title)}"></iframe>` : `<img src="${esc(x.image)}" alt="${esc(x.title)}" referrerpolicy="no-referrer">`
    box.innerHTML = `<div class="vb-lb"${ar ? ` style="aspect-ratio:${ar}"` : ""}>${frame}</div>
      <p>${esc(x.title)}${x.url ? ` · <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.site || "Open")}</a>` : ""}</p>
      ${x.video || x.embed ? `<form class="vb-lbsay"><input type="text" placeholder="Comment at 0:00…" aria-label="Comment on this" autocomplete="off" maxlength="600"><button type="button" class="vb-lbmic" hidden>Mic paused while it plays · talk</button></form>` : ""}
      <button type="button" class="vb-lbx" aria-label="Close">${CLOSE}</button>`
    box.hidden = false
    watching = { id: x.id ?? "", title: x.title ?? "", site: x.site ?? "", url: x.url ?? "", at: 0, playing: false }
    const input = box.querySelector(".vb-lbsay input")
    const tick = (sec, playing) => {
      if (!watching) return
      if (Number.isFinite(sec)) watching.at = sec
      if (playing != null) watching.playing = playing
      if (input) input.placeholder = `Comment at ${at()}…`
    }
    let off = () => {}
    const wire = (media) => {
      if (media.tagName === "VIDEO") {
        const v = media
        const heard = () => !v.paused && !v.ended && !v.muted && v.volume > 0
        const sync = () => { tick(v.currentTime, !v.paused && !v.ended); holdMic(heard()) }
        for (const k of ["play", "playing", "pause", "ended", "volumechange", "seeked"]) v.addEventListener(k, sync)
        v.addEventListener("timeupdate", () => tick(v.currentTime))
        // the file won't play (a lapsed link): its platform's player in its place
        v.addEventListener("error", () => {
          if (!x.embed || !box.contains(v)) return
          const f = Object.assign(document.createElement("iframe"), { src: playerOf(x.embed), title: x.title ?? "", allow: "autoplay; encrypted-media; picture-in-picture; fullscreen" })
          v.replaceWith(f)
          holdMic(false)
          wire(f)
        }, { once: true })
        return
      }
      if (media.tagName !== "IFRAME") return
      const f = media
      const yt = /youtube\.com/.test(f.src), tt = /tiktok\.com/.test(f.src)
      // a player that can't say whether it's playing holds the microphone while it's open
      if (!yt && !tt) return holdMic(true)
      const listen = () => { if (yt) f.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: "vb", channel: "widget" }), "*") }
      f.addEventListener("load", listen)
      const onMsg = (e) => {
        if (e.source !== f.contentWindow) return
        let d = e.data
        if (typeof d === "string") { try { d = JSON.parse(d) } catch { return } }
        if (!d || typeof d !== "object") return
        if (yt && (d.event === "infoDelivery" || d.event === "onStateChange")) {
          const info = d.event === "onStateChange" ? { playerState: d.info } : d.info ?? {}
          if (typeof info.currentTime === "number") tick(info.currentTime)
          if (typeof info.playerState === "number") { const playing = info.playerState === 1; tick(NaN, playing); holdMic(playing && !info.muted) }
          else if (typeof info.muted === "boolean" && watching?.playing) holdMic(!info.muted)
        } else if (tt && d["x-tiktok-player"]) {
          if (d.type === "onCurrentTime" && d.value && typeof d.value.currentTime === "number") tick(d.value.currentTime)
          if (d.type === "onStateChange") { const playing = d.value === 1; tick(NaN, playing); holdMic(playing) }
          if (d.type === "onMute" && watching?.playing) holdMic(!d.value)
        }
      }
      addEventListener("message", onMsg)
      const was = off
      off = () => { was(); removeEventListener("message", onMsg) }
    }
    const media = box.querySelector(".vb-lb video, .vb-lb iframe")
    if (media) wire(media)
    box.querySelector(".vb-lbmic")?.addEventListener("click", () => holdMic(false))
    box.querySelector(".vb-lbsay")?.addEventListener("submit", (e) => {
      e.preventDefault()
      const t = input.value.trim()
      if (!t || !watching) return
      input.value = ""
      const when = watching.at
      if (watching.id) doc.noteRef(watching.id, { at: when, text: t })
      turn(`[On "${watching.title}"${watching.site ? ` (${watching.site})` : ""} at ${clockOf(when)}: ${t}]`)
    })
    const shut = () => {
      off()
      box.querySelectorAll("video").forEach((v) => v.pause())
      box.hidden = true
      box.innerHTML = ""
      watching = null
      holdMic(false)
    }
    box.shut = shut
    box.querySelector(".vb-lbx").onclick = shut
    box.onclick = (e) => { if (e.target === box) shut() }
    ;(input ?? box.querySelector(".vb-lbx")).focus()
  }

  /* ---------- in and out ---------- */
  return new Promise((resolve) => {
    let closed = false
    let onPop = () => {}
    function close(result) {
      if (closed) return
      closed = true
      removeEventListener("popstate", onPop)
      // left by its own Back, by Submit or by Escape: its step in the history goes with it (not when another session
      // is about to open in its place, nor when the browser's Back has already taken it)
      if (typeof result !== "function" && window.history.state?.vb) window.history.back()
      clearTimeout(saveT)
      running?.abort()
      overlay?.replace ? overlay.replace() : overlay?.close()
      live?.close()
      chat?.close()
      light.close()
      snd.close()
      jobs.close()
      stopDrop()
      reading?.cancel()
      if (session && !rehearsing()) post(`/v1/voicebox/sessions/${session.id}/end`, { heard_seconds: heardNow() }).catch(() => {})
      outline.dispose()
      doc.destroy()
      d.close()
      d.remove()
      // a past session picked: the composer opens on it, and what it submits is what this one gives back
      resolve(typeof result === "function" ? result() : result)
    }
    const leave = () => {
      const kept = worth()
      if (session) keepDraftNow({ status: "left" })
      close(null)
      if (kept) toast("Saved. Find it again in the sidebar")
    }
    $(".vb-exit").onclick = leave
    // the page is a step in the browser's history: Back leaves it for the dashboard under it, as its own Back does.
    // (One entry however many sessions are picked from the sidebar: a picked one opens on the entry already there.)
    if (!window.history.state?.vb) window.history.pushState({ ...(window.history.state ?? {}), vb: true }, "") // `history` here is what was said
    onPop = () => { if (!closed) leave() }
    addEventListener("popstate", onPop)
    $(".vb-talk").onclick = () => showTalk()
    /** every brief and session by its title, newest first, in a sidebar that folds away (kept as it was left; open
     *  the first time on a wide window). One picked opens here, this one saved as it was. */
    const side = $(".vb-side")
    let sessions = []
    // a drawer over the stage's list since the stage (12-02): closed until asked for, and shut by a tap anywhere else
    const sideOpen = () => false
    function showSide(on) {
      side.hidden = !on
      d.classList.toggle("side", on)
      $(".vb-past").setAttribute("aria-expanded", String(on))
      if (on) listSide()
    }
    // what a row holds, drawn before its title: a brief, a deck, a conversation (nothing yet: only words said)
    const HOLD = { brief: [DOC, "Brief"], deck: [DECK, "Deck"], chat: [TALK, "Conversation"] }
    let listing = 0
    async function listSide() {
      const q = side.querySelector(".vb-find").value.trim(), mine = ++listing
      const got = rehearsing() ? rehearsalPast.list(q) : ((await api(`/v1/voicebox/sessions${q ? `?q=${encodeURIComponent(q)}` : ""}`).catch(() => null))?.data ?? sessions)
      if (mine !== listing) return // a later search has been asked since
      sessions = got
      const here = session?.id
      // this one's title as it reads now (its saved one is a moment behind)
      side.querySelector(".vb-list").innerHTML = sessions.length
        ? sessions.map((s, i) => {
            const holds = s.holds ?? (s.kind === "chat" ? ["chat"] : [])
            const name = (s.id === here ? titleText() : "") || s.title || (s.kind === "chat" ? "Untitled conversation" : "Untitled brief")
            return `<li><button type="button" data-i="${i}"${s.id === here ? ' aria-current="true"' : ""} title="${esc([holds.map((h) => HOLD[h][1]).join(" and "), s.goal, STATUS_WORD[s.status], ago(s.last_at)].filter(Boolean).join(" · "))}"><span class="vb-holds">${holds.map((h) => HOLD[h][0]).join("")}</span><span class="vb-row"><b>${esc(name)}</b>${s.found ? `<small>${esc(s.found)}</small>` : ""}</span></button>${s.id === here ? "" : `<button type="button" class="vb-rm" data-rm="${i}" aria-label="Remove ${esc(name)}" title="Remove">${CLOSE}</button>`}</li>`
          }).join("")
        : `<li class="vb-none">${q ? "Nothing with those words." : "Nothing yet. Briefs you start are kept here."}</li>`
      side.querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => pick(sessions[Number(b.dataset.i)], b)))
      // a row's remove asks once more in its place (the second press removes it), and lets go when left
      side.querySelectorAll("[data-rm]").forEach((b) => {
        b.onclick = async () => {
          const s = sessions[Number(b.dataset.rm)]
          if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Remove?"; return }
          b.disabled = true
          if (rehearsing()) rehearsalPast.remove(s.id)
          else if (!(await api(`/v1/voicebox/sessions/${s.id}`, { method: "DELETE" }).catch(() => null))) { b.disabled = false; return }
          sessions = sessions.filter((x) => x.id !== s.id)
          listSide()
        }
        b.onblur = b.onmouseleave = () => { if (b.classList.contains("sure") && !b.disabled) { b.classList.remove("sure"); b.innerHTML = CLOSE } }
      })
    }
    let findT = 0
    side.querySelector(".vb-find").oninput = () => { clearTimeout(findT); findT = setTimeout(listSide, 180) }
    side.querySelector(".vb-find").onkeydown = (e) => { if (e.key === "Escape" && e.target.value) { e.stopPropagation(); e.preventDefault(); e.target.value = ""; listSide() } }
    listSaved = () => { if (!side.hidden) listSide() }
    async function pick(s, b) {
      if (s.id === session?.id) return
      b.disabled = true
      try {
        const got = rehearsing() ? rehearsalPast.get(s.id) : await api(`/v1/voicebox/sessions/${s.id}`)
        const wf = got?.workflow && resolveWorkflow ? await resolveWorkflow(got.workflow).catch(() => null) : null
        if (session && worth()) await keepDraftNow({ status: "left" })
        close(() => openVoicebox({ board: wf, prefill: "", keep, resolveWorkflow, past: { id: s.id, workflow: wf?.id ?? null, snapshot: got?.snapshot ?? null } }))
      } catch (e) {
        b.disabled = false
        toast(`Couldn't open it: ${e.message}`)
      }
    }
    $(".vb-past").onclick = () => showSide(side.hidden)
    d.addEventListener("pointerdown", (e) => { if (!side.hidden && !side.contains(e.target) && !$(".vb-past").contains(e.target)) showSide(false) })
    // a conversation picked up again: its turns as the API has them (still running, it's watched)
    if (draft?.chat || draft?.turns) { openChat(); chat.load(draft.turns ?? null).then(() => drawWork()).catch((e) => caption(`The agent's work couldn't be read: ${e.message}`, "err")) }
    $(".vb-new").onclick = async () => {
      if (session && worth()) await keepDraftNow({ status: "left" })
      close(() => openVoicebox({ board: null, prefill: "", keep, resolveWorkflow }))
    }
    showSide(sideOpen())
    /** what's been said, to read back: theirs and the agent's, and what they picked */
    const scriptEl = $(".vb-script")
    function drawTalk() {
      if (scriptEl.hidden) return
      const ls = history.flatMap((m) => {
        const t = String(m.content ?? "").trim()
        if (!t || m.role === "tool") return []
        if (m.role === "assistant") return [{ who: "agent", t }]
        if (/^\[They /.test(t)) return []
        const note = /^\[(.*)\]$/s.exec(t)
        return note ? [{ who: "note", t: note[1] }] : [{ who: "you", t }]
      })
      const ol = scriptEl.querySelector(".vb-lines")
      ol.innerHTML = ls.map((l) => `<li data-who="${l.who}"><small>${l.who === "you" ? "You" : l.who === "agent" ? esc(brainName()) : "Note"}</small>${esc(l.t)}</li>`).join("")
      ol.hidden = !ls.length
      scriptEl.querySelector(".vb-none").hidden = !!ls.length
      ol.scrollTop = ol.scrollHeight
    }
    function showTalk(on = scriptEl.hidden) {
      scriptEl.hidden = !on
      d.classList.toggle("script", on)
      $(".vb-talk").setAttribute("aria-expanded", String(on))
      drawTalk()
    }
    talkDrawn = drawTalk
    talkShown = showTalk
    scriptEl.querySelector(".vb-script-x").onclick = () => { talkClosed = true; showTalk(false); $(".vb-talk").focus() }
    cap.title = "The whole conversation"
    cap.onclick = () => showTalk(true)
    /** a card in the middle of the screen, like the agent's, with a title and a close */
    function panel(name, html) {
      const el = document.createElement("div")
      el.className = "ch vb-panel"
      el.setAttribute("role", "dialog")
      el.setAttribute("aria-label", name)
      el.innerHTML = `<div class="ch-q"><b>${esc(name)}</b><button type="button" class="ch-x" aria-label="Close">${CLOSE}</button></div>${html}`
      layer.append(el)
      let res
      const done = new Promise((r) => (res = r))
      const shut = () => { if (!el.isConnected || el.classList.contains("out")) return; el.classList.add("out"); setTimeout(() => el.remove(), still() ? 0 : 200); res() }
      el.querySelector(".ch-x").onclick = shut
      return { el, done, close: shut }
    }
    d.addEventListener("cancel", (e) => {
      e.preventDefault()
      if (!$(".vb-box").hidden) { $(".vb-box").shut ? $(".vb-box").shut() : ($(".vb-box").hidden = true); return }
      if (!$(".vb-script").hidden && $(".vb-script").contains(document.activeElement)) return $(".vb-script-x").click()
      if (overlay) return overlay.close()
      if (designer) return designer.shut()
      $(".vb-exit").click()
    })
    const submit = $(".vb-submit")
    drawCta()
    submit.onclick = async () => {
      const deck = making === "deck" && doc.slides().length > 0
      const body = doc.markdown().trim()
      if (!body) return caption(making === "deck" ? "The deck is empty. Talk it through, or add a slide" : "The brief is empty. Talk it through, or write in it")
      // the step the agent named: a file to their computer, or an ask for the workspace's agent (a block in the page)
      if (cta?.action === "download") {
        submit.disabled = true
        try {
          if (deck) {
            const { downloadDeck } = await import("/vendor/deck/designer.js")
            await downloadDeck({ title: titleText() || "Deck", slides: cleanSlides(doc.slides()), theme: doc.theme(), refs: () => doc.refs(), picture: (u) => fetch(`${BASE}/v1/voicebox/picture?url=${encodeURIComponent(u)}`, { credentials: LOCAL ? "same-origin" : "include", headers: headers() }).then((r) => (r.ok ? r.blob() : null), () => null) })
          } else {
            const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([`# ${titleText() || "Brief"}\n\n${body}\n`], { type: "text/markdown" })), download: `${(titleText() || "brief").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "brief"}.md` })
            d.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
          }
          caption(deck ? "Downloaded as a PowerPoint file" : "Downloaded")
        } catch (e) { caption(`It couldn't be downloaded: ${e.message}`, "err") }
        submit.disabled = false
        return
      }
      if (cta?.action === "ask_agent") { askChat(cta.request); return }
      // a deck goes in as the project's brief: what to make of it said first, then every slide in order
      const md = deck ? `Make this pitch deck: ${doc.slides().length} slides, in this order, one slide each, with each slide's notes as its speaker notes. The slides are also attached as data (deck.json).\n\n${body}` : body
      // an ideation session its agent hasn't placed yet: it decides now, then it goes
      if (open && !placement && session) await turn("[They pressed Submit. Place it now with place, and say where it's going in a few words.]", { quiet: true })
      // no goal yet: the agent writes it from what's agreed, so the project starts held to something (11-29)
      if (!goal && session) await turn("[They pressed Create project. Set brief.ts's goal now with set_goal from what's agreed, and say what it delivers in a line.]", { quiet: true })
      // what the workflow still needs is asked, one question at a time, then it goes
      for (const f of missing()) if ((await question(f)) == null) return
      submit.disabled = true
      submit.textContent = "Starting…"
      try {
        const name = (titleText() || "brief").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "brief"
        // brief.ts with the goal the session set, and the document beside it as brief.md (what its quoted lines quote):
        // the project's folder starts from them (computer.ts prepare)
        const files = [[`${name}.brief.ts`, doc.briefTs(titleText(), goal)], [`${name}.brief.md`, `# ${titleText() || "Brief"}\n\n${body}\n`], [`${name}.script.ts`, doc.scriptTs(titleText())], ...(deck ? [[`${name}.deck.json`, doc.deckJson(titleText())]] : [])].filter(([, t]) => t)
        // a rehearsal uploads nothing: what it would have, for its checks (scripts/ideate-check/drive.mjs)
        if (rehearsing()) window.__vbFiles = Object.fromEntries(files)
        const attachments = rehearsing() ? [] : await Promise.all(files.map(([n, t]) => upload(n, t, keep?.library ?? null, /\.deck\.json$/.test(n) ? keep?.folders?.deck : keep?.folders?.brief)))
        const values = Object.fromEntries(Object.entries(answers).filter(([k, v]) => String(v ?? "").trim() && asked.some((f) => f.key === k)))
        values[target ?? "brief"] = md
        // a project they tagged, and no workflow of theirs: it follows that project, wherever the agent placed it
        // (the live model put a tagged session on a workflow it made up, and the tag did nothing)
        const follows = !!rel.project && !rel.workflow && !board
        await keepDraftNow()
        close({ values, attachments, signoff, title: titleText(), markdown: md, files: files.map(([n]) => n), making: making ?? "brief", ...(follows ? { placement: null, placedOn: null } : { placement, placedOn }), project: rel.project, workflow: board?.id ?? null, workflowName: board?.name ?? null, clear: (project) => keepDraftNow({ status: "submitted", ...(project ? { project } : {}) }) })
      } catch (e) {
        submit.disabled = false
        submit.textContent = cta?.label ?? CTA.create_project
        caption(`Couldn't start it: ${e.message}`, "err")
      }
    }

    // an ideation session picked up from its draft: where its agent had placed it
    if (open && draft?.placement) place({ workflow: draft.placement.workflow, new_workflow: draft.placement.newWorkflow, client: draft.placement.client, board: draft.placement.board, new_board: draft.placement.newBoard, why: draft.placement.why }, { quiet: true })
    // the session, the voice, and the agent's first words
    const opening = past ? "[They picked this session up again from Past sessions]" : `[They started an ideation session${prefill ? `, saying: ${prefill}` : ""}]`
    ;(async () => {
      if (rehearsing()) {
        session = { id: past?.id ?? `vb-r${Date.now().toString(16)}` }
        if (unsaved) keepDraft()
        listSaved()
        setState("typing")
        // rehearsal has no voice: the microphone starts its scripted agent's first words
        startVoice = () => { startVoice = null; turn(opening, { quiet: true }) }
        if (prefill) turn(prefill)
        return
      }
      try {
        session = past
          ? await api(`/v1/voicebox/sessions/${past.id}/resume`, { method: "POST", body: "{}" })
          : await api("/v1/voicebox/sessions", { method: "POST", body: JSON.stringify({ trigger: board?.id ?? null }) })
        if (unsaved) keepDraft()
        listSaved()
      } catch (e) {
        setState("error")
        // no agent to put the button up: it's there, for what's written by hand
        cta ??= ctaOf({ action: "create_project" }); drawCta()
        caption(e.code === "unavailable" ? "Ideation isn't set up here yet. Write the brief, then Create project" : `The session couldn't start: ${e.message}`, "err")
        return
      }
      // the page opens on its composer: nothing is heard or said until the microphone is tapped. The agent speaks
      // first only when the voice starts a session nobody has typed in yet
      setState("typing")
      let starting = false
      showMinutes(session.minutes)
      startVoice = async () => {
        if (live || starting) return
        starting = true
        // the voice is asked for now, against the month's minutes: refused, the note says what it takes
        let config
        try {
          config = await api(`/v1/voicebox/sessions/${session.id}/token`, { method: "POST", body: "{}" })
        } catch (e) {
          starting = false
          if (e.code === "plan_required" || e.code === "voice_spent") return planNote(e.code)
          return caption(`The voice couldn't start: ${e.message}`, "err")
        }
        if (config.minutes) minutes = config.minutes
        $(".vb-plan").hidden = true
        const v = openVoice({
          config,
          onTurn: heard,
          onHearing: (t) => { if (t) caption(t, "hearing") },
          onBargeIn: () => { running?.abort(); running = null; if (reading) { reading.cancel(); reading = null }; caption(heardWords || "…", "cut"); heardWords = "" },
          onState: (st) => { reading?.state(st); if (!(st === "listening" && running)) setState(st) },
          onSpoken: (w) => { reading?.spoken(); heardWords = heardWords ? `${heardWords} ${w}` : w; caption(heardWords) },
          onLevel: (mic, out) => { d.style.setProperty("--mic", mic.toFixed(2)); d.style.setProperty("--out", out.toFixed(2)); light.level(mic, out) },
          refresh: async () => await api(`/v1/voicebox/sessions/${session.id}/token`, { method: "POST", body: "{}" }),
        })
        live = v
        try {
          await v.start()
          $(".vb-core").innerHTML = MIC
          $(".vb-orb").setAttribute("aria-label", "Mute")
        } catch (e) {
          // no microphone: still spoken to, typed back
          v.mute(true)
          $(".vb-core").innerHTML = MICOFF
          setState("muted")
          caption(e.message, "err")
        }
        starting = false
        if (!history.length) turn(opening, { quiet: true })
      }
      // voice first (12-02, Shane: "focus on it being this voice-assisted format"): with minutes on the plan, it opens
      // listening; without, it opens typed and the microphone says what it takes
      if (prefill) turn(prefill)
      else if (prefs.talk && (session.minutes?.unlimited || session.minutes?.left > 0)) startVoice()
    })()
  })

  /* ---------- rehearsal: a scripted agent, for trying the composer with nothing set up ---------- */
  async function* rehearse(said) {
    const wait = (ms) => new Promise((r) => setTimeout(r, still() ? 0 : ms))
    const words = async function* (s) { for (const w of s.split(/(?<= )/)) { await wait(30); yield { type: "say", text: w } } }
    const n = history.filter((m) => m.role === "user" && !/^\[(Answered|They chose)/.test(m.content)).length
    const done = (text) => ({ type: "done", append: [{ role: "user", content: said }, { role: "assistant", content: text }], usage: {} })
    const mine = !/^\[/.test(said) || /^\[They started an ideation session, saying: /.test(said)
    const pitch = /\b(decks?|pitch(ing)?|slides?|presentation|proposal)\b/i.test(said)
    // Submit on a session nobody placed: it's placed now
    if (/^\[They pressed Submit/.test(said)) {
      const t = making === "deck" ? "It's going to a new workflow for pitch decks." : "It's going to a new workflow for game ads."
      yield { type: "act", id: "r-pl", name: "place", args: making === "deck" ? { new_workflow: "Pitch decks", why: "a pitch, and there's no workflow for those yet" } : { new_workflow: "Mobile game ads", why: "a game ad, and there's no workflow for those yet" } }
      yield* words(t)
      yield done(t)
      return
    }
    // the choice they tapped as it opened
    if (/^\[They chose to make a /.test(said)) {
      const t = /pitch deck/.test(said) ? "A deck it is. Who's in the room, and what do you want them to say yes to?" : "A brief it is. What's the story?"
      yield* words(t)
      yield done(t)
      return
    }
    // thinking where they can see it (the API's voice-think.ts): the angles on a map, a few at a time, and on with the
    // conversation; the map as the API would hand it back, the new thoughts beside it
    if (mine && /\b(think it through|what are you thinking|the angles?)\b/i.test(said)) {
      const first = !thinking.thoughts.some((x) => x.id === "gull-pov")
      const added = first
        ? [{ id: "gull-pov", label: "The gull owns the castle", kind: "idea", note: "every ad from the bird's side" }, { id: "kids", label: "Players who quit at level 3", kind: "audience" }, { id: "deadpan", label: "Deadpan vs. the game's chaos", kind: "tension" }, { id: "sound", label: "Does the gull make a sound?", kind: "question" }]
        : [{ id: "six-ads", label: "Six ads, one bird", kind: "idea" }, { id: "budget", label: "Two shoot days", kind: "constraint" }]
      const links = first
        ? [{ from: "gull-pov", to: "kids", why: "answers" }, { from: "deadpan", to: "gull-pov", why: "against" }, { from: "gull-pov", to: "sound", why: "needs" }]
        : [{ from: "six-ads", to: "gull-pov", why: "from" }, { from: "six-ads", to: "budget", why: "needs" }]
      const map = { thoughts: [...thinking.thoughts.filter((x) => !added.some((a) => a.id === x.id)), ...added], links: [...thinking.links, ...links] }
      yield { type: "act", id: `r-t${n}`, name: "think", args: { thinking: map, added } }
      const t = first ? "The strongest thread so far is the gull owning the castle. Who's it really for: players who quit early?" : "Six ads, one bird. Two shoot days is tight, but it holds."
      yield* words(t)
      yield done(t)
      return
    }
    // the stage (the API's voice-views.ts): asked to see the place, a rough cut or the feel, it's put up and made
    const view = /\b(3d|scene|environment|the place|world)\b/i.test(said) ? "scene" : /\b(rough cut|animatic|cut it|play it)\b/i.test(said) ? "cut" : /\b(mood ?board|the feel|vibe)\b/i.test(said) ? "board" : null
    if (mine && view) {
      const t = { scene: "Let me block out the place.", cut: "Here's a rough cut of it.", board: "Here's the feel of it." }[view]
      yield* words(t)
      yield { type: "act", id: `r-v${n}`, name: "open_view", args: { kind: view, ask: said, title: "" } }
      yield done(t)
      return
    }
    if (/^\[On the stage now: /.test(said)) {
      // the scripted agent says what its check found, as the real one is told to
      const fixed = /Found and fixed: (.*?)\.(?:\s|$)/.exec(said)?.[1], left = /Still off after the fix: (.*?)\.(?:\s|$)/.exec(said)?.[1]
      const t = left ? `There it is, but one thing's still off: ${left}. Want me to fix it?` : fixed ? `There it is. I checked it against what you asked and caught one thing: ${fixed}, so I fixed that. Want it later in the day, or closer in?` : /Nothing was off/.test(said) ? "There it is, checked against what you asked. Want it later in the day, or closer in?" : "There it is, though I haven't checked it yet. Let's look at it together."
      yield* words(t)
      yield done(t)
      return
    }
    // a pitch deck (the API's voice-slides.ts): chosen by the agent from what they say, built, revised, switched
    if (mine && (making === "deck" || pitch)) {
      const deck = cleanSlides(doc.slides())
      const act = (id, name, slides, lit = [], more = {}) => ({ type: "act", id, name, args: { slides, lit, ...more } })
      let t
      if (making !== "deck") {
        // nothing chosen, or a brief so far: it's a deck now, said in a word
        t = "I'll build this as a deck. Here's the outline, six slides."
        yield* words(t)
        yield { type: "act", id: "r-m", name: "set_making", args: { making: "deck", why: "a pitch to present" } }
        const made = cleanSlides(SAMPLE_DECK)
        yield act("r-d1", "write_deck", made, made.map((s) => s.id), { title: "The gull takes the castle" })
      } else if (/\bbrief\b/i.test(said)) {
        t = "A brief it is. I've written it from the deck."
        yield* words(t)
        yield { type: "act", id: "r-m2", name: "set_making", args: { making: "brief" } }
        yield { type: "act", id: "r-m3", name: "write_section", args: { heading: "Logline", markdown: "One deadpan gull takes over the castle, in every ad." } }
      } else if (!deck.length) {
        t = "Here's the outline, six slides. It opens on the bird and ends on the ask."
        yield* words(t)
        const made = cleanSlides(SAMPLE_DECK)
        yield act("r-d1", "write_deck", made, made.map((s) => s.id), { title: "The gull takes the castle" })
      } else if (/\bon brand\b|\bbrand(ed)?\b|\bdesign (the )?(cover|first)/i.test(said)) {
        // their brand: the deck's look from the kit, and the cover laid out by hand
        t = "It's in their brand now, and I've designed the cover."
        yield* words(t)
        const look = { name: "Castle Crashers", bg: "#0b3d5c", ink: "#ffffff", soft: "#b9cbd8", accent: "#f2b01e", onAccent: "#111113", line: "#1f5677", head: "Bricolage Grotesque", body: "DM Sans", logo: "", colors: ["#0b3d5c", "#f2b01e", "#e4572e"] }
        const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(look)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
        yield { type: "act", id: "r-l1", name: "set_look", args: { theme: `look~${b64}` } }
        const cover = { ...deck[0], design: { bg: "bg", els: [
          { type: "box", x: 0, y: 0, w: 760, h: 1080, fill: "accent" },
          { type: "text", x: 120, y: 120, w: 520, h: 60, text: "Spring 2027", font: "body", size: 32, weight: 600, upper: true, tracking: 0.14, color: "onAccent" },
          { type: "text", x: 880, y: 300, w: 920, h: 420, text: deck[0].title, font: "head", size: 150, weight: 800, valign: "bottom", color: "ink" },
          { type: "line", x: 880, y: 770, w: 240, h: 0, color: "accent", strokeWidth: 10 },
          { type: "text", x: 880, y: 820, w: 900, h: 120, text: deck[0].body || "A pitch", font: "body", size: 44, color: "soft" },
        ] } }
        delete cover.layout
        yield act("r-d5", "design_slide", [cover, ...deck.slice(1)], [cover.id])
      } else if (/\b(download|powerpoint|pptx)\b/i.test(said)) {
        // the next step they asked for, as the page's button
        t = "There's a Download deck button, top right."
        yield* words(t)
        yield { type: "act", id: "r-c1", name: "ready", args: { summary: "The deck as a PowerPoint file", label: "Download deck", action: "download" } }
      } else if (/\b(send|client|share)\b/i.test(said)) {
        t = "I've put a Send to client button up, top right."
        yield* words(t)
        yield { type: "act", id: "r-c2", name: "ready", args: { summary: "The workspace's agent sends the deck to the client", label: "Send to client", action: "ask_agent", request: "Send the deck The gull takes the castle to the client's contact for review." } }
      } else if (/\b(move|reorder|earlier|first|up front)\b/i.test(said)) {
        t = "The ask leads now, right after the title."
        yield* words(t)
        const last = deck.at(-1)
        yield act("r-d2", "move_slide", [deck[0], last, ...deck.slice(1, -1)], [last.id])
      } else if (/\b(remove|cut|drop|lose)\b/i.test(said)) {
        t = "Gone. The insight says it on its own."
        yield* words(t)
        const gone = deck.find((s) => s.kind === "problem") ?? deck.find((s) => s.kind === "insight") ?? deck.at(-1)
        yield act("r-d3", "remove_slide", deck.filter((s) => s !== gone))
      } else if (/\b(add|budget)\b/i.test(said)) {
        t = "Added a budget slide before the ask."
        yield* words(t)
        const slide = cleanSlides([{ kind: "budget", title: "Sixty thousand, all in", body: "- Production: 45k\n- Media tests: 15k", notes: "Hold the number until they ask." }])[0]
        const at = Math.max(0, deck.findIndex((s) => s.kind === "ask"))
        yield act("r-d4", "add_slide", [...deck.slice(0, at), slide, ...deck.slice(at)], [slide.id])
      } else {
        // a picture from the workspace on the proof slide, and it's ready
        t = "I've tightened the proof and put our seagull spot on it. I think the deck is ready when you are."
        yield* words(t)
        yield { type: "looking", id: "r-d5a", name: "search_workspace", args: { query: "seagull ads" } }
        await wait(200)
        yield { type: "looked", id: "r-d5a", name: "search_workspace", note: "Searched for seagull ads" }
        yield { type: "act", id: "r-d5b", name: "add_reference", args: { card: { ...SAMPLE[1], id: "it-rehearsal", url: "https://example.invalid/library/seagull-castle", title: "Seagull castle ad (2025)", site: "Library · our spot" } } }
        const proof = deck.find((s) => s.kind === "proof") ?? deck[0]
        yield act("r-d5", "rewrite_slide", deck.map((s) => (s === proof ? { ...s, body: "Our seagull spot: 2.1M views, twice the category's watch time.", ref: "it-rehearsal" } : s)), [proof.id])
        yield { type: "act", id: "r-d6", name: "ready", args: { summary: "A six slide pitch: the gull takes the castle", label: "Create project", action: "create_project" } }
      }
      yield done(t)
      return
    }
    // a note from the composer in a deck's session (picked up again, something put away): a word, and the deck is left alone
    if (making === "deck" && !mine && !/^\[(Picked|Swiped|Answered)/.test(said)) {
      const t = /picked this session up/.test(said) ? "Here's the deck where we left it. What should change?" : "Okay."
      yield* words(t)
      yield done(t)
      return
    }
    // they said what it is without choosing, and it isn't a pitch: a brief, settled as the API settles it
    if (mine && !making) yield { type: "act", id: "r-mb", name: "set_making", args: { making: "brief" } }
    // what came of an ask: a word on it, and nothing more
    if (/^\[(Made|They said no|It didn't|What |Done in the background|A background task)/.test(said)) {
      const t = /^\[(Made|Done in the background: Made)/.test(said) ? "There it is, in the References. Does that feel like the world?" : /^\[Done in the background/.test(said) ? "Their castle-crash clip is the big one. Open it in your references to see what's working for them." : "No problem, we'll keep going without it."
      yield* words(t)
      yield done(t)
      return
    }
    // preproduction, asked for by name (vbtest drive.mjs): what was dropped in, concepts, the script and its read
    if (/^\[(They dropped in|Picked concept|Read aloud)/.test(said)) {
      const t = /^\[They dropped in/.test(said) ? "Got it, I'll watch that in the background." : /^\[Picked concept/.test(said) ? "Good pick. I've written it in." : "That's the timing. It fits."
      if (/^\[They dropped in/.test(said)) yield { type: "act", id: "r-w", name: "task", args: { task: { id: `ask-watch-${Date.now().toString(16)}`, kind: "watch", title: "Watching a file" } } }
      if (/^\[Picked concept/.test(said)) yield { type: "act", id: "r-c2", name: "write_section", args: { heading: "Concept", markdown: said.replace(/^\[Picked concept: |\]$/g, "") } }
      yield* words(t)
      yield done(t)
      return
    }
    // a show composed from blocks (vbblocks.js): what it costs, and two things to answer
    if (/^\[Answered "Budget"/.test(said)) {
      const t = "Thirty seconds it is. I've put the budget in the brief."
      yield* words(t)
      yield done(t)
      return
    }
    if (/^(please )?(find|list|rename|move|send|check|set up|organi[sz]e|clean up|who|how many)\b/i.test(said) && !/^\[/.test(said)) {
      const t = "On it."
      yield* words(t)
      yield { type: "act", id: `r-h${Date.now().toString(36)}`, name: "hand_off", args: { request: said, title: said.split(/\s+/).slice(0, 5).join(" ") } }
      yield done(t)
      return
    }
    if (/\b(budget|cost|blocks?)\b/i.test(said) && !/^\[/.test(said)) {
      const t = "Here's roughly what it costs. How long should it run?"
      yield* words(t)
      yield { type: "act", id: "r-b", name: "show", args: { title: "Budget", note: "A first pass, before quotes", keep: "Budget", markdown: "- **Shoot**: $4,000\n- **Edit**: $2,000\n- **Sound**: $800", submit: "Use these", blocks: [
        { type: "stats", items: [{ label: "Total", value: "$6,800" }, { label: "Days", value: "9" }, { label: "Cutdowns", value: "2" }] },
        { type: "table", columns: ["Item", "Cost"], rows: [["Shoot", "$4,000"], ["Edit", "$2,000"], ["Sound", "$800"]] },
        { type: "chart", kind: "bar", labels: ["Shoot", "Edit", "Sound"], series: [{ name: "Cost", values: [4000, 2000, 800] }], unit: "" },
        { type: "timeline", items: [{ at: "Week 1", label: "Boards and casting" }, { at: "Week 2", label: "Shoot", note: "Two days on the rock" }, { at: "Week 3", label: "Edit and sound" }] },
        { type: "palette", id: "look", label: "Which colour leads?", pick: "one", colors: [{ hex: "#1f3a5f", name: "Sea" }, { hex: "#e8dcc4", name: "Sand" }, { hex: "#c2452d", name: "Lamp" }] },
        { type: "slider", id: "length", label: "How long?", min: 6, max: 60, step: 1, value: 30, unit: "s" },
        { type: "choice", id: "platform", label: "Where first?", options: ["TikTok", "Reels", "Shorts"] },
      ] } }
      yield done(t)
      return
    }
    if (/\bconcepts?\b/i.test(said) && !/^\[/.test(said)) {
      const t = "Three ways it could go. Pick one."
      yield* words(t)
      yield { type: "act", id: "r-c", name: "concepts", args: { question: "Which way?", concepts: [{ title: "The landlord", idea: "The gull acts like it owns the lighthouse.", look: "Flat daylight, deadpan", hook: "The gull slams a door" }, { title: "Odd couple", idea: "Keeper and gull become friends.", look: "Warm dusk" }, { title: "Heist", idea: "The gull steals the keeper's lunch, every day.", hook: "A sandwich vanishes" }] } }
      yield done(t)
      return
    }
    if (/\bscript\b/i.test(said) && !/^\[/.test(said)) {
      const t = "Here's the script. Here's how it sounds."
      yield* words(t)
      yield { type: "act", id: "r-s", name: "script", args: { title: "Keeper and gull", seconds: 30, lines: [{ who: "VO", says: "He wanted quiet. He got a gull.", visual: "the keeper, the rock" }, { who: "VO", says: "Play free tonight.", visual: "end card" }] } }
      yield { type: "act", id: "r-s2", name: "read_script", args: {} }
      yield { type: "act", id: "r-s3", name: "first_step", args: { step: "Build a mood board of deadpan animal ads.", why: "The tone is the hard part." } }
      yield { type: "act", id: "r-s4", name: "sign_off", args: { name: "Ana", email: "ana@client.test" } }
      yield { type: "act", id: "r-s5", name: "storyboard", args: { title: "Keeper and gull", aspect: "9:16", platform: "reels", safe: { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06, source: "platform" }, frames: [{ onScreen: "Dawn on the rock.", seconds: 4 }, { onScreen: "The gull lands.", seconds: 3 }] } }
      yield done(t)
      return
    }
    if (n === 0) {
      const t = "Let's find the story first. Which of these feels closest?"
      yield* words(t)
      yield { type: "act", id: "r1", name: "show_choices", args: { question: "Where does the story start?", options: [{ label: "A small hero", hint: "Someone to root for" }, { label: "A big surprise", hint: "The moment nobody expects" }, { label: "A how-to", hint: "Show it working" }] } }
      yield done(t)
    } else if (n === 1) {
      const t = "A small hero, love it. I've started the brief, and put a few out there in your references: open any to watch."
      yield* words(t)
      yield { type: "act", id: "r2", name: "write_section", args: { heading: "Logline", markdown: "A lighthouse keeper adopts a seagull, and the seagull wrecks the castle." } }
      yield { type: "act", id: "r3", name: "write_section", args: { heading: "Story", markdown: "- **Who:** a lonely keeper on a rock in the sea\n- **What changes:** a gull moves in and won't leave\n- **The turn:** the gull is the best castle-crasher there is" } }
      yield { type: "act", id: "r4", name: "write_section", args: { heading: "Audience", markdown: "Casual mobile players, 25 to 45, in short sessions with the sound off." } }
      const choice = asked.find((f) => f.type === "choice" && f.options?.length)
      if (choice) yield { type: "act", id: "r5", name: "set_answer", args: { key: choice.key, value: choice.options[0] } }
      if (open) yield { type: "act", id: "r5b", name: "place", args: { new_workflow: "Mobile game ads", new_board: "Seagull", why: "a game ad, and there's no workflow for those yet" } }
      yield { type: "examples", id: "r6", query: "deadpan animal ads", why: "The tone: deadpan animals", kind: "video", aspect: "any", items: SAMPLE }
      yield done(t)
    } else {
      yield* words("Let me check what we made before. ")
      yield { type: "looking", id: "r6a", name: "past_sessions", args: { query: "seagull" } }
      await wait(250)
      yield { type: "looked", id: "r6a", name: "past_sessions", note: "Looked back for seagull" }
      yield { type: "looking", id: "r6b", name: "search_workspace", args: { query: "seagull ads" } }
      await wait(250)
      yield { type: "looked", id: "r6b", name: "search_workspace", note: "Searched for seagull ads" }
      yield { type: "looking", id: "r6d", name: "make_media", args: {} }
      yield { type: "looked", id: "r6d", name: "make_media", note: "" }
      yield { type: "act", id: "r6s", name: "scratch", args: { note: "Does the gull ever make a sound?" } }
      yield { type: "act", id: "r6d", name: "ask", args: { ask: { id: "ask-000000000001", kind: "generate", title: "Make a mood frame", price: "about 4 cents" } } }
      yield { type: "act", id: "r6c", name: "add_reference", args: { card: { ...SAMPLE[0], id: "it-rehearsal", url: "https://example.invalid/library/seagull-castle", title: "Seagull castle ad (2025)", site: "Library · the fail beat" } } }
      const ref = doc.refs()[0]?.id
      const t = "Good taste. Here's a first storyboard, vertical, and I think the brief is ready when you are."
      yield* words(t)
      yield { type: "act", id: "r7", name: "storyboard", args: { title: "Keeper and gull, 30 s", aspect: "9:16", frames: [{ onScreen: "Dawn. The keeper alone on the rock, tea steaming.", camera: "Wide, slow push", seconds: 4, ...(ref ? { ref } : {}) }, { onScreen: "A gull lands on the railing and stares.", camera: "Close on the gull", says: "Oh no.", seconds: 4 }, { onScreen: "The gull dive-bombs a castle on the phone screen.", camera: "Over the shoulder", seconds: 8 }, { onScreen: "Castle crumbles; the keeper grins.", camera: "Punch in", says: "Castle Crashers. Free.", seconds: 6 }] } }
      yield { type: "act", id: "r8", name: "write_section", args: { heading: "Deliverables", markdown: "- 30 s vertical (9:16)\n- 15 s cutdown\n- 1:1 for feeds" } }
      yield { type: "act", id: "r8g", name: "set_goal", args: { kind: "cut", aim: "A 30 s vertical ad: the keeper and his gull", formats: ["9:16", "1:1"], seconds: [28, 30], count: 1, cta: "Play Castle Crashers", cuts: [{ id: "gull_keeper_a_v1", angle: "the gull takes the lighthouse", beats: [{ at: 0, feel: "the quiet of a lonely dawn", asl: 3 }, { at: 12, feel: "the gull's chaos building", tempo: "build" }, { at: 24, feel: "a laugh", story: "the game is this funny" }] }] } }
      yield { type: "act", id: "r9", name: "ready", args: { summary: "A 30 s vertical ad: the keeper and his gull", label: "Create project", action: "create_project" } }
      yield done(t)
    }
  }
}

/** the agent's tools that write the brief: one used with nothing chosen means the session makes a brief */
const BRIEF_ACTS = new Set(["write_section", "storyboard", "script", "concepts", "first_step"])
/** the agent's tools that change the pitch deck (the API's voice-slides.ts) */
const SLIDE_ACTS = new Set(["write_deck", "add_slide", "rewrite_slide", "move_slide", "remove_slide", "design_slide"])
/** rehearsal's deck: the outline its scripted agent lays down */
const SAMPLE_DECK = [
  { kind: "title", title: "The gull takes the castle", body: "A campaign for Castle Crashers, spring 2027", notes: "Open on the bird. Say nothing for a beat." },
  { kind: "problem", title: "Players quit on day two", body: "- 61% never open it again\n- The ads promise a game it isn't", notes: "Their own retention numbers, from the last brief." },
  { kind: "insight", title: "People stay for a character, not a mechanic", body: "The top casual games all have a face.", notes: "Three examples from the references, if they ask." },
  { kind: "idea", title: "Let the gull own the game", body: "One deadpan bird, in every ad.", notes: "This is the line to remember." },
  { kind: "proof", title: "Deadpan animals outperform", body: "- Our seagull spot: 2.1M views\n- Twice the watch time of the category", notes: "Play the clip here." },
  { kind: "ask", title: "Six ads in six weeks", body: "Approve the first two by Friday.", notes: "End on the date." },
]

/** sample cards for rehearsal: drawn here, in the shapes real ones come in */
const card = (w, h, label, shade) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${shade}"/><circle cx="${w / 2}" cy="${h * 0.42}" r="${Math.min(w, h) * 0.18}" fill="#fff" fill-opacity=".55"/><text x="50%" y="${h * 0.78}" font-family="Helvetica, Arial" font-size="${Math.round(Math.min(w, h) / 9)}" fill="#fff" text-anchor="middle">${label}</text></svg>`)}`
const SAMPLE = [
  { id: "ex-r1", title: "The cat who files taxes", site: "TikTok", url: "https://example.com/1", image: card(540, 960, "9:16", "#5b6170"), aspect: "9:16", source: "web" },
  { id: "ex-r2", title: "Deadpan dog, 60 s spot", site: "YouTube", url: "https://example.com/2", image: card(1280, 720, "16:9", "#6f675e"), aspect: "16:9", source: "web" },
  { id: "ex-r3", title: "Goose security guard", site: "Instagram", url: "https://example.com/3", image: card(1080, 1350, "4:5", "#4f6b62"), source: "web" },
  { id: "ex-r4", title: "Owl at the night desk", site: "Behance", url: "https://example.com/4", image: card(1080, 1080, "1:1", "#6a5874"), aspect: "1:1", source: "web" },
]

let styled = false
function style() {
  if (styled) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="vb-stage-css">${STAGE_CSS}${VIEWS_CSS}</style>`)
  document.head.insertAdjacentHTML("beforeend", `<style id="vb-css">
.vb { position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: var(--page, #f9f7f3); color: var(--ink, #141416); font: 15px/1.55 var(--sans); overflow: hidden; }
.vb::backdrop { background: var(--page, #f9f7f3); }
.vb button { font: inherit; }
.vb-top { position: absolute; top: 0; left: 0; right: 0; z-index: 4; display: flex; align-items: center; gap: 12px; padding: 16px 20px; pointer-events: none; }
.vb-top > * { pointer-events: auto; }
.vb-saved { margin-left: auto; font-size: 12px; color: var(--ink-4, #a3a2a8); opacity: 0; transition: opacity .4s; } .vb-saved.on { opacity: 1; }
.vb-submit { height: 36px; padding: 0 18px; border: 0; border-radius: 99px; background: var(--ink, #141416); color: var(--page, #fff); font-weight: 600 !important; font-size: 13.5px !important; cursor: pointer; transition: box-shadow .3s, opacity .2s; }
.vb-submit:disabled { opacity: .5; cursor: default; }
.vb-submit[hidden] { display: none; }
.vb.ready .vb-submit { box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #f0612e) 28%, transparent); }
.vb-outline { position: absolute; left: 28px; top: 50%; transform: translateY(-50%); width: 160px; z-index: 2; }
.vb-outline ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.vb-outline li { display: flex; align-items: center; border-top: 2px solid transparent; border-bottom: 2px solid transparent; }
.vb-outline li.over-a { border-top-color: var(--ink-3); } .vb-outline li.over-b { border-bottom-color: var(--ink-3); } .vb-outline li.drag { opacity: .35; }
.vb-outline .ol-grip { display: none; }
.vb-outline button { flex: 1; text-align: left; border: 0; background: none; padding: 4px 0; font-size: 12.5px; color: var(--ink-4); cursor: grab; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color .15s; }
.vb-outline button:hover, .vb-outline button:focus-visible { color: var(--ink); outline: none; }
.vb-outline .ol-none { display: none; }
.vb-paper { position: absolute; inset: 0; overflow: auto; scrollbar-width: thin; }
.vb-docwrap { max-width: 700px; margin: 0 auto; padding: 96px 32px 300px; }
.vb-goal { margin: 0 0 6px; font-size: 13px; color: var(--ink-4); letter-spacing: .01em; border-radius: 6px; }
.vb-goal.lit { animation: bd-flash 1.8s ease 1; }
.vb-title { margin: 0; font: 650 34px/1.18 var(--sans); letter-spacing: -.025em; outline: none; min-height: 1.18em; }
.vb-title:empty::before { content: attr(data-placeholder); color: var(--ink-4); }
.vb-facts { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 0; }
.vb-facts[hidden] { display: none; }
.vb-fact { border: 0; border-radius: 99px; padding: 3px 11px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink-2); font-size: 12.5px !important; cursor: pointer; transition: background .15s; }
.vb-fact:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.vb-fact.lit { animation: bd-flash 1.6s ease 1; }
.vb-doc { margin-top: 36px; }
.bd-doc { outline: none; font: 16px/1.7 var(--sans); color: var(--ink); min-height: 30vh; }
.bd-doc h2 { font: 600 19px/1.35 var(--sans); letter-spacing: -.012em; margin: 1.9em 0 .35em; padding: 2px 8px; margin-left: -8px; border-radius: 8px; }
.bd-doc h2:first-child { margin-top: 0; }
.bd-doc h3 { font: 600 16px/1.4 var(--sans); margin: 1.2em 0 .3em; }
.bd-doc p { margin: .35em 0; } .bd-doc ul, .bd-doc ol { padding-left: 1.2em; margin: .35em 0; } .bd-doc li::marker { color: var(--ink-4); }
.bd-doc strong { font-weight: 600; }
.bd-doc p.is-editor-empty:first-child::before { content: attr(data-placeholder); color: var(--ink-4); float: left; height: 0; pointer-events: none; }
.bd-flash { animation: bd-flash 1.8s ease 1; }
@keyframes bd-flash { 0% { background: color-mix(in srgb, var(--accent, #f0612e) 14%, transparent); } 100% { background: transparent; } }
.bd-blk { position: relative; margin: .8em 0 1.4em; }
.bd-blk.ProseMirror-selectednode { outline: 2px solid color-mix(in srgb, var(--ink) 20%, transparent); outline-offset: 8px; border-radius: 6px; }
.bd-blkhead { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; font-size: 13px; color: var(--ink-3); }
.bd-blkhead b { display: none; }
.bd-blkhead small { color: var(--ink-4); font-size: 12px; }
.bd-grip { position: absolute; left: -26px; top: 2px; color: var(--ink-4); cursor: grab; display: inline-flex; padding: 2px; opacity: 0; transition: opacity .15s; }
.bd-blk:hover .bd-grip { opacity: 1; }
.bd-refs .bd-blkhead { height: 0; margin: 0; } .bd-refs .bd-blkhead small { display: none; }
.bd-tiles { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.bd-tile { position: relative; margin: 0; width: 132px; cursor: zoom-in; border-radius: 12px; outline: none; }
.bd-tile:focus-visible { box-shadow: 0 0 0 2px var(--ink); }
.bd-pic, .bd-frame-pic { position: relative; display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.bd-tile .bd-pic { max-height: 236px; }
.bd-pic img, .bd-pic video, .bd-frame-pic img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .4s; }
.bd-tile:hover .bd-pic img { transform: scale(1.03); }
.bd-play { position: absolute; left: 8px; bottom: 8px; line-height: 0; }
.bd-nopic { display: grid; place-items: center; height: 100%; color: var(--ink-3); font-size: 12px; }
.bd-tile figcaption { padding: 6px 2px 0; font-size: 12px; line-height: 1.35; color: var(--ink-3); }
.bd-tile figcaption span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bd-tile figcaption small { display: none; }
.bd-x { position: absolute; top: 6px; right: 6px; width: 22px; height: 22px; border-radius: 99px; border: 0; background: rgba(20,20,22,.55); color: #fff; display: grid; place-items: center; cursor: pointer; opacity: 0; transition: opacity .15s; }
.bd-tile:hover .bd-x, .bd-frame:hover .bd-x, .bd-x:focus-visible { opacity: 1; }
.bd-btitle { border: 0; background: none; font: 600 14px var(--sans); color: var(--ink); outline: none; padding: 0; min-width: 0; width: 16em; }
.bd-btitle::placeholder { color: var(--ink-4); }
.bd-doc .bd-frames { list-style: none; margin: 0; padding: 0 0 8px; display: grid; grid-template-columns: repeat(auto-fill, minmax(188px, 1fr)); gap: 18px 14px; }
.bd-board.tall .bd-frames { grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); }
.bd-frame { position: relative; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.bd-frame-pic { margin-bottom: 6px; }
.bd-safe { /* dark already */ position: absolute; inset: 0; pointer-events: none; z-index: 1; --sh: rgba(20,20,22,.2);
  background: linear-gradient(to bottom, var(--sh) var(--t), transparent var(--t), transparent calc(100% - var(--b)), var(--sh) calc(100% - var(--b))), linear-gradient(to right, var(--sh) var(--l), transparent var(--l), transparent calc(100% - var(--r)), var(--sh) calc(100% - var(--r))); }
.bd-safe::after { content: ""; position: absolute; top: var(--t); bottom: var(--b); left: var(--l); right: var(--r); border: 1px dashed rgba(255,255,255,.7); border-radius: 4px; /* dark already */ }
/* a frame not drawn yet: its shot, written in it (no outline standing in for a picture) */
.bd-frame-pic.empty .bd-safe::after { display: none; }
.bd-frame-pic textarea.bd-shot { position: absolute; z-index: 2; left: 10%; right: 10%; top: 50%; transform: translateY(-50%); width: 80%; margin: 0; text-align: center; font: italic 12px/1.4 var(--sans); color: var(--ink-3); background: none; max-height: 70%; }
.bd-frame-pic textarea.bd-shot:focus { background: color-mix(in srgb, var(--page, #fff) 80%, transparent); }
.bd-sketch { position: absolute; inset: 0; background: repeating-linear-gradient(135deg, transparent 0 11px, color-mix(in srgb, var(--ink) 4%, transparent) 11px 12px); }
.bd-n, .bd-s { position: absolute; bottom: 7px; font: 500 10.5px var(--mono); padding: 1px 6px; border-radius: 6px; background: rgba(255,255,255,.88); color: var(--ink-2); font-style: normal; }
.bd-n { left: 7px; } .bd-s { right: 7px; }
.bd-frame textarea, .bd-frame input { width: 100%; box-sizing: border-box; border: 0; border-radius: 6px; background: none; font: 12.5px/1.45 var(--sans); color: var(--ink); padding: 2px 4px; margin: 0; resize: none; outline: none; overflow: hidden; field-sizing: content; }
.bd-frame textarea.bd-line { color: var(--ink-3); font-size: 12px; }
.bd-frame input { color: var(--ink-3); font-size: 12px; }
.bd-frame textarea:focus, .bd-frame input:focus { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.bd-frame :is(input, textarea):placeholder-shown { opacity: 0; transition: opacity .15s; }
.bd-frame:hover :is(input, textarea):placeholder-shown, .bd-frame :is(input, textarea):focus { opacity: 1; }
.bd-frame ::placeholder { color: var(--ink-4); }
.bd-frame .bd-x { top: 6px; right: 6px; }
.bd-frame.add { justify-content: flex-start; }
.bd-addf { width: 32px; height: 32px; margin-top: 40px; border: 0; border-radius: 99px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink-3); font-size: 18px !important; line-height: 1; cursor: pointer; opacity: 0; transition: opacity .15s, background .15s; }
.bd-board:hover .bd-addf, .bd-addf:focus-visible { opacity: 1; }
.bd-addf:hover { background: color-mix(in srgb, var(--ink) 10%, transparent); color: var(--ink); }
.vb-ico { width: 36px; height: 36px; border: 0; border-radius: 99px; background: none; color: var(--ink-4, #a3a2a8); display: grid; place-items: center; cursor: pointer; transition: background .15s, color .15s; }
.vb-ico:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
/* what rises sits in the middle of the screen, over a veil on the brief; the dock stays above it to answer by voice or typing */
.vb-design { position: absolute; inset: 0; z-index: 30; }
.bd-design { margin-left: auto; height: 26px; padding: 0 11px; border-radius: 99px; border: 1px solid var(--line); background: none; font: 550 12px var(--sans); color: var(--ink); cursor: pointer; }
.bd-design:hover { background: var(--ink); color: var(--page); border-color: transparent; }
.vb-layer { position: absolute; inset: 0; z-index: 3; display: grid; place-items: center; padding: 68px 20px 148px; box-sizing: border-box; pointer-events: none; transition: background .25s; }
.vb-layer:has(> :not(.out)) { pointer-events: auto; background: color-mix(in srgb, var(--page, #f9f7f3) 62%, transparent); }
.vb-layer > * { grid-area: 1 / 1; max-height: calc(100dvh - 136px); overflow: auto; }
.vb-panel { width: min(460px, calc(100% - 40px)); }
.vb-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; max-height: min(56vh, 520px); overflow: auto; }
.vb-list button { width: 100%; display: grid; gap: 2px; text-align: left; border: 0; background: none; border-radius: 12px; padding: 10px 12px; cursor: pointer; color: var(--ink); }
.vb-list button:hover, .vb-list button:focus-visible { background: color-mix(in srgb, var(--ink) 5%, transparent); outline: none; }
.vb-list button[aria-current] { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.vb-list b { font-weight: 600; font-size: 14px; }
.vb-list small, .vb-none { color: var(--ink-4); font-size: 12.5px; }
.vb-none { margin: 4px 2px 6px; }
.vb-lines { list-style: none; margin: 0; padding: 0 2px; display: grid; gap: 10px; max-height: min(60vh, 560px); overflow: auto; font-size: 14px; line-height: 1.5; }
.vb-lines li[data-who="you"] { color: var(--ink-3); padding-left: 14px; border-left: 2px solid color-mix(in srgb, var(--ink) 10%, transparent); }
.vb-lines li[data-who="note"] { color: var(--ink-4); font-size: 12.5px; }
.vb-dock { position: absolute; left: 0; right: 0; bottom: 0; z-index: 4; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 0 20px 26px; pointer-events: none; background: linear-gradient(to bottom, color-mix(in srgb, var(--page) 0%, transparent), var(--page) 42%); padding-top: 72px; }
.vb-dock > * { pointer-events: auto; }
.vb-cap { margin: 0; max-width: 620px; min-height: 1.5em; max-height: 4.5em; text-align: center; font-size: 15px; line-height: 1.5; color: var(--ink); opacity: 0; transform: translateY(4px); transition: opacity .35s, transform .35s; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; cursor: pointer; }
.vb-plan { display: flex; align-items: center; gap: 14px; max-width: 560px; margin: 0 auto 10px; padding: 10px 10px 10px 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--card, #fff); box-shadow: 0 6px 24px rgba(0,0,0,.06); font-size: 13.5px; line-height: 1.4; }
.vb-plan[hidden] { display: none; }
.vb-plan-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; text-align: left; }
.vb-plan-t b { font-weight: 600; color: var(--ink); }
.vb-plan-t span { color: var(--ink-3); }
.vb-plan-go { flex: none; height: 32px; padding: 0 14px; border: 0; border-radius: 99px; background: var(--ink); color: var(--card, #fff); font: inherit; font-weight: 600; cursor: pointer; }
.vb-plan-x { flex: none; width: 28px; height: 28px; border: 0; border-radius: 99px; background: none; color: var(--ink-3); font-size: 18px; line-height: 1; cursor: pointer; }
.vb-plan-x:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.vb-cap.long { -webkit-mask-image: linear-gradient(to bottom, transparent, #000 1.4em); mask-image: linear-gradient(to bottom, transparent, #000 1.4em); }
.vb-cap.on { opacity: 1; transform: none; }
.vb-cutin { display: block; margin-top: 2px; font-size: 12px; color: var(--ink-3); letter-spacing: .01em; }
.vb-dock .vb-cap:not(.on), .vb-dock .vb-tools:not(.on) { pointer-events: none; }
.vb-cap[data-who="you"], .vb-cap[data-who="hearing"] { color: var(--ink-3); }
.vb-cap[data-who="err"] { color: var(--ink-3); font-size: 13.5px; }
.vb-cap[data-who="looking"] { color: var(--ink-4); font-size: 13.5px; }
/* the composer: one card. What's typed on top; under it what it can take (files), what the session is (a brief, or
   the workspace's agent), and on the right its settings, the microphone and send */
.vb-bar { display: flex; flex-direction: column; gap: 2px; width: min(720px, 100%); padding: 8px 8px 8px 10px; box-sizing: border-box; border-radius: 22px; background: var(--card, #fff); border: 1px solid color-mix(in srgb, var(--ink) 7%, transparent); box-shadow: 0 1px 2px rgba(20,20,22,.05), 0 10px 32px rgba(20,20,22,.08); transition: border-color .2s; }
.vb-bar:focus-within { border-color: color-mix(in srgb, var(--ink) 16%, transparent); }
.vb-acts { display: flex; align-items: center; gap: 2px; min-height: 34px; }
.vb-gap { flex: 1; }
.vb-tool { width: 34px; height: 34px; flex: none; border: 0; border-radius: 99px; padding: 0; display: grid; place-items: center; background: none; color: var(--ink-3); cursor: pointer; transition: background .15s, color .15s; }
.vb-tool:hover, .vb-tool:focus-visible, .vb-tool[aria-expanded="true"] { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); outline: none; }
.vb-tool[hidden] { display: none; }
.vb-mode { display: flex; gap: 2px; margin-left: 4px; padding: 2px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.vb-mode button { height: 28px; padding: 0 12px; border: 0; border-radius: 99px; background: none; color: var(--ink-3); font: 500 13px var(--sans); cursor: pointer; transition: background .15s, color .15s; }
.vb-mode button:hover, .vb-mode button:focus-visible { color: var(--ink); outline: none; }
.vb-mode button[aria-pressed="true"] { background: var(--card, #fff); color: var(--ink); box-shadow: 0 1px 2px rgba(20,20,22,.1); }
.vb-add[hidden] + .vb-mode { margin-left: 0; }
/* work in the background, as blocks in the page: what Ideate started (research, a make), and what went to the workspace's agent */
.vb-work, .vb-job { margin: 14px 0 0; border: 1px solid var(--line, rgba(20,20,22,.1)); border-radius: 12px; background: color-mix(in srgb, var(--ink) 2%, transparent); }
.vb-work[hidden] { display: none; }
.vb-work-h, .vb-job { display: flex; align-items: center; gap: 10px; padding: 11px 14px; }
.vb-work-t, .vb-job-t { flex: 1; min-width: 0; display: grid; gap: 1px; }
.vb-work-t b, .vb-job-t b { font-size: 13.5px; font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vb-work-t small, .vb-job-t small { font-size: 12.5px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vb-work-s, .vb-job i { font-style: normal; font-size: 12px; color: var(--ink-3); white-space: nowrap; }
.vb-work[data-state="running"] .vb-tk-dot, .vb-job[data-state="running"] .vb-tk-dot { background: var(--accent, #f0612e); animation: vb-tk-pulse 1.6s ease-in-out infinite; }
.vb-work[data-state="failed"] .vb-work-s, .vb-job[data-state="failed"] i { color: var(--ink); font-weight: 600; }
.vb-work-h button, .vb-job .vb-tk-x { width: auto; height: 26px; padding: 0 10px; border: 1px solid var(--line, rgba(20,20,22,.12)); border-radius: 99px; background: none; color: var(--ink-2, #3c3b40); font: 500 12px var(--sans); cursor: pointer; }
.vb-work-h button:hover, .vb-work-h button:focus-visible, .vb-job .vb-tk-x:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); outline: none; }
.vb-work-h button[hidden] { display: none; }
.vb-work .vb-chat { border-top: 1px solid var(--line, rgba(20,20,22,.08)); padding: 0 14px 12px; max-height: 420px; overflow: auto; }
.vb-work .vb-chat[hidden] { display: none; }
/* the transcript: a full panel at the right, from the header's key */
.vb-script { position: absolute; right: 0; top: 0; bottom: 0; width: 360px; z-index: 5; box-sizing: border-box; padding: 64px 0 0; display: flex; flex-direction: column; background: color-mix(in srgb, var(--ink) 3%, var(--page, #f9f7f3)); border-left: 1px solid var(--line, rgba(20,20,22,.08)); }
.vb-script[hidden] { display: none; }
.vb-script-h { display: flex; align-items: center; justify-content: space-between; padding: 0 12px 8px 18px; }
.vb-script-h b { font-size: 13.5px; font-weight: 600; }
.vb-script .vb-lines { flex: 1; min-height: 0; max-height: none; padding: 4px 18px 24px; gap: 14px; align-content: start; }
.vb-script .vb-lines li { padding: 0; border: 0; color: var(--ink); }
.vb-script .vb-lines li small { display: block; font-size: 11.5px; font-weight: 600; color: var(--ink-4); margin-bottom: 2px; }
.vb-script .vb-lines li[data-who="you"] { color: var(--ink-2, #3c3b40); }
.vb-script .vb-lines li[data-who="note"] { color: var(--ink-4); font-size: 12.5px; }
.vb-script .vb-none { padding: 4px 18px; }
.vb.script .vb-paper, .vb.script .vb-dock, .vb.script .vb-layer { right: 360px; }
.vb.script .vb-top { z-index: 6; }
@media (max-width: 1100px) { .vb.script .vb-paper, .vb.script .vb-dock, .vb.script .vb-layer { right: 0; } .vb-script { width: min(360px, 100%); box-shadow: 0 8px 28px rgba(20,20,22,.12); } }
.vb-say { width: 100%; min-width: 0; height: 40px; max-height: 148px; border: 0; background: none; outline: none; resize: none; font: 15px/1.45 var(--sans); color: var(--ink); padding: 9px 6px 9px 4px; box-sizing: border-box; scrollbar-width: thin; }
.vb-send { width: 34px; height: 34px; margin-left: 4px; flex: none; border: 0; border-radius: 99px; background: var(--ink); color: var(--page, #f9f7f3); display: grid; place-items: center; cursor: pointer; transition: opacity .15s; }
.vb-send:disabled { opacity: .18; cursor: default; }
.vb-side { position: absolute; left: 0; top: 0; bottom: 0; width: 248px; z-index: 5; box-sizing: border-box; padding: 64px 10px 16px; display: flex; flex-direction: column; gap: 6px; background: color-mix(in srgb, var(--ink) 3%, var(--page, #f9f7f3)); border-right: 1px solid color-mix(in srgb, var(--ink) 8%, transparent); }
.vb-side[hidden] { display: none; }
.vb-chat .cs-turns { max-width: none; margin: 0; padding: 28px 0 0; }
.vb-side .vb-list { max-height: none; flex: 1; min-height: 0; align-content: start; }
.vb-side .vb-list button { padding: 7px 10px; border-radius: 8px; display: flex; align-items: center; gap: 7px; }
.vb-side .vb-list button svg { flex: none; width: 14px; height: 14px; color: var(--ink-4); }
.vb-side .vb-holds { flex: none; display: flex; gap: 3px; min-width: 14px; }
.vb-side .vb-row { min-width: 0; display: grid; gap: 1px; text-align: left; }
.vb-side .vb-row small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vb-find { margin: 2px 0 4px; height: 32px; padding: 0 10px; border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent); border-radius: 8px; background: none; color: var(--ink); font: 400 13.5px var(--sans); outline: none; -webkit-appearance: none; appearance: none; }
.vb-find::placeholder { color: var(--ink-4); }
.vb-find:focus { border-color: color-mix(in srgb, var(--ink) 28%, transparent); }
.vb-side .vb-list b { font-weight: 500; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vb-side .vb-list button[aria-current] b { font-weight: 600; }
.vb-side .vb-list li { position: relative; }
.vb-side .vb-list .vb-rm { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: auto; min-width: 24px; height: 24px; padding: 0 6px; justify-content: center; font-size: 12px; color: var(--ink-3); background: var(--page, #f9f7f3); border: 1px solid color-mix(in srgb, var(--ink) 12%, transparent); opacity: 0; }
.vb-side .vb-list li:hover .vb-rm, .vb-side .vb-list .vb-rm:focus-visible, .vb-side .vb-list .vb-rm.sure { opacity: 1; }
.vb-side .vb-list .vb-rm svg { width: 11px; height: 11px; }
.vb-side .vb-list .vb-rm.sure { color: var(--ink); }
.vb-side .vb-none { padding: 7px 10px; }
.vb-new { text-align: left; border: 0; background: none; border-radius: 8px; padding: 7px 10px; font: 500 13.5px var(--sans); color: var(--ink-3); cursor: pointer; }
.vb-new:hover, .vb-new:focus-visible { background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); outline: none; }
.vb.side .vb-paper, .vb.side .vb-dock, .vb.side .vb-layer { left: 248px; }
.vb.side .vb-outline { left: 276px; }
.vb.side .vb-top { z-index: 6; }
@media (max-width: 900px) { .vb.side .vb-paper, .vb.side .vb-dock, .vb.side .vb-layer { left: 0; } .vb.side .vb-outline { display: none; } .vb-side { box-shadow: 0 8px 28px rgba(20,20,22,.12); } }
.vb-say::placeholder { color: var(--ink-4); }
.vb-orb { position: relative; width: 34px; height: 34px; flex: none; border: 0; border-radius: 99px; background: none; padding: 0; cursor: pointer; --lv: var(--mic, 0); }
.vb[data-state="speaking"] .vb-orb { --lv: var(--out, 0); }
.vb-ring { position: absolute; inset: 0; border-radius: 99px; background: color-mix(in srgb, var(--ink) 10%, transparent); opacity: 0; transform: scale(calc(1 + var(--lv) * .45)); transition: transform .08s linear, opacity .2s; }
.vb[data-state="listening"] .vb-ring, .vb[data-state="speaking"] .vb-ring, .vb[data-state="thinking"] .vb-ring { opacity: 1; }
.vb-core { position: absolute; inset: 0; border-radius: 99px; display: grid; place-items: center; background: var(--ink); color: var(--card, #fff); transition: background .2s, color .2s; }
.vb-orb:hover .vb-core { color: var(--ink); }
.vb-core svg { width: 16px; height: 16px; }
.vb[data-state="thinking"] .vb-ring { animation: vb-breathe 1.3s ease-in-out infinite; }
.vb[data-state="listening"] .vb-core { background: var(--accent, #f0612e); }
/* the microphone at rest is a quiet key like the others; it fills when the voice is on */
.vb[data-state="muted"] .vb-core, .vb[data-state="typing"] .vb-core, .vb[data-state="error"] .vb-core, .vb[data-state="off"] .vb-core, .vb[data-state="connecting"] .vb-core { background: none; color: var(--ink-3); }
.vb[data-state="listening"] .vb-orb:hover .vb-core, .vb[data-state="speaking"] .vb-orb:hover .vb-core, .vb[data-state="thinking"] .vb-orb:hover .vb-core { color: var(--card, #fff); }
.vb-orb:hover .vb-core { background-color: color-mix(in srgb, var(--ink) 6%, transparent); }
.vb[data-state="listening"] .vb-orb:hover .vb-core { background: var(--accent, #f0612e); } .vb[data-state="speaking"] .vb-orb:hover .vb-core, .vb[data-state="thinking"] .vb-orb:hover .vb-core { background: var(--ink); }
@keyframes vb-breathe { 50% { transform: scale(1.22); } }
/* the call: the bar lit from behind (vbglow.js), and round keys beside it like a phone's */
.vb-call { position: relative; display: flex; justify-content: center; width: min(720px, 100%); }
.vb-barwrap { position: relative; flex: 1 1 720px; min-width: 0; display: flex; }
.vb-barwrap .vb-bar { position: relative; z-index: 1; width: 100%; }
.vb-glow { position: absolute; left: -30px; top: -30px; z-index: 0; pointer-events: none; }
.vb-prefs { position: absolute; right: 0; bottom: calc(100% + 8px); z-index: 5; width: 250px; padding: 6px; border-radius: 16px; background: var(--card, #fff); box-shadow: 0 1px 2px rgba(20,20,22,.06), 0 18px 48px rgba(20,20,22,.16); animation: sw-in .2s cubic-bezier(.2,.8,.2,1); }
.vb-pref { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 10px; border-radius: 10px; font-size: 13.5px; cursor: pointer; }
.vb-pref:hover { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.vb-pref input { appearance: none; -webkit-appearance: none; flex: none; width: 30px; height: 18px; margin: 0; border-radius: 99px; background: color-mix(in srgb, var(--ink) 16%, transparent); position: relative; cursor: pointer; transition: background .2s; }
.vb-pref input::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 99px; background: var(--card, #fff); box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform .2s cubic-bezier(.2,.8,.2,1); }
.vb-pref input:checked { background: var(--ink); }
.vb-pref input:checked::after { transform: translateX(12px); }
.vb.nocap .vb-cap { display: none; }
/* what it's doing (vbtools.js): this turn's calls stacked, the newest in front; a tap lays them out */
.vb-tools { position: relative; width: min(420px, 100%); height: 46px; flex: none; cursor: default; opacity: 0; transition: opacity .3s; }
.vb-tools.on { opacity: 1; }
.vb-tools.many { cursor: pointer; }
.vt { position: absolute; left: 50%; bottom: 0; display: flex; align-items: center; gap: 8px; max-width: 100%; height: 32px; padding: 0 12px 0 10px; box-sizing: border-box; border-radius: 99px; background: var(--card, #fff); color: var(--ink-3); font-size: 12.5px; white-space: nowrap; box-shadow: 0 1px 2px rgba(20,20,22,.06), 0 6px 18px rgba(20,20,22,.07); transform: translate(-50%, calc(var(--d) * -7px)) scale(calc(1 - var(--d) * .05)); opacity: calc(1 - var(--d) * .3); z-index: calc(10 - var(--d)); transition: transform .35s cubic-bezier(.2,.8,.2,1), opacity .35s; animation: vt-in .35s cubic-bezier(.2,.8,.2,1); }
.vt[data-depth="3"] { opacity: 0; }
@keyframes vt-in { from { opacity: 0; transform: translate(-50%, 10px) scale(.96); } }
.vt-ic { display: grid; place-items: center; color: var(--ink-4); }
.vt-t { overflow: hidden; text-overflow: ellipsis; }
.vt-t i { font-style: normal; color: var(--ink-4); }
.vt[data-state="run"] .vt-t { background: linear-gradient(90deg, var(--ink-4) 20%, var(--ink) 50%, var(--ink-4) 80%); background-size: 220% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: vt-shine 1.6s linear infinite; }
.vt[data-state="run"] .vt-t i { color: transparent; }
@keyframes vt-shine { from { background-position: 110% 0; } to { background-position: -110% 0; } }
.vt-n { font-size: 11px; color: var(--ink-4); padding-left: 2px; }
.vt-st { width: 12px; height: 12px; flex: none; border-radius: 99px; }
.vt[data-state="run"] .vt-st { border: 1.5px solid color-mix(in srgb, var(--ink) 15%, transparent); border-top-color: var(--ink-3); animation: vt-spin .8s linear infinite; box-sizing: border-box; }
.vt[data-state="done"] .vt-st { background: var(--ink-3); -webkit-mask: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M2.5 6.2l2.3 2.3 4.7-5' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/></svg>") center/contain no-repeat; mask: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M2.5 6.2l2.3 2.3 4.7-5' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/></svg>") center/contain no-repeat; }
.vt[data-state="fail"] .vt-st { width: 6px; height: 6px; margin: 0 3px; background: var(--ink-4); }
@keyframes vt-spin { to { transform: rotate(360deg); } }
.vb-tools.open { height: auto; display: flex; flex-direction: column; align-items: center; gap: 6px; }
.vb-tools.open .vt { position: relative; left: auto; bottom: auto; transform: none; opacity: 1; animation: none; }
.vb-tools.open .vt-n { display: none; }
/* an ask: what it'd do, its price, and the tap that runs it */
.vb-ask { width: min(380px, calc(100vw - 40px)); }
.vb-ask-price { margin: 2px 2px 16px; font-size: 24px; font-weight: 600; letter-spacing: -.01em; }
.vb-ask-price span { display: block; margin-top: 2px; font-size: 12.5px; font-weight: 400; letter-spacing: 0; color: var(--ink-4); }
.vb-ask-go { display: flex; justify-content: flex-end; gap: 8px; }
.vb-ask-no, .vb-ask-yes { height: 38px; padding: 0 16px; border-radius: 99px; border: 0; display: inline-flex; align-items: center; font-size: 13.5px; font-weight: 600; cursor: pointer; text-decoration: none; }
.vb-ask-no { background: none; color: var(--ink-3); }
.vb-ask-no:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.vb-ask-yes { background: var(--ink); color: var(--page, #fff); }
.ch { position: relative; width: min(500px, calc(100vw - 40px)); background: var(--card, #fff); border-radius: 22px; box-shadow: 0 1px 2px rgba(20,20,22,.05), 0 24px 64px rgba(20,20,22,.16); padding: 16px; box-sizing: border-box; animation: sw-in .28s cubic-bezier(.2,.8,.2,1); }
.ch.out { animation: sw-out .2s ease forwards; }
@keyframes sw-in { from { opacity: 0; transform: translateY(10px) scale(.98); } }
@keyframes sw-out { to { opacity: 0; transform: translateY(10px) scale(.98); } }
.ch-q { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; padding: 0 2px; }
.ch-q b { display: block; font-weight: 600; font-size: 14.5px; }
.ch-x { display: grid; place-items: center; border: 0; background: none; color: var(--ink-3); width: 30px; height: 30px; padding: 0; border-radius: 99px; cursor: pointer; flex: none; }
.ch-x:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.ch-opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
.ch-o { text-align: left; border: 0; border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); padding: 12px 14px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; font-size: 14px !important; color: var(--ink); transition: background .15s, transform .15s; }
.ch-o b { font-weight: 600; }
.ch-o small { color: var(--ink-3); font-size: 12px; line-height: 1.35; }
.ch-o:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); } .ch-o[aria-pressed="true"] { background: var(--ink); color: var(--card, #fff); } .ch-o[aria-pressed="true"] small { color: inherit; opacity: .7; }
.ch-foot { display: flex; justify-content: flex-end; margin-top: 10px; }
.ch-ok { height: 34px; padding: 0 16px; border: 0; border-radius: 99px; background: var(--ink); color: var(--card); font-weight: 600; cursor: pointer; } .ch-ok:disabled { opacity: .35; }
.ask-row { display: flex; align-items: center; gap: 6px; height: 48px; padding: 0 6px 0 16px; border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); }
.ask-row input { flex: 1; min-width: 0; border: 0; background: none; outline: none; font: 15px var(--sans); color: var(--ink); }
.ask-row button { width: 36px; height: 36px; border: 0; border-radius: 10px; background: var(--ink); color: var(--card); cursor: pointer; font-size: 15px; }
.vb-box { position: fixed; inset: 0; background: rgba(12,12,14,.86); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 40px; z-index: 10; animation: vb-fade .2s ease; }
@keyframes vb-fade { from { opacity: 0; } }
.vb-box[hidden] { display: none; }
.vb-lb { position: relative; max-width: min(90vw, 1400px); height: 80vh; aspect-ratio: 16 / 9; border-radius: 14px; overflow: hidden; background: #000; }
.vb-lb img, .vb-lb video, .vb-lb iframe { width: 100%; height: 100%; object-fit: contain; border: 0; display: block; }
.vb-box p { color: rgba(255,255,255,.75); margin: 0; font-size: 13.5px; } .vb-box a { color: #fff; }
.vb-box:has(.vb-lbsay) .vb-lb { height: min(72vh, calc(100dvh - 190px)); }
.vb-lbsay { display: flex; flex-direction: column; align-items: center; gap: 8px; width: min(560px, 100%); margin: 0; }
.vb-lbsay input { width: 100%; height: 42px; padding: 0 18px; border-radius: 99px; border: 1px solid rgba(255,255,255,.18); background: #1d1d20; color: #fff; font: 14.5px var(--sans); outline: none; }
.vb-lbsay input::placeholder { color: rgba(255,255,255,.5); }
.vb-lbsay input:focus { border-color: rgba(255,255,255,.4); background: #242428; }
.vb-lbmic { height: 28px; padding: 0 12px; border-radius: 99px; border: 0; background: #2a2a2e; color: rgba(255,255,255,.8); font-size: 12px; cursor: pointer; }
.vb-lbmic:hover { background: #36363b; color: #fff; }
.vb-lbmic[hidden] { display: none; }
.vb-lbx { position: absolute; top: 20px; right: 20px; width: 38px; height: 38px; border-radius: 99px; border: 0; background: rgba(255,255,255,.12); color: #fff; display: grid; place-items: center; cursor: pointer; }
/* background work: a quiet badge in the header while something runs, its list on a tap */
.vb-tasks { display: none; }
.vb-tasks.on { display: block; }
.vb-tk-b { height: 30px; padding: 0 12px 0 10px; border: 1px solid var(--line, rgba(20,20,22,.1)); border-radius: 99px; background: var(--page, #fff); color: var(--ink-2, #3c3b40); font-size: 12.5px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
.vb-tk-dot { width: 7px; height: 7px; border-radius: 99px; background: var(--ink-4, #a3a2a8); }
.vb-tasks.busy .vb-tk-dot { background: var(--accent, #f0612e); animation: vb-tk-pulse 1.6s ease-in-out infinite; }
@keyframes vb-tk-pulse { 50% { opacity: .35; transform: scale(.8); } }
.vb-tk-list { position: absolute; right: 0; top: 38px; width: 270px; padding: 6px; border-radius: 14px; background: var(--page, #fff); box-shadow: 0 10px 40px rgba(20,20,22,.14), 0 0 0 1px var(--line, rgba(20,20,22,.08)); }
.vb-tk { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 9px; font-size: 13px; }
.vb-tk-t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink, #141416); }
.vb-tk i { font-style: normal; font-size: 12px; color: var(--ink-4, #a3a2a8); }
.vb-tk[data-state="running"] i { color: var(--ink-3, #75747b); }
.vb-tk-x { width: 22px; height: 22px; border: 0; border-radius: 99px; background: none; color: var(--ink-3, #75747b); display: grid; place-items: center; cursor: pointer; }
.vb-tk-x:hover { background: var(--wash, rgba(20,20,22,.06)); }
/* scratch notes: in the margin on a wide screen, under the brief on a narrow one; nothing until there's one */
.vb-notes { display: none; margin-top: 44px; }
/* the agent's scratch notes are a deck's alone (11-29, Shane: in a brief they read as stray speaker notes) */
.vb:not([data-making="deck"]) .vb-notes { display: none !important; }
/* what posting it takes: beside the brief on a wide screen, under it on a narrow one */
.vb-topost { display: none; margin-top: 36px; font-size: 13px; }
.vb-topost.on { display: block; }
.vb[data-making="deck"] .vb-topost { margin-bottom: 8px; }
.vb-topost h3 { margin: 0 0 8px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-3, #6e6d73); }
.vb-topost dl { margin: 0; }
.vb-pr { display: grid; grid-template-columns: 74px 1fr; gap: 8px; padding: 4px 0; line-height: 1.4; }
.vb-pr dt { color: var(--ink-3, #6e6d73); }
.vb-pr dd { margin: 0; color: var(--ink-1, #1d1c21); overflow-wrap: anywhere; }
.vb-pr button { all: unset; cursor: pointer; color: var(--ink-4, #a3a2a8); }
.vb-pr.need button { color: var(--accent, #b4541f); }
.vb-pr button:hover, .vb-pr button:focus-visible { text-decoration: underline; }
.vb-notes.on { display: block; }
.vb-nt-h { margin: 0 0 8px; font-size: 11.5px; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-4, #a3a2a8); }
.vb-notes ul { list-style: none; margin: 0; padding: 0; }
.vb-notes li { position: relative; padding: 5px 22px 5px 0; font-size: 13.5px; line-height: 1.45; color: var(--ink-2, #3c3b40); }
.vb-notes li.new { animation: vb-nt-in .5s ease-out; }
@keyframes vb-nt-in { from { opacity: 0; transform: translateY(4px); } }
.vb-nt-x { position: absolute; right: 0; top: 6px; width: 18px; height: 18px; border: 0; background: none; color: var(--ink-4, #a3a2a8); display: grid; place-items: center; cursor: pointer; opacity: 0; transition: opacity .15s; }
.vb-notes li:hover .vb-nt-x, .vb-nt-x:focus-visible { opacity: 1; }
.vb-nt-add { width: 100%; margin-top: 4px; padding: 5px 0; border: 0; background: none; font: inherit; font-size: 13.5px; color: var(--ink, #141416); outline: none; }
.vb-nt-add::placeholder { color: var(--ink-4, #a3a2a8); }
@media (min-width: 1181px) { .vb-margin { position: fixed; right: 32px; top: 96px; width: 210px; max-height: calc(100vh - 360px); overflow: auto; scrollbar-width: thin; } .vb-margin .vb-topost, .vb-margin .vb-notes { margin-top: 0; } .vb-margin .vb-notes { margin-top: 20px; } }
/* the transcript takes the right side: the list goes under the brief, or beside the transcript when there's room */
@media (min-width: 1181px) { .vb:has(.vb-script:not([hidden])) .vb-margin { position: static; width: auto; max-height: none; margin-top: 36px; } }
@media (min-width: 1640px) { .vb:has(.vb-script:not([hidden])) .vb-margin { position: fixed; right: 392px; width: 210px; max-height: calc(100vh - 360px); margin-top: 0; } }
.vb-for { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 14px 0 0; }
.vb-tag { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 4px 0 10px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font-size: 13px; }
.vb-tag small { color: var(--ink-4); font-size: 12px; }
.vb-tag b { font-weight: 550; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vb-tag button { width: 20px; height: 20px; border: 0; border-radius: 99px; padding: 0; display: grid; place-items: center; background: none; color: var(--ink-4); cursor: pointer; }
.vb-tag button svg { width: 9px; height: 9px; }
.vb-tag button:hover, .vb-tag button:focus-visible { background: color-mix(in srgb, var(--ink) 10%, transparent); color: var(--ink); outline: none; }
.vb-tag-add { border: 1px dashed color-mix(in srgb, var(--ink) 18%, transparent); background: none; color: var(--ink-3); padding: 0 10px 0 7px; gap: 3px; cursor: pointer; font: 500 13px var(--sans); }
.vb-tag-add svg { width: 13px; height: 13px; }
.vb-tag-add span:empty { display: none; } .vb-tag-add:has(span:empty) { padding: 0 7px; }
.vb-tag-add:hover, .vb-tag-add:focus-visible { border-style: solid; color: var(--ink); outline: none; }
.vb-pick { position: fixed; z-index: 30; width: 320px; max-height: min(360px, 60vh); display: flex; flex-direction: column; padding: 6px; box-sizing: border-box; border-radius: 14px; background: var(--card, #fff); box-shadow: 0 1px 2px rgba(20,20,22,.06), 0 18px 48px rgba(20,20,22,.18); }
.vb-pick-q { height: 34px; margin: 0 0 4px; padding: 0 10px; border: 0; border-bottom: 1px solid color-mix(in srgb, var(--ink) 8%, transparent); background: none; color: var(--ink); font: 400 13.5px var(--sans); outline: none; -webkit-appearance: none; appearance: none; }
.vb-pick-rows { overflow: auto; scrollbar-width: thin; display: grid; }
.vb-pick-h { padding: 8px 10px 3px; color: var(--ink-4); font-size: 11.5px; }
.vb-pick-rows button { text-align: left; border: 0; background: none; border-radius: 8px; padding: 7px 10px; color: var(--ink); font: 13.5px var(--sans); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vb-pick-rows button b { font-weight: 500; }
.vb-pick-rows button[aria-selected="true"], .vb-pick-rows button:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.vb-pick-rows button[data-on] b { font-weight: 650; }
.vb-make { display: flex; align-items: center; gap: 6px; margin: 16px 0 0; animation: vb-make-in .5s ease .25s both; transition: opacity .2s, transform .2s; }
.vb-make[hidden] { display: none; }
.vb-make.out { opacity: 0; transform: translateY(-3px); pointer-events: none; }
.vb-make button { height: 30px; padding: 0 14px; border: 1px solid var(--line-2, #d3d1ca); border-radius: 99px; background: none; color: var(--ink-2, #44434a); font-size: 13px !important; font-weight: 550 !important; cursor: pointer; transition: background .15s, border-color .15s, color .15s; }
.vb-make button:hover, .vb-make button:focus-visible { background: var(--ink, #141416); border-color: var(--ink, #141416); color: var(--page, #fff); outline: none; }
.vb-make span { margin-left: 6px; font-size: 12.5px; color: var(--ink-4, #a3a2a8); }
@keyframes vb-make-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
.bd-slides .bd-blkhead { margin-bottom: 14px; }
.bd-slides[data-view="slides"] .bd-deck, .bd-slides[data-view="outline"] .bd-viewer { display: none; }
.bd-views { display: inline-flex; margin-left: 10px; padding: 2px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 6%, transparent); }
.bd-view { height: 22px; padding: 0 10px; border: 0; border-radius: 99px; background: none; color: var(--soft, inherit); font: 500 11.5px/1 inherit; cursor: pointer; }
.bd-view[aria-pressed="true"] { background: var(--page); color: var(--ink); box-shadow: 0 0 0 1px var(--line); }
.bd-viewer { color: var(--ink); }
.bd-slides.ProseMirror-selectednode { outline: none; }
.bd-doc .bd-deck { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 22px; }
.bd-slide { position: relative; display: flex; flex-direction: column; gap: 6px; }
.bd-slide-face { position: relative; display: flex; aspect-ratio: 16 / 9; border-radius: 14px; overflow: hidden; background: var(--card, #fff); box-shadow: 0 0 0 1px var(--line, #e6e5e1), 0 1px 2px rgba(20,20,22,.04), 0 10px 28px -18px rgba(20,20,22,.18); }
.bd-slide-face.bd-flash { animation: bd-slide-flash 1.8s ease 1; }
@keyframes bd-slide-flash { 0% { box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #f0612e) 55%, transparent), 0 10px 28px -18px rgba(20,20,22,.18); } 100% { box-shadow: 0 0 0 1px var(--line, #e6e5e1), 0 10px 28px -18px rgba(20,20,22,.18); } }
.bd-slide-text { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 12px; padding: 40px 44px 44px; }
.bd-slide-n { position: absolute; left: 18px; bottom: 14px; font: 500 11px var(--mono); color: var(--ink-4, #a3a2a8); font-style: normal; }
.bd-slide textarea { width: 100%; box-sizing: border-box; border: 0; border-radius: 8px; background: none; color: var(--ink); padding: 2px 6px; margin-left: -6px; resize: none; outline: none; overflow: hidden; }
.bd-slide textarea:focus { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.bd-slide textarea::placeholder { color: var(--ink-4); }
.bd-slide textarea[data-k="title"] { font: 650 27px/1.18 var(--sans); letter-spacing: -.02em; }
.bd-slide-body, .bd-slide textarea.bd-slide-edit { font: 16px/1.5 var(--sans); color: var(--ink-2, #44434a); }
.bd-slide-body { border-radius: 8px; padding: 2px 6px; margin-left: -6px; cursor: text; outline: none; }
.bd-slide-body:hover, .bd-slide-body:focus-visible { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.bd-slide-body[data-empty="1"] { color: var(--ink-4); opacity: 0; transition: opacity .15s; }
.bd-slide:hover .bd-slide-body[data-empty="1"], .bd-slide-body[data-empty="1"]:focus-visible { opacity: 1; }
.bd-slide-body p { margin: 0 0 .3em; } .bd-slide-body ul, .bd-slide-body ol { margin: 0; padding-left: 1.15em; } .bd-slide-body ul { list-style: disc; } .bd-slide-body li { margin: .15em 0; }
.bd-slide-pic { flex: 0 0 42%; border: 0; padding: 0; margin: 0; background: color-mix(in srgb, var(--ink) 5%, transparent); cursor: zoom-in; overflow: hidden; }
.bd-slide-pic img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .4s; }
.bd-slide-pic:hover img { transform: scale(1.03); }
.bd-slide-face.pic .bd-slide-text { padding-right: 28px; }
.bd-slide textarea.bd-slide-notes { font: 13px/1.5 var(--sans); color: var(--ink-3, #75747b); padding: 3px 8px; margin-left: -8px; }
.bd-slide textarea.bd-slide-notes:placeholder-shown { opacity: 0; transition: opacity .15s; }
.bd-slide:hover textarea.bd-slide-notes:placeholder-shown, .bd-slide textarea.bd-slide-notes:focus { opacity: 1; }
.bd-slide .bd-x { top: 10px; right: 10px; }
.bd-slide:hover .bd-x { opacity: 1; }
.bd-slide.add { align-items: center; }
.bd-slide.add .bd-addf { margin-top: 0; }
.bd-slides:hover .bd-addf { opacity: 1; }
.vb-outline .ol-slides button { display: flex; gap: 9px; }
.vb-outline .ol-slides i { flex: none; width: 1.4em; text-align: right; font: 500 11px/1.75 var(--mono); font-style: normal; color: var(--ink-4); }
/* a deck's own heading says nothing the slides don't */
.vb[data-making="deck"] .bd-doc h2:has(+ .bd-slides) { display: none; }
@media (max-width: 1180px) { .vb-outline { display: none; } }
@media (max-width: 640px) { .bd-slide-text { padding: 24px 22px 30px; gap: 8px; } .bd-slide textarea[data-k="title"] { font-size: 20px; } .bd-slide-body, .bd-slide textarea.bd-slide-edit { font-size: 14px; } .bd-slide-pic { flex-basis: 36%; } .vb-make span { display: none; } }
@media (max-width: 640px) { .vb-docwrap { padding: 76px 20px 240px; } .vb-title { font-size: 27px; } .bd-board.tall .bd-frames { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (prefers-reduced-motion: reduce) { .vb *, .vb *::before { animation: none !important; transition: none !important; } }
${STUDIO_CSS}
${BLOCKS_CSS}
</style>`)
  // the room (12-02): dark, the work lit on its stage, the voice's light in the room; last, so it has the final word
  document.head.insertAdjacentHTML("beforeend", `<style id="vb-room-css">${ROOM_CSS}</style>`)
}

/* ---------- the room (Shane, 12-02: "an animated audio-visual experience, not a UI experience"). Dark, so what's made is
   what's lit: the stage, and the brief on it as a page. Before anything is up there is no stage at all, only the voice's
   light and its words in the middle of the room; the first view brings the stage up and the voice steps down under it.
   The agent thinking out loud (a choice, a sketch, a table) floats over the stage in glass, which dims behind
   it: never on the stage, so it's never taken for the work. ---------- */
const ROOM_CSS = `
/* the agent's thinking drifting through the room (drift): small, dotted, in the ink's quiet tones and gone in a few
   seconds, so it's never taken for the work; tapped, it opens the map in What's working */
.vb-thoughts { position: absolute; right: 28px; top: 76px; z-index: 6; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; max-width: min(340px, 40vw); }
.vb-thought { pointer-events: auto; display: inline-flex; align-items: baseline; gap: 7px; max-width: 100%; padding: 6px 12px 7px; border-radius: 999px; border: 1px dashed color-mix(in oklab, var(--ink) 28%, transparent); background: color-mix(in oklab, var(--page) 82%, transparent); backdrop-filter: blur(10px); color: color-mix(in oklab, var(--ink) 72%, transparent); font: 13px/1.25 var(--sans, inherit); text-align: left; cursor: pointer; opacity: 0; animation: vb-thought-in 700ms cubic-bezier(.2,.7,.2,1) var(--d, 0ms) forwards, vb-thought-out 900ms ease-in calc(var(--d, 0ms) + 6500ms) forwards; }
.vb-thought i { font-style: normal; font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase; color: color-mix(in oklab, var(--ink) 45%, transparent); }
.vb-thought[data-kind="question"] { border-style: dotted; }
.vb-thought[data-kind="tension"] i { color: color-mix(in oklab, var(--brand) 70%, var(--ink)); }
@keyframes vb-thought-in { from { opacity: 0; transform: translateY(10px) scale(.96); filter: blur(4px); } to { opacity: 1; transform: none; filter: none; } }
@keyframes vb-thought-out { to { opacity: 0; transform: translateY(-14px); filter: blur(3px); } }
.vb-think { margin: 18px 36px 8px; }
.vb-work-x { margin-left: auto; align-self: center; }
.vb-think[hidden] { display: none; }
/* the app's own tokens (index.html :root): its page, ink, lines, Geist and the workspace's brand, so Ideate reads as
   part of the app (12-02, Shane: "the colours don't match the rest of the app"). The thread is the ink. */
.vb { --vb-hue: var(--brand); --thread: 20, 20, 22; --lv: var(--mic, 0); background: var(--page); color: var(--ink); color-scheme: light; }
.vb[data-state="speaking"] { --lv: var(--out, 0); --thread: 68, 67, 74; }
.vb::backdrop { background: var(--page); }
/* the room and the stage never scroll, even when something inside them is scrolled into view (overflow: hidden
   still lets a script scroll them; clip doesn't) */
.vb, .vb-stage { overflow: clip; }
.vb::before { content: none; }
.vb-outline { display: none; }
/* the stage */
.vb-stage { position: absolute; left: 246px; right: 26px; top: 64px; bottom: 178px; z-index: 1; border-radius: 18px; overflow: hidden; background: var(--card); box-shadow: 0 0 0 1px var(--line), var(--shadow); transition: opacity .7s cubic-bezier(.16,1,.3,1), transform .7s cubic-bezier(.16,1,.3,1), filter .45s, left .4s, right .4s; }
.vb.bare .vb-stage { opacity: 0; transform: translateY(24px) scale(.96); pointer-events: none; }
.vb.musing .vb-stage { opacity: .4; filter: blur(2px); transform: scale(.985); }
.vb-paper { inset: 0; }
.vs-slot[data-kind="brief"] { background: var(--card); color: var(--ink); }
.vs-slot[data-kind="brief"] .vb-docwrap { padding: 56px 40px 140px; }
.vs-slot[hidden] { display: none !important; }
.vs-slot[data-kind="deck"] { display: grid; place-items: center; background: var(--col); }
.vb-deckedit { position: absolute; top: 18px; right: 18px; height: 30px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--line-2); background: var(--card); color: var(--ink-2); box-shadow: var(--shadow); font: 500 12.5px var(--sans); cursor: pointer; }
.vb-deckedit:hover { border-color: var(--ink-4); color: var(--ink); }
.vb-deckview { width: min(90%, calc((100dvh - 300px) * 16 / 9)); }
/* the AI component library's colours follow the room: its :root names resolve against the page's own ink, which is
   the light theme's outside this dark room, so they're named again here, where the room's ink is */
.vb .ai-root { --background: var(--page); --foreground: var(--ink); --card-foreground: var(--ink); --popover: var(--card); --popover-foreground: var(--ink); --secondary: var(--col); --secondary-foreground: var(--ink); --muted: var(--col); --muted-foreground: var(--ink-3); --ai-hover: color-mix(in srgb, var(--ink) 6%, transparent); --border: var(--line); --input: var(--line-2); --ring: var(--ink-4); color: var(--ink); }
.vs-rail .vs-wh { font: 600 10.5px var(--sans); letter-spacing: .09em; }
.vs-slot[data-kind="work"] { overflow: auto; }
.vs-slot[data-kind="work"] .vb-procs { padding: 8px 36px 40px; max-width: 760px; }
.vs-slot[data-kind="agent"] .vb-chat { position: absolute; inset: 0; max-height: none; overflow: auto; padding: 18px 40px 40px; border: 0; }
/* work in the background, under the views */
.vb.bare .vs-rail:has(.vb-work:not([hidden]), .vb-tasks.on, .vs-work:not([hidden])) { opacity: 1; pointer-events: auto; }
.vs-rail .vb-tasks { display: grid; gap: 2px; }
.vs-rail .vb-tasks:empty { display: none; }
.vs-rail .vb-job, .vs-rail .vb-work { margin: 0; border: 0; background: none; border-radius: 10px; }
.vs-rail .vb-job, .vs-rail .vb-work-h { padding: 8px 10px; gap: 8px; }
.vs-rail .vb-job-t b, .vs-rail .vb-work-t b { font-size: 12.5px; font-weight: 500; color: var(--ink-2); }
.vs-rail .vb-job-t small, .vs-rail .vb-work-t small { font-size: 11.5px; color: var(--ink-4); }
.vs-rail .vb-work-s, .vs-rail .vb-job i { display: none; }
.vs-rail .vb-work-h button, .vs-rail .vb-job .vb-tk-x { height: 22px; padding: 0 8px; font-size: 11.5px !important; }
.vs-rail .vb-work .vb-chat { display: none; }
/* the voice: in the middle of an empty room, under the stage once there's one */
.vb-dock { background: none; padding: 0 20px 24px; z-index: 4; transition: bottom .9s cubic-bezier(.16,1,.3,1), transform .9s cubic-bezier(.16,1,.3,1); }
.vb.bare .vb-dock { bottom: 50%; transform: translateY(58%); gap: 18px; }
/* the agent's thinking clears the voice and what the agent is doing (room above the dock, more when its steps show);
   in the empty room the voice steps down while something is shown, so the two never sit on each other */
.vb:has(.vb-tools.on) .vb-layer { padding-bottom: 262px; }
.vb.bare.musing .vb-dock { bottom: 0; transform: none; gap: 10px; }
.vb.bare.musing .vb-hello { display: none !important; }
.vb-thread { position: relative; width: min(460px, 70vw); height: 46px; flex: none; pointer-events: none !important; transition: width .9s cubic-bezier(.16,1,.3,1), height .9s cubic-bezier(.16,1,.3,1); }
.vb-thread-c { position: absolute; left: 0; }
.vb:not(.bare) .vb-thread { width: min(300px, 50vw); height: 22px; }
/* with a view up: the words, the thread and what they type sit in the band under the stage; the agent's steps sit
   in the corner under the views, so they never push the words onto the stage */
.vb:not(.bare) .vb-dock { gap: 4px; padding-bottom: 12px; }
.vb:not(.bare) .vb-cap { font-size: 16px; }
.vb:not(.bare) .vb-say { height: 30px; font-size: 15px; padding: 4px 0; }
/* empty, it's one line whatever height it last grew to (it grows in the empty room's larger type) */
.vb-say:placeholder-shown { height: 52px !important; }
.vb:not(.bare) .vb-say:placeholder-shown { height: 30px !important; }
.vb:not(.bare) .vb-tools { position: absolute; left: 18px; bottom: 16px; width: 220px; }
.vb-glow { display: none; }
/* no composer: what they type is written in the room, centred, where the words are */
.vb-call, .vb-barwrap { width: min(680px, 100%); }
.vb-bar, .vb-bar:focus-within { width: 100%; padding: 0; gap: 6px; border: 0; border-radius: 0; background: none; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.vb-say { text-align: center; height: 34px; padding: 6px 0; font: 17px/1.4 var(--sans); color: var(--ink); caret-color: var(--brand); }
.vb-say::placeholder { color: var(--ink-4); }
.vb.bare .vb-say { font: 500 clamp(22px, 2.2vw, 30px)/1.3 var(--sans); letter-spacing: -.02em; height: 52px; }
.vb.bare .vb-say::placeholder { font: 14px var(--sans); color: var(--ink-4); }
.vb-acts { justify-content: center; gap: 4px; min-height: 30px; opacity: .55; transition: opacity .3s; }
.vb-dock:hover .vb-acts, .vb-acts:focus-within { opacity: 1; }
.vb-acts .vb-gap { display: none; }
.vb-tool, .vb-orb, .vb-send { width: 30px; height: 30px; margin: 0; }
.vb-orb .vb-ring { display: none; }
.vb-orb .vb-core, .vb[data-state] .vb-orb .vb-core { background: none !important; color: var(--ink-3); }
.vb-orb:hover .vb-core, .vb[data-state] .vb-orb:hover .vb-core { color: var(--ink) !important; background: rgba(20,20,22,.06) !important; }
.vb[data-state="listening"] .vb-orb .vb-core, .vb[data-state="speaking"] .vb-orb .vb-core, .vb[data-state="thinking"] .vb-orb .vb-core { color: rgb(var(--thread)); }
.vb-send { background: none; color: var(--ink); border: 1px solid var(--line-2); }
.vb-send:disabled { display: none; }
.vs-addbrief { align-self: start; margin: -14px 0 0 8px; border: 0; background: none; color: var(--ink-4); font: 500 12.5px var(--sans); cursor: pointer; padding: 6px 10px; border-radius: 8px; }
.vs-addbrief:hover { color: var(--ink); background: rgba(20,20,22,.04); }
.vs-addbrief[hidden] { display: none; }
.vb-write { display: none; pointer-events: auto; border: 0; background: none; color: var(--ink-4); font: 13px var(--sans); cursor: pointer; padding: 4px 8px; border-radius: 6px; margin-top: 6px; }
.vb-write:hover { color: var(--ink-2); }
.vb.bare:not(.musing) .vb-write { display: block; }
.vb-hello { display: none; margin: 0 0 6px; font: 650 clamp(30px, 3.4vw, 46px)/1.1 var(--sans); letter-spacing: -.035em; color: var(--ink); text-align: center; }
.vb.bare .vb-dock:not(:has(.vb-cap.on)):not(:has(.vb-say:not(:placeholder-shown))) .vb-hello { display: block; animation: vs-rise 1.2s cubic-bezier(.16,1,.3,1) both; }
@keyframes vs-rise { from { opacity: 0; transform: translateY(10px); filter: blur(8px); } to { opacity: 1; transform: none; filter: none; } }
/* the agent's words in the ink, theirs small and grey: one voice speaking, one being heard */
.vb-cap { font: 500 17px/1.4 var(--sans); letter-spacing: -.01em; max-width: 760px; max-height: 2.9em; }
.vb.bare .vb-cap { font: 500 clamp(24px, 2.5vw, 34px)/1.25 var(--sans); letter-spacing: -.025em; max-height: 4em; max-width: 820px; }
.vb-cap[data-who="you"], .vb-cap[data-who="hearing"], .vb.bare .vb-cap[data-who="you"], .vb.bare .vb-cap[data-who="hearing"] { color: var(--ink-3); font: 15px/1.45 var(--sans); }
.vb-plan { background: var(--card); border-color: var(--line); }
/* a view being made: big in the middle until its first piece is drawn, then a tag in the corner */
.vb-making { position: absolute; inset: 0; z-index: 2; display: grid; place-content: center; justify-items: center; gap: 10px; padding: 40px; text-align: center; pointer-events: none; transition: inset .7s cubic-bezier(.16,1,.3,1), opacity .4s; }
.vb-making b { font: 600 clamp(22px, 2.4vw, 30px)/1.2 var(--sans); letter-spacing: -.025em; color: var(--ink); }
.vb-making small { max-width: 520px; font: 14px/1.5 var(--sans); color: var(--ink-3); }
.vb-making i { width: 180px; height: 1px; background: linear-gradient(90deg, transparent, rgb(var(--thread)), transparent) no-repeat; background-size: 40% 100%; animation: vb-sweep 1.8s cubic-bezier(.45,0,.55,1) infinite; opacity: .8; }
@keyframes vb-sweep { from { background-position: -60% 0; } to { background-position: 160% 0; } }
.vb-making.drawn { inset: auto auto 16px 16px; display: flex; align-items: center; gap: 10px; padding: 7px 12px; border-radius: 999px; background: color-mix(in srgb, var(--card) 88%, transparent); box-shadow: 0 0 0 1px var(--line), var(--shadow); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.vb-making.drawn b { font: 500 12.5px var(--sans); font-style: normal; color: var(--ink-2); }
.vb-making.drawn small { display: none; }
.vb-making.drawn i { width: 36px; }
.vb-making.out { opacity: 0; }
.vb-run { width: min(420px, 80vw); margin-top: 8px; text-align: left; pointer-events: auto; }
.vb-run:empty { display: none; }
.vb-making.drawn .vb-run { display: none; }
/* the agent thinking out loud: over the stage, in glass, never on it */
.vb-layer, .vb-layer:has(> :not(.out)) { pointer-events: none; }
.vb-layer > * { pointer-events: auto; }
.vb-layer { z-index: 3; place-items: center; grid-template-rows: auto auto; align-content: center; padding: 72px 24px 214px; }
.vb-layer > * { grid-area: 2 / 1; max-height: calc(100dvh - 300px); }
.vb-layer:has(> :not(.out)) { background: none; }
.vb-layer > * { position: relative; border-radius: 18px; box-shadow: 0 0 0 1px var(--line), var(--shadow-pop) !important; }
.vb-layer::after { content: "Thinking out loud"; grid-area: 1 / 1; justify-self: center; margin-bottom: 14px; font: 600 10.5px var(--sans); letter-spacing: .09em; text-transform: uppercase; color: var(--ink-4); opacity: 0; transition: opacity .3s; pointer-events: none; }
.vb-layer:has(> :not(.out))::after { opacity: .85; }
/* the people and the panels at the edges */
.vb-side { background: var(--rail); border-right: 1px solid var(--line); z-index: 7; box-shadow: var(--shadow-pop); }
.vb.side .vb-paper, .vb.script .vb-paper { left: 0; right: 0; }
.vb.side .vb-dock, .vb.side .vb-layer { left: 0; }
.vb.side .vb-top { z-index: 8; }
.vb-side { animation: vs-drawer .35s cubic-bezier(.16,1,.3,1); }
@keyframes vs-drawer { from { transform: translateX(-24px); opacity: 0; } }
.vb.script .vb-stage { right: 388px; }
.vb-script { background: var(--card); border-left: 1px solid var(--line); }
@media (max-width: 900px) {
  .vb-stage, .vb.script .vb-stage { left: 10px; right: 10px; top: 120px; bottom: 176px; border-radius: 18px; }
  .vs-rail { top: 62px; bottom: auto; left: 10px; right: 10px; width: auto; height: 50px; display: block; overflow-x: auto; scrollbar-width: none; }
  .vs-rail .vs-list { display: flex; gap: 4px; }
  .vs-rail .vs-list li { flex: none; max-width: 170px; }
  .vs-item[aria-current="true"]::before { display: none; }
  .vs-t small, .vs-rail .vs-work, .vs-rail .vb-tasks, .vs-rail .vb-work { display: none !important; }
  .vb-layer { padding-bottom: 200px; }
  .vv-h { flex-wrap: wrap; gap: 2px 10px; padding: 18px 18px 0; }
  .vv-h h2 { font-size: 18px; }
}
@media (prefers-reduced-motion: reduce) { .vb-thread { transition: none; } }
`
