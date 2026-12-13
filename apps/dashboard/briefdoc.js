// The brief Voice Boxing writes (voicebox.js): a Tiptap document of sections, each a ## heading and what follows it,
// that the agent writes as it talks and the person edits as they like. Two blocks of its own:
//   References  examples found out in the wild (and what was made or dropped in), as previews fitted to each one's own shape (9:16 stays tall); a
//               preview opens it full size
//   Storyboard  frames in the work's shape: what's seen, the shot, a line, its seconds, and a liked reference's
//               picture in the frame when the agent gave it one; every field is editable, frames can be added and removed
//   Slides      a pitch deck (Ideate's deck mode; the API's voice-slides.ts): slides in order, each with its title,
//               what's on it, a reference's picture when it has one, and the notes said over it; every field is
//               editable, slides can be added and removed, and they reorder from the outline
// Organisable: sections reorder by dragging them in the outline (mountOutline), blocks by their grip.
// It reads back as Markdown (for the workflow's brief question and the agent's next turn) and as raea's own brief.ts and
// script.ts (sdk/raea brief.gen.ts: Brief, Script), so a project made from it starts with a typed brief.
//   briefDoc(el, { content, onChange, onOpen, placeholder }) -> { editor, sections(), writeSection(h, md, after),
//     removeSection(h), moveSection(h, { before, after }), addRefs(items), noteRef(id, { at, text }), refs(), setStoryboard(b), markdown(),
//     briefTs(title), scriptTs(title), json(), empty(), flash(h), destroy(),
//     slides(), setSlides(list, { lit }), moveSlide(id, { before, after }), flashSlide(id), deckJson(title),
//     setPlaceholder(text) }
import { Editor, Node, StarterKit, Placeholder } from "/vendor/tiptap.js"
import { DONE_WHEN, goalTs } from "/vbgoal.js"

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
/** an aspect as CSS: "9:16" -> "9 / 16"; a measured width and height otherwise */
const PLATFORM_NAMES = { tiktok: "TikTok", reels: "Reels", stories: "Stories", shorts: "Shorts" }
export const aspectCss = (x) => {
  const a = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(x?.aspect ?? "")
  if (a) return `${a[1]} / ${a[2]}`
  if (x?.w > 0 && x?.h > 0) return `${x.w} / ${x.h}`
  return ""
}

/* ---------- Markdown in and out ---------- */

const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, "$1<em>$2</em>").replace(/`([^`]+)`/g, "<code>$1</code>")
/** the Markdown an agent writes, as the document's HTML: paragraphs, lists, ### subheads, bold, italics, code */
export function mdHtml(md) {
  let out = "", list = null, para = []
  const flush = () => { if (para.length) { out += `<p>${para.map(inline).join("<br>")}</p>`; para = [] } }
  for (const l of String(md ?? "").replace(/\r/g, "").split("\n")) {
    const li = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/.exec(l)
    if (li) { flush(); const t = li[1] ? "ol" : "ul"; if (list !== t) { if (list) out += `</${list}>`; out += `<${t}>`; list = t } out += `<li><p>${inline(li[2])}</p></li>`; continue }
    if (list) { out += `</${list}>`; list = null }
    const h = /^#{2,4}\s+(.*)/.exec(l)
    if (h) { flush(); out += `<h3>${inline(h[1])}</h3>`; continue }
    if (/^\s*>\s?/.test(l)) { flush(); out += `<blockquote><p>${inline(l.replace(/^\s*>\s?/, ""))}</p></blockquote>`; continue }
    if (!l.trim()) { flush(); continue }
    para.push(l)
  }
  flush()
  return out + (list ? `</${list}>` : "")
}
function textMd(node) {
  return (node.content ?? []).map((t) => {
    if (t.type === "hardBreak") return "\n"
    let s = t.text ?? ""
    for (const m of t.marks ?? []) s = m.type === "bold" ? `**${s}**` : m.type === "italic" ? `*${s}*` : m.type === "code" ? `\`${s}\`` : s
    return s
  }).join("")
}
function blockMd(n, depth = 0) {
  const pad = "  ".repeat(depth)
  switch (n.type) {
    case "heading": return `${"#".repeat(Math.min(4, n.attrs.level))} ${textMd(n)}`
    case "paragraph": return pad + textMd(n)
    case "blockquote": return (n.content ?? []).map((c) => `> ${blockMd(c)}`).join("\n")
    case "bulletList": case "orderedList": return (n.content ?? []).map((li, i) => `${pad}${n.type === "orderedList" ? `${i + 1}.` : "-"} ${(li.content ?? []).map((c, j) => (j ? blockMd(c, depth + 1) : blockMd(c).trim())).join("\n")}`).join("\n")
    case "codeBlock": return "```\n" + textMd(n) + "\n```"
    case "horizontalRule": return "---"
    case "refs": return (n.attrs.items ?? []).map((x) => [`- [${x.title}](${x.url})${x.site ? ` (${x.site})` : ""}`, ...(x.notes ?? []).map((c) => `  - ${noteAt(c.at)} ${c.text}`)].join("\n")).join("\n")
    case "board": return [n.attrs.title ? `**${n.attrs.title}**${n.attrs.aspect && n.attrs.aspect !== "any" ? ` (${n.attrs.aspect})` : ""}` : "", ...(n.attrs.frames ?? []).map((f, i) => `${i + 1}. ${f.onScreen}${f.camera ? ` [${f.camera}]` : ""}${f.says ? ` "${f.says}"` : ""}${f.seconds ? ` (${f.seconds}s)` : ""}`)].filter(Boolean).join("\n")
    case "slides": return slidesMd(n.attrs.slides ?? [])
    default: return textMd(n)
  }
}
/** a pitch deck as Markdown, a ### a slide: what a project is started with, and what the agent reads back */
export function slidesMd(slides, refs = []) {
  return slides.map((s, i) => {
    const r = s.ref ? refs.find((x) => x.id === s.ref) : null
    return [`### ${i + 1}. ${s.title || "Untitled"}`, s.body, r ? `Picture: ${r.url ? `[${r.title}](${r.url})` : r.title}` : "", s.notes ? `*Notes: ${s.notes}*` : ""].filter(Boolean).join("\n\n")
  }).join("\n\n")
}

