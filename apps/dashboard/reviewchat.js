// The chat beside a stop's files (12-03, Shane: "for non media files ready for review ... a chat ui narrow design
// responsive, built to quickly iterate with a general agent on the given asset(s) in view"). The General agent gets the
// file(s) in view with the chat's first message, in its chat's folder (media/NAME), and edits them there; after each turn
// they're read back, and one that changed is the chat's version of it, shown beside the original (review.js From chat).
// Approve sends that version on with the decision. One chat per stop, kept in this browser under the stop's key; it's an
// ordinary chat, on the Chats page too.
//   reviewChat({ key, project, step, files: [{ name, url, kind, text? }], onVersions(map name -> text), onTurn() })
//     -> { el, mount(slot), versions: Map, running(), close() }
// The Chats page's module is loaded only here, by a name the guest build doesn't follow: a client's link has no chat.
import { BASE, LOCAL, authHeader, state } from "/base.js"
import { toast } from "/ui.js"

const CHATS = "/chats.js"
/** the name an attachment is given in the chat's folder (cloud harness/computer.ts safe) */
export const folderName = (name) => String(name).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(0, 80) || "file"
const kept = (key) => { try { return JSON.parse(localStorage.getItem(`rv-chat:${key}`) || "null") } catch { return null } }
const keep = (key, v) => { try { localStorage.setItem(`rv-chat:${key}`, JSON.stringify(v)) } catch {} }

