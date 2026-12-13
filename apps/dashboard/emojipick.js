// The emoji picker (Shane 11-28: "make it feel like a real emoji picker ... I shouldn't have to know an https link to
// just select from and search an emoji library"): every emoji (emojidata.js, loaded when it first opens), searched by
// name and the words people use for it ("lotion" finds the lotion bottle), by group from the tabs, the ones used lately
// first, and the one under the pointer named at its foot. Automatic and an uploaded image sit beside the search; a link
// or an emoji pasted into the search can be used as it is.
//   emojiPicker(host, { auto: {html, said}, onPick(icon), onUpload() }) -> { focus(), mark(icon) }
//     onPick("") is Automatic; an emoji, or an https link pasted in
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const RECENT = "raea.emoji.recent"
const recent = () => { try { const r = JSON.parse(localStorage.getItem(RECENT) || "[]"); return Array.isArray(r) ? r.filter((x) => typeof x === "string").slice(0, 18) : [] } catch { return [] } }
const used = (e) => { try { localStorage.setItem(RECENT, JSON.stringify([e, ...recent().filter((x) => x !== e)].slice(0, 18))) } catch {} }
// each group's tab
const TAB = { Smileys: "😀", People: "👋", Nature: "🌿", Food: "🍔", Travel: "✈️", Activities: "⚽", Objects: "💡", Symbols: "🔣", Flags: "🏁" }
const COLS = 9

let data = null
/** the library: groups of {e, n (name), w (name and words, lower case)} */
async function library() {
  if (data) return data
  const { GROUPS } = await import("/emojidata.js")
  data = GROUPS.map((g) => ({ name: g.name, list: g.list.split("\n").map((l) => { const [e, n, k] = l.split("\t"); return { e, n, w: ` ${n.toLowerCase()} ${k ?? ""}` } }) }))
  return data
}
// before the library has loaded, nothing is known by name yet
const byEmoji = (e) => data?.flatMap((g) => g.list).find((x) => x.e === e) ?? null

/** what matches every word typed (each the start of a word of its name or keywords), best first */
export function search(groups, q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  const out = []
  for (const g of groups) for (const x of g.list) {
    if (!terms.every((t) => x.w.includes(` ${t}`))) continue
    const n = x.n.toLowerCase(), whole = terms.join(" ")
    const word = (t) => x.w.includes(` ${t} `) || x.w.endsWith(` ${t}`)
    // the exact name; then the words themselves, in its name, then among its keywords ("car" is the automobile before
    // the carrot); then names that start with it; the shorter name first within each; then the start of a word
    const rank = n === whole ? 0 : terms.every((t) => ` ${n} `.includes(` ${t} `)) ? 1 : terms.every(word) ? 2 : n.startsWith(whole) ? 3 : 4
    out.push({ x, rank })
  }
  return out.sort((a, b) => a.rank - b.rank || (a.rank === 1 || a.rank === 3 ? a.x.n.length - b.x.n.length : 0)).map((r) => r.x).slice(0, 240)
}
const isLink = (s) => /^https:\/\/\S+$/.test(s)
const isEmoji = (s) => !!s && [...s].length <= 8 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s) && !/[a-z0-9]/i.test(s)