/* ---------- the two blocks ---------- */

function atomView(build) {
  return ({ node, getPos, editor }) => {
    const dom = document.createElement("div")
    const v = {
      node, editor, dom,
      pos: () => (typeof getPos === "function" ? getPos() : null),
      set(attrs) { const p = v.pos(); if (p != null) editor.view.dispatch(editor.state.tr.setNodeMarkup(p, undefined, { ...v.node.attrs, ...attrs })) },
      remove() { const p = v.pos(); if (p != null) editor.chain().deleteRange({ from: p, to: p + v.node.nodeSize }).run() },
    }
    const b = build(v)
    b.draw()
    return {
      dom,
      update(n) {
        if (n.type !== node.type) return false
        const same = JSON.stringify(n.attrs) === JSON.stringify(v.node.attrs)
        v.node = n
        // a redraw would drop the field being typed in: only redraw when it isn't one of ours
        if (!same && !(dom.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName))) b.draw()
        return true
      },
      stopEvent: (e) => !!e.target.closest?.("input, textarea, button, .bd-tile, .bd-frame-pic, .bd-slide, .bd-viewer") && !e.target.closest?.("[data-drag-handle]"),
      ignoreMutation: () => true,
      destroy() { b.destroy?.() },
    }
  }
}
const json = (attr, empty = []) => ({ default: empty, parseHTML: (el) => { try { return JSON.parse(el.getAttribute(attr) || "null") ?? empty } catch { return empty } }, renderHTML: () => ({}) })
const GRIP = `<span class="bd-grip" data-drag-handle title="Drag to move" aria-hidden="true"><svg width="10" height="14" viewBox="0 0 10 14"><g fill="currentColor"><circle cx="2.5" cy="2.5" r="1.3"/><circle cx="7.5" cy="2.5" r="1.3"/><circle cx="2.5" cy="7" r="1.3"/><circle cx="7.5" cy="7" r="1.3"/><circle cx="2.5" cy="11.5" r="1.3"/><circle cx="7.5" cy="11.5" r="1.3"/></g></svg></span>`
const X = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`
const PLAY = `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="rgba(0,0,0,.45)"/><path d="M10 8l6 4-6 4z" fill="#fff"/></svg>`

/** a preview fitted to its own shape: measured from the picture when the shape isn't known */
/** where in a reference a note was made, as m:ss */
export const noteAt = (sec) => `${Math.floor((Number(sec) || 0) / 60)}:${String(Math.floor((Number(sec) || 0) % 60)).padStart(2, "0")}`
export function preview(x, { cls = "bd-pic", play = true } = {}) {
  const ar = aspectCss(x)
  const media = x.image
    ? `<img src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false">`
    : x.video ? `<video src="${esc(x.video)}" muted playsinline preload="metadata"></video>` : `<span class="bd-nopic">${esc(x.site || "Link")}</span>`
  return `<span class="${cls}"${ar ? ` style="aspect-ratio:${ar}"` : ""} data-measure="${ar ? "" : "1"}">${media}${play && (x.video || x.embed) ? `<i class="bd-play">${PLAY}</i>` : ""}</span>`
}
/** pictures without a known shape take the one they load with */
export function measure(root) {
  for (const el of root.querySelectorAll('[data-measure="1"]')) {
    const m = el.querySelector("img, video")
    const fit = () => { const w = m.naturalWidth || m.videoWidth, h = m.naturalHeight || m.videoHeight; if (w && h) { el.style.aspectRatio = `${w} / ${h}`; el.dataset.measure = "" } }
    if (m?.tagName === "IMG") { if (m.complete) fit(); else m.addEventListener("load", fit, { once: true }) }
    else if (m) m.addEventListener("loadedmetadata", fit, { once: true })
  }
}

function refsNode(opts) {
  return Node.create({
    name: "refs", group: "block", atom: true, draggable: true, selectable: true,
    addAttributes: () => ({ items: json("data-items") }),
    parseHTML: () => [{ tag: "div[data-refs]" }],
    renderHTML: ({ node }) => ["div", { "data-refs": "", "data-items": JSON.stringify(node.attrs.items ?? []) }],
    addNodeView() {
      return atomView((v) => ({
        draw() {
          const items = v.node.attrs.items ?? []
          v.dom.className = "bd-blk bd-refs"
          v.dom.innerHTML = `<div class="bd-blkhead">${GRIP}<b>References</b><small>${items.length || ""}</small></div>
            <div class="bd-tiles">${items.map((x, i) => `<figure class="bd-tile" data-i="${i}" tabindex="0" title="${esc(x.title)}">${preview(x)}<figcaption><span>${esc(x.title)}</span><small>${esc(x.site)}${x.notes?.length ? ` · ${x.notes.length} note${x.notes.length === 1 ? "" : "s"}` : ""}</small></figcaption><button type="button" class="bd-x" data-x="${i}" aria-label="Remove ${esc(x.title)}">${X}</button></figure>`).join("")}</div>`
          measure(v.dom)
          v.dom.querySelectorAll("[data-x]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const next = items.filter((_, i) => i !== Number(b.dataset.x)); v.set({ items: next }) }))
          v.dom.querySelectorAll(".bd-tile").forEach((t) => {
            const open = () => opts.onOpen?.(items[Number(t.dataset.i)], items)
            t.onclick = open
            t.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open() } }
          })
        },
      }))
    },
  })
}

