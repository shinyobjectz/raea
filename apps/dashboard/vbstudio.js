// Ideate's preproduction pieces in the composer (Shane 11-24): concepts side by side to pick from, the script with its
// read time, files dropped or pasted onto the page, and the script read aloud at pace and timed.
//   const c = conceptCards(layer, { question, concepts, refs })  -> { done (the picked concept or null), close, pick(said) }
//   scriptMd(lines, seconds) -> the brief's Script section;  fitLine(lines, seconds) -> "62 words · about 25 s of 30"
//   dropFiles(el, onFiles)    files dragged onto el or pasted while the page is up; returns a stop()
//   timedRead(live, text, onDone)  speaks text once the voice is quiet and measures it from first word to last sound
import { esc } from "/app.js"
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

export const WORDS_PER_SECOND = 2.5
export const wordsOf = (lines) => (Array.isArray(lines) ? lines : []).reduce((n, l) => n + String(l?.says ?? "").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length, 0)
export function fitLine(lines, seconds) {
  const w = wordsOf(lines)
  const t = Math.round(w / WORDS_PER_SECOND)
  return `${w} word${w === 1 ? "" : "s"} · about ${t} s read at pace${Number(seconds) ? ` of ${Number(seconds)} s` : ""}`
}
/** the Script section: each line with who says it and what's seen, then its read time */
export function scriptMd(lines, seconds) {
  const rows = (Array.isArray(lines) ? lines : []).filter((l) => String(l?.says ?? "").trim()).slice(0, 80).map((l) => {
    const who = String(l.who ?? "").trim()
    const vis = String(l.visual ?? "").trim()
    return `${who ? `**${who.replace(/\*/g, "")}:** ` : ""}${String(l.says).trim()}${vis ? ` *(${vis.replace(/[*()]/g, "")})*` : ""}`
  })
  return [...rows, `*${fitLine(lines, seconds)}*`].join("\n\n")
}

export function conceptCards(host, { question = "", concepts = [], refs = [] } = {}) {
  const list = concepts.filter((c) => c?.title).slice(0, 3)
  const el = document.createElement("div")
  el.className = "ch vb-cc"
  el.setAttribute("role", "dialog")
  el.setAttribute("aria-label", question || "Pick a concept")
  const pic = (c) => refs.find((r) => r.id === c.ref)?.image
  el.innerHTML = `<div class="ch-q"><b>${esc(question || "Which way?")}</b><button type="button" class="ch-x" aria-label="Not now">×</button></div>
    <div class="vb-cc-row">${list.map((c, k) => `<button type="button" class="vb-cc-o" data-k="${k}" aria-pressed="false">
      ${pic(c) ? `<span class="vb-cc-pic"><img src="${esc(pic(c))}" alt="" referrerpolicy="no-referrer"></span>` : ""}
      <b>${esc(c.title)}</b><span>${esc(c.idea ?? "")}</span>
      ${c.look ? `<small><i>Look</i>${esc(c.look)}</small>` : ""}${c.hook ? `<small><i>Opens</i>${esc(c.hook)}</small>` : ""}</button>`).join("")}</div>`
  host.append(el)
  let resolve, finished = false
  const done = new Promise((r) => (resolve = r))
  const finish = (v) => {
    if (finished) return
    finished = true
    el.classList.add("out")
    setTimeout(() => el.remove(), still() ? 0 : 200)
    resolve(v)
  }
  el.querySelectorAll(".vb-cc-o").forEach((b) => (b.onclick = () => {
    b.setAttribute("aria-pressed", "true")
    setTimeout(() => finish(list[Number(b.dataset.k)]), still() ? 0 : 160)
  }))
  el.querySelector(".ch-x").onclick = () => finish(null)
  return {
    done,
    close: () => finish(null),
    /** a pick said aloud: the concept it names, or first, second, third */
    pick(said) {
      const s = String(said).toLowerCase()
      const hit = list.find((c) => s.includes(c.title.toLowerCase())) ?? (/\b(first|one)\b/.test(s) ? list[0] : /\b(second|two|middle)\b/.test(s) ? list[1] : /\b(third|three|last)\b/.test(s) ? list[list.length - 1] : null)
      if (hit) finish(hit)
      return !!hit
    },
  }
}