export function emojiPicker(host, { auto, onPick, onUpload }) {
  style()
  let current = "", q = ""
  host.classList.add("ep")
  host.innerHTML = `<div class="ep-top"><label class="ep-find"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM21 21l-4.3-4.3"/></svg><input type="search" placeholder="Search emoji" aria-label="Search emoji" autocomplete="off" spellcheck="false"></label>
      <button type="button" class="ep-btn ep-auto" title="Automatic: ${esc(auto.said)}">${auto.html}<span>Auto</span></button>
      <button type="button" class="ep-btn ep-up" title="Upload an image"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg><span>Upload</span></button></div>
    <div class="ep-tabs" role="tablist"></div>
    <div class="ep-body" tabindex="-1"><p class="ep-none">Loading…</p></div>
    <div class="ep-foot"><span class="ep-big"></span><span class="ep-name"></span></div>`
  const input = host.querySelector(".ep-find input"), body = host.querySelector(".ep-body"), tabs = host.querySelector(".ep-tabs")
  const big = host.querySelector(".ep-big"), name = host.querySelector(".ep-name")
  const btn = (x) => `<button type="button" class="ep-e" data-e="${esc(x.e)}" data-n="${esc(x.n)}" aria-label="${esc(x.n)}" aria-pressed="${x.e === current}">${esc(x.e)}</button>`
  const foot = (e, n) => { big.textContent = e || ""; name.textContent = n || "" }
  const rest = () => { const c = current && !isLink(current) && !current.startsWith("data:") ? byEmoji(current) : null; c ? foot(c.e, c.n) : foot("", current ? (current.startsWith("data:") ? "Your image" : "An image link") : `Automatic: ${auto.said}`) }

  function draw() {
    if (!data) return
    const t = q.trim()
    if (t) {
      tabs.hidden = true
      const own = isLink(t) ? `<button type="button" class="ep-use" data-use="${esc(t)}"><img src="${esc(t)}" alt="" width="22" height="22"><span>Use this image link</span></button>` : isEmoji(t) ? `<button type="button" class="ep-use" data-use="${esc(t)}"><b>${esc(t)}</b><span>Use ${esc(t)}</span></button>` : ""
      const found = own ? [] : search(data, t)
      body.innerHTML = own || (found.length ? `<div class="ep-grid">${found.map(btn).join("")}</div>` : `<p class="ep-none">No emoji for “${esc(t)}”.<br>Paste a link to an image, or upload one.</p>`)
      body.scrollTop = 0
      const first = body.querySelector(".ep-e")
      first ? foot(first.dataset.e, first.dataset.n) : rest()
      return
    }
    tabs.hidden = false
    const r = recent().map((e) => byEmoji(e)).filter(Boolean)
    const groups = [...(r.length ? [{ name: "Recently used", key: "recent", list: r }] : []), ...data.map((g) => ({ ...g, key: g.name }))]
    tabs.innerHTML = groups.map((g) => `<button type="button" role="tab" data-tab="${esc(g.key)}" title="${esc(g.name)}">${g.key === "recent" ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' : TAB[g.name] ?? g.list[0].e}</button>`).join("")
    body.innerHTML = groups.map((g) => `<section data-g="${esc(g.key)}"><h4>${esc(g.name)}</h4><div class="ep-grid">${g.list.map(btn).join("")}</div></section>`).join("")
    onScroll()
    rest()
  }
  // the tab of the group in view
  function onScroll() {
    if (q.trim()) return
    const top = body.getBoundingClientRect().top + 8
    let on = null
    for (const s of body.querySelectorAll("section")) if (s.getBoundingClientRect().top <= top) on = s.dataset.g
    on ??= body.querySelector("section")?.dataset.g
    tabs.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === on)))
  }
  body.addEventListener("scroll", onScroll, { passive: true })
  tabs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]")
    const s = b && body.querySelector(`section[data-g="${CSS.escape(b.dataset.tab)}"]`)
    if (s) s.scrollIntoView({ block: "start" })
  })
  const pick = (x) => { if (!isLink(x)) used(x); onPick(x) }
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button")
    if (!b) return
    if (b.dataset.e) pick(b.dataset.e)
    else if (b.dataset.use) pick(b.dataset.use)
    else if (b.classList.contains("ep-auto")) onPick("")
    else if (b.classList.contains("ep-up")) onUpload()
  })
  host.addEventListener("pointerover", (e) => { const b = e.target.closest(".ep-e"); if (b) foot(b.dataset.e, b.dataset.n) })
  body.addEventListener("pointerleave", () => (q.trim() ? null : rest()))
  host.addEventListener("focusin", (e) => { const b = e.target.closest(".ep-e"); if (b) foot(b.dataset.e, b.dataset.n) })
  input.addEventListener("input", () => { q = input.value; draw() })
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); body.querySelector(".ep-use, .ep-e")?.click() }
    if (e.key === "ArrowDown") { e.preventDefault(); body.querySelector(".ep-use, .ep-e")?.focus() }
  })
  // arrows move through the grid; up from its first row goes back to the search
  body.addEventListener("keydown", (e) => {
    const b = e.target.closest(".ep-e")
    if (!b) return
    const list = [...body.querySelectorAll(".ep-e")], i = list.indexOf(b)
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key]
    if (!step) return
    e.preventDefault()
    const n = list[i + step]
    if (n) n.focus({ preventScroll: false })
    else if (step < 0) input.focus()
  })
  library().then(draw, () => (body.innerHTML = `<p class="ep-none">Couldn't load the emoji. Type or paste one in the search.</p>`))
  return {
    focus: () => { input.value = ""; q = ""; draw(); body.scrollTop = 0; input.focus() },
    mark: (icon) => {
      current = icon || ""
      host.querySelectorAll(".ep-e").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.e === current)))
      host.querySelector(".ep-auto").setAttribute("aria-pressed", String(!current))
      if (!q.trim()) rest()
    },
  }
}