function boardNode(opts) {
  return Node.create({
    name: "board", group: "block", atom: true, draggable: true, selectable: true,
    addAttributes: () => ({ title: { default: "" }, aspect: { default: "16:9" }, frames: json("data-frames"), platform: { default: null }, safe: json("data-safe", null) }),
    parseHTML: () => [{ tag: "div[data-board]", getAttrs: (el) => ({ title: el.getAttribute("data-title") ?? "", aspect: el.getAttribute("data-aspect") ?? "16:9", platform: el.getAttribute("data-platform") || null }) }],
    renderHTML: ({ node }) => ["div", { "data-board": "", "data-title": node.attrs.title, "data-aspect": node.attrs.aspect, "data-frames": JSON.stringify(node.attrs.frames ?? []), ...(node.attrs.safe ? { "data-safe": JSON.stringify(node.attrs.safe), "data-platform": node.attrs.platform ?? "" } : {}) }],
    addNodeView() {
      return atomView((v) => ({
        draw() {
          const { title, aspect, frames = [], platform, safe } = v.node.attrs
          // the platform's safe area (voice-specs.ts): its buttons and captions cover the shaded edges
          const pc = (n) => `${Math.max(0, Math.min(45, Math.round(Number(n) * 1000) / 10))}%`
          const zone = safe && typeof safe === "object" && !Array.isArray(safe) && Number.isFinite(Number(safe.top)) ? `<i class="bd-safe" aria-hidden="true" style="--t:${pc(safe.top)};--b:${pc(safe.bottom)};--l:${pc(safe.left)};--r:${pc(safe.right)}"></i>` : ""
          const ar = aspectCss({ aspect: aspect === "any" ? "16:9" : aspect }) || "16 / 9"
          const liked = opts.refs?.() ?? []
          const total = frames.reduce((s, f) => s + (Number(f.seconds) || 0), 0)
          v.dom.className = `bd-blk bd-board${/^9:16|4:5$/.test(aspect) ? " tall" : ""}`
          v.dom.innerHTML = `<div class="bd-blkhead">${GRIP}<input class="bd-btitle" value="${esc(title)}" placeholder="Storyboard" aria-label="Storyboard title"><small>${frames.length} frame${frames.length === 1 ? "" : "s"}${total ? ` · ${total} s` : ""} · ${esc(aspect === "any" ? "16:9" : aspect)}${zone && platform ? ` · <span title="Keep text and the product out of the shaded edges${safe.source === "stand-in" ? " (a cautious stand-in: the platform publishes no numbers)" : ""}">${esc(PLATFORM_NAMES[platform] ?? platform)} safe area</span>` : ""}</small></div>
            <ol class="bd-frames">${frames.map((f, i) => {
              const ref = f.ref ? liked.find((x) => x.id === f.ref) : null
              // the shot: written in a frame not drawn yet, under a drawn one's picture
              const shot = (cls) => `<textarea class="${cls}" data-k="camera" rows="1" placeholder="Shot" aria-label="Frame ${i + 1}: the shot">${esc(f.camera ?? "")}</textarea>`
              return `<li class="bd-frame" data-i="${i}">
                <span class="bd-frame-pic${ref?.image ? "" : " empty"}" style="aspect-ratio:${ar}">${ref?.image ? `<img src="${esc(ref.image)}" alt="" referrerpolicy="no-referrer" draggable="false">` : `<span class="bd-sketch"></span>${shot("bd-shot")}`}${zone}<i class="bd-n">${i + 1}</i>${f.seconds ? `<i class="bd-s">${esc(f.seconds)} s</i>` : ""}</span>
                <textarea data-k="onScreen" rows="1" placeholder="What's seen" aria-label="Frame ${i + 1}: what's seen">${esc(f.onScreen)}</textarea>
                ${ref?.image ? shot("bd-line") : ""}
                <textarea class="bd-line" data-k="says" rows="1" placeholder="Line" aria-label="Frame ${i + 1}: a line">${esc(f.says ?? "")}</textarea>
                <button type="button" class="bd-x" data-x="${i}" aria-label="Remove frame ${i + 1}">${X}</button></li>`
            }).join("")}<li class="bd-frame add"><button type="button" class="bd-addf" aria-label="Add a frame">+</button></li></ol>`
          const edit = (i, k, val) => v.set({ frames: frames.map((f, j) => (j === i ? { ...f, [k]: val } : f)) })
          v.dom.querySelectorAll(".bd-frame[data-i]").forEach((li) => {
            const i = Number(li.dataset.i)
            li.querySelectorAll("[data-k]").forEach((inp) => {
              inp.onchange = () => edit(i, inp.dataset.k, inp.value)
              // as tall as its words, never a box with its own scrollbar (where field-sizing isn't there to do it)
              inp.oninput = () => fit(inp)
            })
          })
          requestAnimationFrame(() => v.dom.querySelectorAll(".bd-frame textarea").forEach(fit))
          v.dom.querySelector(".bd-btitle").onchange = (e) => v.set({ title: e.target.value })
          v.dom.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => v.set({ frames: frames.filter((_, j) => j !== Number(b.dataset.x)) })))
          v.dom.querySelector(".bd-addf").onclick = () => v.set({ frames: [...frames, { onScreen: "", camera: "", says: "", seconds: 0 }] })
          v.dom.querySelectorAll(".bd-frame-pic img").forEach((img) => (img.onclick = () => { const f = frames[Number(img.closest(".bd-frame").dataset.i)]; const r = liked.find((x) => x.id === f.ref); if (r) opts.onOpen?.(r, liked) }))
        },
      }))
    },
  })
}

/** what a slide is for in the pitch (the API's voice-slides.ts SLIDE_KINDS) */
const SLIDE_KINDS = ["title", "situation", "problem", "insight", "idea", "how", "example", "proof", "plan", "budget", "team", "ask", "other"]
const SLIDE_LAYOUTS = ["cover", "statement", "bullets", "split", "metric", "quote", "closing", "free"]
const slideId = () => `sl-${Math.random().toString(16).slice(2, 8).padEnd(6, "0")}`
/** slides as the agent or a saved session gave them, cut to what a slide holds (a design is drawn by the deck bundle,
 *  which checks it: deck/design.ts) */