/** a text file of the chat's folder as it is now, or null (never the browser's copy: the route caches for minutes) */
async function readBack(ref, name) {
  const path = `/v1/chats/${encodeURIComponent(ref.bot)}/${encodeURIComponent(ref.id)}/file?${new URLSearchParams({ path: `media/${folderName(name)}` })}`
  const once = () => fetch(BASE + path, { cache: "no-store", credentials: LOCAL ? "same-origin" : "include", headers: { ...(state.ws ? { "x-raea-workspace": state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) } }).catch(() => null)
  // a dropped connection is asked again once (the chat's stream often drops with it); a file not there is null
  const res = (await once()) ?? (await new Promise((r) => setTimeout(r, 1500)).then(once))
  return res?.ok ? await res.text() : null
}

/** what the agent is told with the chat's first message: the project, the stop, the files and where they are */
function intro(o) {
  const here = o.files.filter((f) => typeof f.text === "string"), linked = o.files.filter((f) => typeof f.text !== "string")
  const head = `I'm reviewing the project “${o.project.title}” (id ${o.project.id}), stopped for sign-off at “${o.step || "its check"}”.`
  const files = [
    here.length ? `In view, in your folder: ${here.map((f) => `${f.name} (media/${folderName(f.name)})`).join(", ")}.` : "",
    linked.length ? `In view, to download if you need to look: ${linked.map((f) => `${f.name} (${f.url})`).join(", ")}.` : "",
  ].filter(Boolean).join(" ")
  const how = here.length
    ? `When I ask for a change, make it in that file, in place (keep its name and its format), and say in a line or two what you changed.`
    : `Answer what I ask about them; if I ask for a change, say what you'd change, and make a file only if I ask for one.`
  return [`${head} ${files}`, `${how} Don't approve or answer the project's check, and don't message its agent: I decide in the review.`].join("\n\n")
}

export function reviewChat(o) {
  const el = Object.assign(document.createElement("div"), { className: "rv-chat" })
  el.innerHTML = `<div class="rv-chatlog" id="rv-chatlog"><div class="rv-chatturns"></div></div><div class="rv-chatbox"></div>`
  const log = el.querySelector(".rv-chatlog"), turnsEl = el.querySelector(".rv-chatturns"), boxEl = el.querySelector(".rv-chatbox")
  const was = kept(o.key)
  const c = { el, versions: new Map(), shut: false }
  let th = null, cmp = null, ref = was?.bot && was?.id ? { bot: was.bot, id: was.id } : null, busy = false
  const names = o.files.map((f) => f.name)
  // a chat with nothing in it yet says what it's for (review.css .rv-chat.fresh)
  const editing = o.files.some((f) => typeof f.text === "string")
  log.dataset.empty = editing ? "Ask for a change and the General agent makes it in a copy of the file. It shows beside the original, and you approve the version you want." : "Ask the General agent about what's in view: what works, what to change, how to say it in a comment."
  const fresh = () => el.classList.toggle("fresh", !(th?.turns?.()?.length))
  // the log follows what's said unless the person scrolled up to read (a turn grows in one draw by more than a screen)
  let pinned = true
  log.addEventListener("scroll", () => { pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 80 }, { passive: true })
  const stick = () => { if (pinned) log.scrollTop = 1e9 }
  // (the turns are drawn by React a moment after the thread says they changed: followed as they grow)
  const grows = typeof ResizeObserver === "function" ? new ResizeObserver(() => stick()) : null
  grows?.observe(turnsEl)

  /** the files as the chat has them: a changed one is the chat's version. Read when a turn ends, however it's seen
   *  to end: its stream, or the thread going quiet (a stream that dropped is watched again by chats.js, and its ask
   *  can end long after the agent did) */
  let checking = null, again = false, poll = 0
  // while a turn runs its files are read every few seconds too: an edit shows as it's made, and a turn whose end this
  // page never hears of still shows its edit (at most ten minutes of it)
  const watch = (on) => { clearInterval(poll); poll = 0; if (on && !c.shut) { const until = Date.now() + 600_000; poll = setInterval(() => (Date.now() > until ? watch(false) : check()), 6000) } }
  function check() {
    if (checking) { again = true; return checking }
    checking = look().finally(() => { checking = null; if (again) { again = false; check() } })
    return checking
  }
  async function look() {
    if (!ref || c.shut) return
    const now = await Promise.all(o.files.map(async (f) => [f.name, await readBack(ref, f.name)]))
    let moved = false
    for (const [name, text] of now) {
      const orig = o.files.find((f) => f.name === name)?.text
      if (text === null || orig === undefined) continue
      if (text !== orig && c.versions.get(name) !== text) { c.versions.set(name, text); moved = true }
      if (text === orig && c.versions.has(name)) { c.versions.delete(name); moved = true }
    }
    if (moved) o.onVersions?.(c.versions)
  }

  async function send(text) {
    if (busy || c.shut) return
    busy = true
    try {
      let files = []
      if (!ref) {
        // the first message: the files in view go up with it, each as it is now
        const blobs = o.files.filter((f) => typeof f.text === "string").map((f) => new File([f.text], folderName(f.name), { type: f.kind === "playable" ? "text/html" : "text/plain" }))
        const mod = await import(CHATS)
        files = await mod.upload(blobs, null)
        text = `${intro(o)}\n\n${text}`
      }
      pinned = true
      const said = th.ask(text, files)
      watch(true)
      // the chat's id comes with the turn's first event: kept at once, so a page closed mid-turn finds it again
      const keepRef = () => { const r = th.ref(); if (r && (!ref || r.id !== ref.id)) { ref = r; keep(o.key, { ...r, names }) } }
      const t = setInterval(keepRef, 400)
      await said
      clearInterval(t)
      keepRef()
      if (!th.running()) watch(false)
      await check()
    } catch (e) {
      toast(`The chat couldn't take that: ${e.message}`)
    } finally {
      busy = false
      cmp?.set({ running: th?.running() ?? false })
    }
  }

  ;(async () => {
    const mod = await import(CHATS)
    if (c.shut) return
    let was = false
    th = mod.thread(turnsEl, { bot: ref?.bot ?? null, id: ref?.id ?? null, onChange: () => {
      stick()
      fresh()
      const now = th?.running() ?? false
      cmp?.set({ running: now })
      if (!ref && th?.ref()?.id) { ref = th.ref(); keep(o.key, { ...ref, names }) }
      if (was && !now) { watch(false); check() }
      was = now
      o.onTurn?.()
    } })
    cmp = mod.composerIn(boxEl, {
      placeholder: editing ? "Ask for a change" : "Ask about what's in view",
      hint: "The General agent, in a chat of its own",
      running: false,
      onStop: () => th?.stop(),
      onSend: (t) => void send(t),
    })
    fresh()
    if (ref) { await th.load().catch(() => {}); fresh(); stick(); await check() }
  })().catch((e) => { el.querySelector(".rv-chatbox").textContent = `The chat didn't load: ${e.message}` })

  return Object.assign(c, {
    /** put the chat where `slot` is (the side panel is drawn again with each redraw; the chat stays the same element) */
    mount(slot) { if (slot && slot !== el) slot.replaceWith(el); requestAnimationFrame(stick) },
    running: () => !!th?.running() || busy,
    close() { c.shut = true; grows?.disconnect(); watch(false); th?.close(); cmp?.close(); el.remove() },
  })
}