/** files dragged onto the page or pasted into it (not into a text field that takes them) */
export function dropFiles(el, onFiles) {
  let depth = 0
  const has = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files")
  const over = (e) => { if (!has(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy" }
  const enter = (e) => { if (!has(e)) return; depth++; el.classList.add("vb-dropping") }
  const leave = (e) => { if (!has(e)) return; depth = Math.max(0, depth - 1); if (!depth) el.classList.remove("vb-dropping") }
  const drop = (e) => {
    if (!has(e)) return
    e.preventDefault()
    depth = 0
    el.classList.remove("vb-dropping")
    const fs = [...(e.dataTransfer.files ?? [])]
    if (fs.length) onFiles(fs)
  }
  const paste = (e) => {
    const fs = [...(e.clipboardData?.files ?? [])]
    if (!fs.length) return
    e.preventDefault()
    onFiles(fs)
  }
  el.addEventListener("dragover", over)
  el.addEventListener("dragenter", enter)
  el.addEventListener("dragleave", leave)
  el.addEventListener("drop", drop)
  el.addEventListener("paste", paste)
  return () => { for (const [k, f] of [["dragover", over], ["dragenter", enter], ["dragleave", leave], ["drop", drop], ["paste", paste]]) el.removeEventListener(k, f) }
}

/** the script read in the live voice once it's quiet: seconds from its first word to its last sound */
export function timedRead(live, text, onDone) {
  const r = { phase: "wait", t0: 0, start: 0 }
  const go = () => { r.phase = "on"; r.start = performance.now(); live.say(` ${text}`); live.end() }
  if (!live.speaking()) go()
  return {
    /** the voice's words as they're heard */
    spoken() { if (r.phase === "on" && !r.t0) r.t0 = performance.now() },
    /** the voice's state: quiet starts the read, quiet again ends it */
    state(st) {
      if (st !== "listening" && st !== "muted") return
      if (r.phase === "wait") return go()
      // the voice went quiet after the read began: done (from its first word, or its start if no word timings came)
      if (r.phase === "on" && performance.now() - r.start > 600) {
        r.phase = "done"
        onDone(Math.round(((performance.now() - (r.t0 || r.start)) / 1000) * 10) / 10)
      }
    },
    get done() { return r.phase === "done" },
    cancel() { r.phase = "done" },
  }
}

export const STUDIO_CSS = `
.vb-cc { width: min(860px, calc(100vw - 40px)); }
.vb-cc-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
.vb-cc-o { text-align: left; border: 0; border-radius: 16px; background: color-mix(in srgb, var(--ink) 4%, transparent); padding: 12px; cursor: pointer; display: flex; flex-direction: column; gap: 6px; font-size: 14px !important; color: var(--ink); transition: background .15s, transform .15s; }
.vb-cc-o:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.vb-cc-o[aria-pressed="true"] { background: var(--ink); color: var(--card, #fff); } .vb-cc-o[aria-pressed="true"] small, .vb-cc-o[aria-pressed="true"] span { color: inherit; opacity: .8; }
.vb-cc-o b { font-weight: 600; font-size: 15px; }
.vb-cc-o > span { color: var(--ink-2, #3c3b40); line-height: 1.4; }
.vb-cc-o small { color: var(--ink-3); font-size: 12px; line-height: 1.4; }
.vb-cc-o small i { font-style: normal; font-weight: 600; margin-right: 6px; }
.vb-cc-pic { display: block; aspect-ratio: 16 / 10; border-radius: 10px; overflow: hidden; background: color-mix(in srgb, var(--ink) 6%, transparent); }
.vb-cc-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.vb.vb-dropping .vb-paper { outline: 2px dashed color-mix(in srgb, var(--ink) 30%, transparent); outline-offset: 8px; border-radius: 12px; }
`