export const cleanSlides = (list) => (Array.isArray(list) ? list : []).slice(0, 40).filter((x) => x && typeof x === "object").map((x) => ({ id: typeof x.id === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(x.id) ? x.id : slideId(), kind: SLIDE_KINDS.includes(x.kind) ? x.kind : "other", title: String(x.title ?? "").slice(0, 140), body: String(x.body ?? "").slice(0, 900), notes: String(x.notes ?? "").slice(0, 1200), ...(x.ref ? { ref: String(x.ref).slice(0, 80) } : {}), ...(SLIDE_LAYOUTS.includes(x.layout) ? { layout: x.layout } : {}), ...(x.design && typeof x.design === "object" && Array.isArray(x.design.els) ? { design: x.design } : {}) }))
/** how a deck's block shows: its slides, or its outline (remembered in this browser) */
const DECK_VIEW = "bd-deck-view"
const deckView = () => { try { return localStorage.getItem(DECK_VIEW) === "outline" ? "outline" : "slides" } catch { return "slides" } }
/** a field that's as tall as what's in it */
const fit = (t) => { t.style.height = "0"; t.style.height = `${t.scrollHeight}px` }

function slidesNode(opts) {
  return Node.create({
    name: "slides", group: "block", atom: true, draggable: true, selectable: true,
    addAttributes: () => ({ slides: json("data-slides"), theme: { default: null, parseHTML: (el) => el.getAttribute("data-theme"), renderHTML: (a) => (a.theme ? { "data-theme": a.theme } : {}) } }),
    parseHTML: () => [{ tag: "div[data-deck]" }],
    renderHTML: ({ node }) => ["div", { "data-deck": "", "data-slides": JSON.stringify(node.attrs.slides ?? []) }],
    addNodeView() {
      return atomView((v) => ({
        draw() {
          const slides = v.node.attrs.slides ?? []
          const liked = opts.refs?.() ?? []
          // the deck is a block of the document (11-25, Shane): shown as its slides, one at a time, stepped through in
          // place; Edit opens the designer over the page on the slide in view. Its outline (every slide's words, typed
          // here) is the block's other view, and the one shown when the slides can't be drawn
          const view = opts.viewer && slides.length ? deckView() : "outline"
          v.dom.className = "bd-blk bd-slides"
          v.dom.dataset.view = view
          v.dom.innerHTML = `<div class="bd-blkhead">${GRIP}<small>${slides.length} slide${slides.length === 1 ? "" : "s"}</small>${opts.viewer && slides.length ? `<span class="bd-views" role="group" aria-label="Show the deck as">${[["slides", "Slides"], ["outline", "Outline"]].map(([k, w]) => `<button type="button" class="bd-view" data-v="${k}" aria-pressed="${view === k}">${w}</button>`).join("")}</span>` : ""}${slides.length && opts.onDesign ? `<button type="button" class="bd-design" title="Edit the deck: its slides, layouts and theme">Edit</button>` : ""}</div>
            <div class="bd-viewer"></div>
            <ol class="bd-deck">${slides.map((s, i) => {
              const ref = s.ref ? liked.find((x) => x.id === s.ref) : null
              return `<li class="bd-slide" data-i="${i}" data-id="${esc(s.id)}">
                <div class="bd-slide-face${ref?.image ? " pic" : ""}" title="${esc(s.kind && s.kind !== "other" ? `Slide ${i + 1}: ${s.kind}` : `Slide ${i + 1}`)}">
                  <div class="bd-slide-text"><i class="bd-slide-n">${i + 1}</i>
                    <textarea data-k="title" rows="1" placeholder="Slide title" aria-label="Slide ${i + 1}: its title">${esc(s.title)}</textarea>
                    <div class="bd-slide-body" tabindex="0" role="button" aria-label="Slide ${i + 1}: what's on it. Press Enter to edit" data-empty="${s.body.trim() ? "" : "1"}">${s.body.trim() ? mdHtml(s.body) : "<p>What's on it</p>"}</div>
                  </div>
                  ${ref?.image ? `<button type="button" class="bd-slide-pic" aria-label="Open ${esc(ref.title)}"><img src="${esc(ref.image)}" alt="" referrerpolicy="no-referrer" draggable="false"></button>` : ""}
                </div>
                <textarea class="bd-slide-notes" data-k="notes" rows="1" placeholder="Notes: what's said over it" aria-label="Slide ${i + 1}: notes">${esc(s.notes)}</textarea>
                <button type="button" class="bd-x" data-x="${i}" aria-label="Remove slide ${i + 1}">${X}</button></li>`
            }).join("")}<li class="bd-slide add"><button type="button" class="bd-addf" aria-label="Add a slide">+</button></li></ol>`
          // the deck can change under a field being typed in (the agent's edit; this view then waits to redraw, see
          // atomView): an edit goes onto the deck as it is now, by the slide's id, and the view catches up on leaving
          const now = () => v.node.attrs.slides ?? []
          const design = v.dom.querySelector(".bd-design")
          if (design) design.onclick = () => opts.onDesign?.(v.at)
          v.dom.querySelectorAll(".bd-view").forEach((b) => (b.onclick = () => { try { localStorage.setItem(DECK_VIEW, b.dataset.v) } catch {} this.draw() }))
          // the slides: mounted once (the page it's on outlives a redraw), told of every change after
          if (view === "slides") {
            const seat = v.dom.querySelector(".bd-viewer")
            const data = { title: opts.title?.() ?? "", slides, theme: v.node.attrs.theme ?? null }
            if (v.viewer) { seat.replaceWith(v.viewerHost); v.viewer.set(data) }
            else if (!v.viewerHost) {
              v.viewerHost = seat
              Promise.resolve(opts.viewer(seat, { ...data, refs: () => opts.refs?.() ?? [], onAt: (id) => (v.at = id), onOpen: (id) => opts.onDesign?.(id) })).then((x) => { v.viewer = x; x.set({ title: opts.title?.() ?? "", slides: v.node.attrs.slides ?? [], theme: v.node.attrs.theme ?? null }) }, () => { v.viewerHost = null; v.dom.dataset.view = "outline" })
            } else seat.replaceWith(v.viewerHost)
          }
          const drawn = JSON.stringify(slides)
          const edit = (i, k, val) => v.set({ slides: now().map((s) => (s.id === slides[i].id ? { ...s, [k]: val } : s)) })
          const catchUp = () => setTimeout(() => { if (JSON.stringify(now()) !== drawn && !(v.dom.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA")) this.draw() }, 0)
          v.dom.querySelectorAll(".bd-slide[data-i]").forEach((li) => {
            const i = Number(li.dataset.i)
            li.querySelectorAll("textarea[data-k]").forEach((t) => {
              t.oninput = () => fit(t)
              t.onchange = () => edit(i, t.dataset.k, t.value.trim())
              t.onblur = catchUp
              // a title is one line of thought: Enter leaves it
              if (t.dataset.k === "title") t.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); t.blur() } }
            })
            // what's on the slide reads as it will show, and is written as Markdown: a tap swaps one for the other
            const body = li.querySelector(".bd-slide-body")
            const write = () => {
              const t = document.createElement("textarea")
              t.dataset.k = "body"
              t.className = "bd-slide-edit"
              t.placeholder = "What's on it: a line, or up to three bullets"
              t.setAttribute("aria-label", `Slide ${i + 1}: what's on it`)
              t.value = slides[i].body
              body.replaceWith(t)
              fit(t)
              t.focus()
              t.oninput = () => fit(t)
              let left = false
              t.onblur = () => { if (left) return; left = true; if (t.value.trim() !== slides[i].body.trim()) edit(i, "body", t.value.trim()); this.draw() }
              t.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); t.value = slides[i].body; t.blur() } }
            }
            body.onclick = write
            body.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); write() } }
            const pic = li.querySelector(".bd-slide-pic")
            if (pic) pic.onclick = () => { const r = liked.find((x) => x.id === slides[i].ref); if (r) opts.onOpen?.(r, liked) }
          })
          v.dom.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => v.set({ slides: now().filter((s) => s.id !== slides[Number(b.dataset.x)].id) })))
          v.dom.querySelector(".bd-addf").onclick = () => {
            v.set({ slides: [...now(), { id: slideId(), kind: "other", title: "", body: "", notes: "" }] })
            requestAnimationFrame(() => v.dom.querySelector(".bd-slide[data-i]:nth-last-child(2) textarea[data-k='title']")?.focus())
          }
          requestAnimationFrame(() => v.dom.querySelectorAll("textarea").forEach(fit))
        },
        destroy() { v.viewer?.close(); v.viewer = null },
      }))
    },
  })
}