let styled = false
function style() {
  if (styled) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="ep-css">
.ep { width: 352px; display: flex; flex-direction: column; padding: 0 !important; gap: 0 !important; overflow: hidden; }
.ep-top { display: flex; gap: 6px; padding: 10px 10px 8px; }
.ep-find { flex: 1; min-width: 0; position: relative; display: flex; align-items: center; }
.ep-find svg { position: absolute; left: 10px; color: var(--ink-3, #75747b); pointer-events: none; }
.ep-find input { width: 100%; height: 32px; padding: 0 10px 0 30px; border-radius: 9px; border: 1px solid var(--line, #e6e5e1); background: var(--col); color: var(--ink); font: 13px var(--sans); outline: none; }
.ep-find input:focus { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-ring); background: var(--card); }
.ep-find input::-webkit-search-cancel-button { display: none; }
.ep-btn { flex: none; height: 32px; display: inline-flex; align-items: center; gap: 6px; padding: 0 9px; border: 0; border-radius: 9px; background: var(--col); color: var(--ink); font: 500 12px var(--sans); cursor: pointer; }
.ep-btn:hover { background: var(--line); }
.ep-btn > :first-child { flex: none; }
.ep-auto[aria-pressed="true"] { background: var(--brand-soft); box-shadow: inset 0 0 0 1.5px var(--brand); }
.ep-tabs { display: flex; gap: 1px; padding: 0 8px 6px; border-bottom: 1px solid var(--line, #e6e5e1); }
.ep-tabs[hidden] { display: none; }
.ep-tabs button { flex: 1; height: 28px; border: 0; border-radius: 7px; background: none; font-size: 15px; line-height: 1; cursor: pointer; color: var(--ink-3, #75747b); display: grid; place-items: center; filter: grayscale(1); opacity: .6; transition: opacity .12s, filter .12s; }
.ep-tabs button:hover { opacity: 1; filter: none; background: var(--col); }
.ep-tabs button[aria-selected="true"] { opacity: 1; filter: none; background: var(--col); color: var(--ink); }
.ep-body { height: 268px; overflow-y: auto; padding: 0 8px 6px; position: relative; scrollbar-width: thin; outline: none; }
/* a group out of view isn't drawn until it comes near (nearly 1,900 colour glyphs) */
.ep-body section { content-visibility: auto; contain-intrinsic-size: auto 320px; }
.ep-body h4 { position: sticky; top: 0; z-index: 1; margin: 0; padding: 8px 4px 4px; background: var(--card); font: 600 11px/1.2 var(--sans); letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3, #75747b); }
.ep-grid { display: grid; grid-template-columns: repeat(${COLS}, 1fr); gap: 1px; padding-top: 2px; }
.ep-e { aspect-ratio: 1; border: 0; border-radius: 8px; background: none; font-size: 22px; line-height: 1; cursor: pointer; padding: 0; display: grid; place-items: center; font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif; }
.ep-e:hover, .ep-e:focus-visible { background: var(--col); outline: none; }
.ep-e:focus-visible { box-shadow: inset 0 0 0 1.5px var(--brand); }
.ep-e[aria-pressed="true"] { background: var(--brand-soft); box-shadow: inset 0 0 0 1.5px var(--brand); }
.ep-none { margin: 40px 12px; text-align: center; font-size: 13px; line-height: 1.5; color: var(--ink-3, #75747b); }
.ep-use { display: flex; align-items: center; gap: 10px; width: 100%; margin-top: 8px; padding: 10px; border: 0; border-radius: 10px; background: var(--col); color: var(--ink); font: 500 13px var(--sans); cursor: pointer; text-align: left; }
.ep-use:hover, .ep-use:focus-visible { background: var(--line); outline: none; }
.ep-use img { border-radius: 6px; object-fit: cover; } .ep-use b { font-size: 22px; font-weight: 400; }
.ep-foot { display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 14px; border-top: 1px solid var(--line, #e6e5e1); }
.ep-big { font-size: 26px; line-height: 1; font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif; }
.ep-name { min-width: 0; font-size: 12.5px; color: var(--ink-2, #44434a); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ep-name::first-letter { text-transform: uppercase; }
</style>`)
}