/* ---------- the document ---------- */

const BRIEF_FIELDS = [
  [/^log ?line$|^the idea$|^premise$/, "logline"],
  [/^audience$|^who it s for$|^who is it for$/, "audience"],
  [/believe|takeaway|^the one thing/, "believe"],
  [/^voice$|^tone$|voice and tone|tone of voice/, "voice"],
  [/^sound$|^music$|sound and music/, "sound"],
  [/^look$|^look and feel$|^visual|^style$/, "look"],
]
const listOf = (n) => (n.content ?? []).flatMap((c) => (c.type === "bulletList" || c.type === "orderedList" ? (c.content ?? []).map((li) => (li.content ?? []).map((p) => textMd(p)).join(" ").trim()) : textMd(c).trim() ? [textMd(c).trim()] : []))

export function briefDoc(el, { content = null, onChange, onOpen, onDesign, viewer, title, placeholder = "The brief takes shape here as you talk. Write in it too." } = {}) {
  let api
  let hint = placeholder
  // a saved document's blocks draw as the editor is made, before there's a document to ask: its references are read
  // from what was saved until then (a storyboard's or a slide's picture is one of them)
  const saved = []
  ;(function walk(n) { if (n?.type === "refs") saved.push(...(n.attrs?.items ?? [])); for (const c of n?.content ?? []) walk(c) })(content && typeof content === "object" ? content : null)
  const liveRefs = () => (api ? api.refs() : saved)
  const editor = new Editor({
    element: el,
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] } }), Placeholder.configure({ placeholder: () => hint }), refsNode({ onOpen: (...a) => onOpen?.(...a) }), boardNode({ onOpen: (...a) => onOpen?.(...a), refs: liveRefs }), slidesNode({ onDesign: (at) => onDesign?.(at), viewer, title, onOpen: (...a) => onOpen?.(...a), refs: liveRefs })],
    content: content ?? "",
    editorProps: { attributes: { class: "bd-doc", spellcheck: "true", "aria-label": "The brief" } },
    onUpdate: () => onChange?.(),
  })
  const doc = () => editor.state.doc

  /** the ## sections: each heading, and where it and what follows it start and end */
  function sections() {
    const out = []
    let cur = null
    doc().forEach((node, offset) => {
      if (node.type.name === "heading" && node.attrs.level === 2) {
        if (cur) cur.to = offset
        cur = { heading: node.textContent, from: offset, to: doc().content.size }
        out.push(cur)
      }
    })
    return out
  }
  const find = (h) => { const k = norm(h); return k ? sections().find((s) => norm(s.heading) === k) : undefined }
  /** the blocks of ours inside a section, kept when the agent rewrites it */
  function atomsIn(s) {
    const html = []
    doc().nodesBetween(s.from, s.to, (n) => {
      if (n.type.name === "refs") html.push(`<div data-refs data-items="${esc(JSON.stringify(n.attrs.items ?? []))}"></div>`)
      else if (n.type.name === "board") html.push(`<div data-board data-title="${esc(n.attrs.title)}" data-aspect="${esc(n.attrs.aspect)}" data-frames="${esc(JSON.stringify(n.attrs.frames ?? []))}"></div>`)
      else if (n.type.name === "slides") html.push(`<div data-deck data-slides="${esc(JSON.stringify(n.attrs.slides ?? []))}"></div>`)
      return n.isBlock && n.type.name !== "doc" ? false : true
    })
    return html.join("")
  }
  const blank = () => doc().childCount === 1 && doc().firstChild.type.name === "paragraph" && !doc().firstChild.textContent

  function writeSection(heading, md, after) {
    const h = String(heading ?? "").trim().slice(0, 80) || "Notes"
    const s = find(h)
    const html = `<h2>${esc(h)}</h2>${mdHtml(md)}`
    if (s) editor.chain().insertContentAt({ from: s.from, to: s.to }, html + atomsIn(s), { updateSelection: false }).run()
    else if (blank()) editor.commands.setContent(html, { emitUpdate: true })
    else {
      const a = after ? find(after) : undefined
      editor.chain().insertContentAt(a ? a.to : doc().content.size, html, { updateSelection: false }).run()
    }
    flash(h)
  }
  function removeSection(heading) {
    const s = find(heading)
    if (s) editor.chain().deleteRange({ from: s.from, to: s.to }).run()
    return !!s
  }
  function moveSection(heading, { before, after } = {}) {
    const s = find(heading)
    const t = find(before ?? after ?? "")
    if (!s || !t || s === t || norm(s.heading) === norm(t.heading)) return false
    const slice = doc().slice(s.from, s.to).content.toJSON()
    let at = before ? t.from : t.to
    const tr = editor.chain().deleteRange({ from: s.from, to: s.to })
    if (at > s.from) at -= s.to - s.from
    tr.insertContentAt(at, slice, { updateSelection: false }).run()
    flash(s.heading)
    return true
  }
  /** a section of its own holding one of our blocks: found, or made at the end */
  function blockIn(heading, type, attrs) {
    let s = find(heading)
    let pos = null, node = null
    if (s) doc().nodesBetween(s.from, s.to, (n, p) => { if (!node && n.type.name === type) { node = n; pos = p } return !node })
    if (node) { editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs(node.attrs) })); return }
    const nodeJson = { type, attrs: attrs({}) }
    if (!s) {
      const at = blank() ? null : doc().content.size
      const content = [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: heading }] }, nodeJson]
      if (at === null) editor.commands.setContent({ type: "doc", content }, { emitUpdate: true })
      else editor.chain().insertContentAt(at, content, { updateSelection: false }).run()
    } else editor.chain().insertContentAt(s.to, nodeJson, { updateSelection: false }).run()
  }
  function refs() {
    const out = []
    doc().descendants((n) => { if (n.type.name === "refs") out.push(...(n.attrs.items ?? [])) })
    return out
  }
  /** a note on a reference, at a moment in it (12-04: commented on while it's open to watch): kept on its card */
  function noteRef(id, note) {
    let pos = null, node = null
    doc().descendants((n, p) => { if (!node && n.type.name === "refs" && (n.attrs.items ?? []).some((x) => x.id === id)) { node = n; pos = p } return !node })
    if (!node) return false
    const items = node.attrs.items.map((x) => (x.id === id ? { ...x, notes: [...(x.notes ?? []), { at: Math.max(0, Math.round((Number(note.at) || 0) * 10) / 10), text: String(note.text ?? "").slice(0, 600) }].slice(-40) } : x))
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, items }))
    return true
  }
  function addRefs(items) {
    if (!items?.length) return
    blockIn("References", "refs", (a) => {
      const had = a.items ?? []
      return { items: [...had, ...items.filter((x) => !had.some((y) => y.id === x.id || y.url === x.url))] }
    })
    flash("References")
  }
  function setStoryboard({ title = "", aspect = "16:9", frames = [], platform = null, safe = null }) {
    const clean = frames.slice(0, 40).map((f) => ({ onScreen: String(f.onScreen ?? "").slice(0, 400), camera: String(f.camera ?? "").slice(0, 120), says: String(f.says ?? "").slice(0, 300), seconds: Number(f.seconds) || 0, ...(f.ref ? { ref: String(f.ref) } : {}) }))
    const zone = safe && ["top", "bottom", "left", "right"].every((k) => Number.isFinite(Number(safe[k]))) ? { top: Number(safe.top), bottom: Number(safe.bottom), left: Number(safe.left), right: Number(safe.right), source: safe.source === "platform" ? "platform" : "stand-in" } : null
    blockIn("Storyboard", "board", () => ({ title: String(title).slice(0, 120), aspect, frames: clean, platform: zone && platform ? String(platform).slice(0, 20) : null, safe: zone }))
    flash("Storyboard")
  }
  /* ---------- the pitch deck: one block of slides, under its own heading ---------- */
  const DECK = "Deck"
  function slidesAt() {
    let at = null
    doc().descendants((n, pos) => { if (!at && n.type.name === "slides") at = { node: n, pos }; return !at })
    return at
  }
  const slides = () => slidesAt()?.node.attrs.slides ?? []
  /** the deck's look (the designer's theme id), kept on the slides block */
  const theme = () => slidesAt()?.node.attrs.theme ?? null
  function setTheme(id) { const at = slidesAt(); if (at) editor.view.dispatch(editor.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, theme: id })) }
  /** the deck as it now stands (the agent's, already checked by the API); lit: the slides it just touched */
  function setSlides(list, { lit = [] } = {}) {
    const clean = cleanSlides(list)
    const at = slidesAt()
    if (at) editor.view.dispatch(editor.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, slides: clean }))
    else {
      // the deck leads the document: what else is there (references, notes) follows it
      const content = [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: DECK }] }, { type: "slides", attrs: { slides: clean } }]
      if (blank()) editor.commands.setContent({ type: "doc", content }, { emitUpdate: true })
      else editor.chain().insertContentAt(0, content, { updateSelection: false }).run()
    }
    // a node view with a field in focus doesn't redraw itself (atomView): the agent's change shows anyway
    requestAnimationFrame(() => (lit.length ? flashSlide(lit[0], lit) : null))
  }
  function moveSlide(id, { before, after } = {}) {
    const all = slides()
    const s = all.find((x) => x.id === id)
    const t = all.find((x) => x.id === (before ?? after))
    if (!s || !t || s === t) return false
    const rest = all.filter((x) => x !== s)
    const at = rest.indexOf(t) + (before ? 0 : 1)
    setSlides([...rest.slice(0, at), s, ...rest.slice(at)], { lit: [id] })
    return true
  }
  /** a slide lit for a moment and brought into view */
  function flashSlide(id, all = [id]) {
    const box = el.closest(".vb-paper") ?? el
    const first = el.querySelector(`.bd-slide[data-id="${CSS.escape(id)}"]`)
    for (const x of all) {
      const li = el.querySelector(`.bd-slide[data-id="${CSS.escape(x)}"] .bd-slide-face`)
      if (!li) continue
      li.classList.remove("bd-flash")
      void li.offsetWidth
      li.classList.add("bd-flash")
    }
    if (!first) return
    const r = first.getBoundingClientRect(), b = box.getBoundingClientRect()
    if (r.top < b.top + 60 || r.bottom > b.bottom - 120) first.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" })
  }
  /** the deck as data, for the project that's started with it: each slide, its picture by its address */
  function deckJson(title) {
    const all = slides()
    if (!all.length) return null
    const r = refs()
    return JSON.stringify({ title: title || "Untitled deck", made: "raea cloud Ideate", slides: all.map((s, i) => { const p = s.ref ? r.find((x) => x.id === s.ref) : null; return { n: i + 1, kind: s.kind, title: s.title, body: s.body, notes: s.notes, ...(p ? { picture: { title: p.title, url: p.url, ...(p.image && /^https:/.test(p.image) ? { image: p.image } : {}) } } : {}) } }) }, null, 2) + "\n"
  }
  function setPlaceholder(text) {
    if (hint === text) return
    hint = text
    editor.view.dispatch(editor.state.tr.setMeta("placeholder", text))
  }
  /** the section the agent just touched, lit for a moment and brought into view */
  function flash(heading) {
    requestAnimationFrame(() => {
      const s = find(heading)
      if (!s) return
      const dom = editor.view.nodeDOM(s.from)
      if (!(dom instanceof HTMLElement)) return
      dom.classList.remove("bd-flash")
      void dom.offsetWidth
      dom.classList.add("bd-flash")
      const box = el.closest(".vb-paper") ?? el
      const r = dom.getBoundingClientRect(), b = box.getBoundingClientRect()
      if (r.top < b.top || r.top > b.bottom - 80) dom.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })
    })
  }
  /** the document as Markdown; slides: false leaves the deck (and its heading) out, for a reader given the slides
   *  as data */
  function markdown({ slides: withSlides = true } = {}) {
    const r = refs()
    const nodes = editor.getJSON().content ?? []
    return nodes.map((n, i) => {
      if (n.type === "slides") return withSlides ? slidesMd(n.attrs.slides ?? [], r) : ""
      if (!withSlides && n.type === "heading" && nodes[i + 1]?.type === "slides") return ""
      return blockMd(n)
    }).filter((s) => s.trim()).join("\n\n")
  }
  /** the brief as raea's Brief (sdk/raea brief.gen.ts): the sections it has a field for, the rest as sections */
  function briefObject(title) {
    const b = { title: title || "Untitled brief" }
    const extra = [], deliver = [], notDoing = []
    let cur = null
    const flushCur = () => {
      if (!cur) return
      const k = norm(cur.heading)
      const text = cur.nodes.filter((n) => n.type !== "refs" && n.type !== "board").map((n) => blockMd(n)).join("\n\n").trim()
      const field = BRIEF_FIELDS.find(([re]) => re.test(k))?.[1]
      if (/^not doing|^avoid|^don t|anti goals?/.test(k)) notDoing.push(...cur.nodes.flatMap(listOf))
      else if (/^deliverables?|^deliver|^formats?|^outputs?/.test(k)) deliver.push(...cur.nodes.flatMap(listOf).map((name) => ({ name })))
      else if (/^references$|^storyboard$/.test(k)) { if (text) extra.push({ heading: cur.heading, text }) }
      else if (field && text) b[field] = text
      else if (text) extra.push({ heading: cur.heading, text })
    }
    for (const n of editor.getJSON().content ?? []) {
      if (n.type === "heading" && n.attrs.level === 2) { flushCur(); cur = { heading: textMd(n), nodes: [] } }
      else if (cur) cur.nodes.push(n)
      else if (blockMd(n).trim()) (cur = { heading: "Notes", nodes: [n] })
    }
    flushCur()
    if (notDoing.length) b.notDoing = notDoing
    if (extra.length) b.sections = extra
    if (deliver.length) b.deliver = deliver
    const r = refs()
    if (r.length) b.references = r.map((x) => ({ target: x.url, note: [x.title, x.site].filter(Boolean).join(" · ") }))
    return b
  }
  function board() {
    let b = null
    doc().descendants((n) => { if (!b && n.type.name === "board") b = n.attrs })
    return b
  }
  const ts = (fn, v) => `import { ${fn} } from "raea/brief";\n\n// Written in raea cloud's Voice Box (${new Date().toISOString().slice(0, 10)}).\nexport default ${fn}(${JSON.stringify(v, null, 2)});\n`
  /** brief.ts: the document's fields, and the goal the session set (vbgoal.js goalTs: `cut({...})` or `rules({...})`),
   *  which raea goal holds the project to; its "Done when" section is the goal in words, so it isn't written twice */
  const briefTs = (title, goal) => {
    if (!goal) return ts("brief", briefObject(title))
    const b = briefObject(title)
    if (b.sections) b.sections = b.sections.filter((x) => x.heading !== DONE_WHEN)
    if (!b.sections?.length) delete b.sections
    const body = JSON.stringify({ ...b, goal: "__GOAL__" }, null, 2).replace('"__GOAL__"', goalTs(goal).replace(/\n/g, "\n  "))
    return `import { brief, ${goal.kind} } from "raea/brief";\n\n// Written in raea's Ideate (${new Date().toISOString().slice(0, 10)}). The goal is what raea goal holds the work to;\n// brief.md is the document, which its quoted lines quote.\nexport default brief(${body});\n`
  }
  /** the storyboard as raea's Script: one scene, a beat a frame; null without one */
  function scriptTs(title) {
    const b = board()
    if (!b?.frames?.length) return null
    const beats = b.frames.filter((f) => f.onScreen?.trim()).map((f) => ({ onScreen: f.onScreen, ...(f.camera ? { camera: f.camera } : {}), ...(f.says ? { lines: [{ who: "narrator", says: f.says }] } : {}), ...(f.seconds ? { seconds: f.seconds } : {}) }))
    return ts("script", { title: b.title || title || "Storyboard", scenes: [{ heading: b.aspect && b.aspect !== "any" ? `${b.aspect} frame` : undefined, beats }] })
  }
  api = { editor, sections, writeSection, removeSection, moveSection, addRefs, noteRef, refs, setStoryboard, markdown, briefTs, scriptTs, board, json: () => editor.getJSON(), empty: () => editor.isEmpty, flash, destroy: () => editor.destroy(), slides, setSlides, theme, setTheme, moveSlide, flashSlide, deckJson, setPlaceholder }
  return api
}

/** the outline of a brief's sections beside it: each one a row to jump to, and to drag into a new place */
export function mountOutline(el, d) {
  let dragging = null
  /** a deck's outline is its slides, by number: jump to one, drag it or Alt+arrow it to a new place */
  const drawSlides = (all) => {
    el.innerHTML = `<ol class="ol-slides">${all.map((x, i) => `<li draggable="true" data-id="${esc(x.id)}"><button type="button"><i>${i + 1}</i>${esc(x.title || "Untitled")}</button></li>`).join("")}</ol>`
    el.querySelectorAll("li").forEach((li) => {
      const id = li.dataset.id
      li.querySelector("button").onclick = () => d.flashSlide(id)
      li.ondragstart = (e) => { dragging = id; li.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id) }
      li.ondragend = () => { dragging = null; li.classList.remove("drag"); el.querySelectorAll(".over-a,.over-b").forEach((x) => x.classList.remove("over-a", "over-b")) }
      li.ondragover = (e) => {
        if (!dragging || dragging === id) return
        e.preventDefault()
        const r = li.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2
        li.classList.toggle("over-b", below)
        li.classList.toggle("over-a", !below)
      }
      li.ondragleave = () => li.classList.remove("over-a", "over-b")
      li.ondrop = (e) => {
        e.preventDefault()
        const below = li.classList.contains("over-b")
        li.classList.remove("over-a", "over-b")
        if (dragging && dragging !== id) d.moveSlide(dragging, below ? { after: id } : { before: id })
      }
      li.querySelector("button").onkeydown = (e) => {
        if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return
        e.preventDefault()
        const now = d.slides(), i = now.findIndex((x) => x.id === id)
        const t = now[i + (e.key === "ArrowUp" ? -1 : 1)]
        if (t) { d.moveSlide(id, e.key === "ArrowUp" ? { before: t.id } : { after: t.id }); requestAnimationFrame(() => el.querySelector(`li[data-id="${CSS.escape(id)}"] button`)?.focus()) }
      }
    })
  }
  const draw = () => {
    const deck = d.slides?.() ?? []
    if (deck.length) return drawSlides(deck)
    const s = d.sections()
    el.innerHTML = s.length ? `<ol>${s.map((x) => `<li draggable="true" data-h="${esc(x.heading)}"><span class="ol-grip" aria-hidden="true">⋮⋮</span><button type="button">${esc(x.heading || "Untitled")}</button></li>`).join("")}</ol>` : `<p class="ol-none">Sections appear here as the brief grows. Drag them to reorder.</p>`
    el.querySelectorAll("li").forEach((li) => {
      li.querySelector("button").onclick = () => d.flash(li.dataset.h)
      li.ondragstart = (e) => { dragging = li.dataset.h; li.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragging) }
      li.ondragend = () => { dragging = null; li.classList.remove("drag"); el.querySelectorAll(".over-a,.over-b").forEach((x) => x.classList.remove("over-a", "over-b")) }
      li.ondragover = (e) => {
        if (!dragging || dragging === li.dataset.h) return
        e.preventDefault()
        const r = li.getBoundingClientRect(), below = e.clientY > r.top + r.height / 2
        li.classList.toggle("over-b", below)
        li.classList.toggle("over-a", !below)
      }
      li.ondragleave = () => li.classList.remove("over-a", "over-b")
      li.ondrop = (e) => {
        e.preventDefault()
        const below = li.classList.contains("over-b")
        li.classList.remove("over-a", "over-b")
        if (dragging && dragging !== li.dataset.h) d.moveSection(dragging, below ? { after: li.dataset.h } : { before: li.dataset.h })
      }
      // the keyboard's way: Alt+arrows move the focused section
      li.querySelector("button").onkeydown = (e) => {
        if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return
        e.preventDefault()
        const all = d.sections(), i = all.findIndex((x) => x.heading === li.dataset.h)
        const t = all[i + (e.key === "ArrowUp" ? -1 : 1)]
        if (t) { d.moveSection(li.dataset.h, e.key === "ArrowUp" ? { before: t.heading } : { after: t.heading }); requestAnimationFrame(() => el.querySelector(`li[data-h="${CSS.escape(li.dataset.h)}"] button`)?.focus()) }
      }
    })
  }
  draw()
  d.editor.on("update", draw)
  return { draw, dispose: () => d.editor.off("update", draw) }
}
