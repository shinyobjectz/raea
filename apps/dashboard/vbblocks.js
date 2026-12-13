// Ideate's blocks: what the agent composes with `show` when no other component fits (the API's voice-blocks.ts has
// the catalogue and checks every block before it gets here: a block is data, never markup). One card risen over the
// brief, its blocks stacked top to bottom, gone once it's answered or put away.
//   blockStack(host, show, { refs }) -> { el, done: Promise<values | null>, close(), answer(text) }
// values: what the blocks that ask hold, keyed by their id; null when it was put away. A show with nothing to ask
// resolves null. Ink only: shades of the page's own ink tell series and states apart, never a colour.
import { esc } from "/app.js"
import { mdHtml } from "/briefdoc.js"

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const CLOSE = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`
const SHADES = [1, 0.55, 0.3, 0.75, 0.42, 0.18]
const ASKS = new Set(["input", "choice", "toggle", "slider", "rating", "rank", "checklist", "buttons"])
const fmt = (n) => (Math.abs(n) >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : `${+Number(n).toFixed(2)}`)

/** a picture, a clip or a sound, from its address or from a reference they liked (by id) */
function media(x, refs, kind = "image") {
  const r = x.ref ? refs.find((y) => y.id === x.ref) : null
  const src = x.src ?? (kind === "video" ? (r?.video ?? null) : kind === "audio" ? (r?.audio ?? null) : (r?.image ?? null))
  if (kind === "video" && src) return `<video src="${esc(src)}" controls playsinline preload="metadata"${r?.image ? ` poster="${esc(r.image)}"` : ""}></video>`
  if (kind === "audio" && src) return `<audio src="${esc(src)}" controls preload="metadata"></audio>`
  const img = kind === "image" ? src : (r?.image ?? null)
  if (img) return `<img src="${esc(img)}" alt="${esc(x.caption ?? r?.title ?? "")}" referrerpolicy="no-referrer" loading="lazy">`
  return `<div class="bk-none">${esc(r?.title ?? x.caption ?? "Not found")}</div>`
}
const cap = (t) => (t ? `<figcaption>${esc(t)}</figcaption>` : "")

function chart(b) {
  const W = 440, H = 176, L = 6, B = 22, T = 20
  const all = b.series.flatMap((s) => s.values)
  if (b.kind === "pie") {
    const vals = b.series[0].values.map((v) => Math.max(0, v))
    const sum = vals.reduce((a, v) => a + v, 0) || 1
    let at = 0
    const C = 2 * Math.PI * 40
    const arcs = vals.map((v, i) => { const len = (v / sum) * C; const seg = `<circle r="40" cx="60" cy="60" fill="none" stroke="currentColor" stroke-opacity="${SHADES[i % SHADES.length]}" stroke-width="26" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-at}" transform="rotate(-90 60 60)"/>`; at += len; return seg }).join("")
    return `<div class="bk-pie"><svg viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="${esc(b.caption ?? "Shares")}">${arcs}</svg><ul>${vals.map((v, i) => `<li><i style="opacity:${SHADES[i % SHADES.length]}"></i>${esc(b.labels[i] ?? `#${i + 1}`)}<b>${Math.round((v / sum) * 100)}%</b></li>`).join("")}</ul></div>`
  }
  const max = Math.max(0, ...all), min = Math.min(0, ...all)
  const span = max - min || 1
  const n = Math.max(...b.series.map((s) => s.values.length), 1)
  const y = (v) => T + (H - T - B) * (1 - (v - min) / span)
  const slot = (W - L * 2) / n
  const labels = Array.from({ length: n }, (_, i) => (n <= 12 || i % Math.ceil(n / 12) === 0 ? `<text x="${L + slot * (i + 0.5)}" y="${H - 6}" text-anchor="middle">${esc(String(b.labels[i] ?? "").slice(0, 10))}</text>` : "")).join("")
  let marks = ""
  if (b.kind === "line") {
    marks = b.series.map((s, k) => `<polyline fill="none" stroke="currentColor" stroke-opacity="${SHADES[k % SHADES.length]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${s.values.map((v, i) => `${L + slot * (i + 0.5)},${y(v)}`).join(" ")}"/>${s.values.length <= 16 ? s.values.map((v, i) => `<circle cx="${L + slot * (i + 0.5)}" cy="${y(v)}" r="2.5" fill="currentColor" fill-opacity="${SHADES[k % SHADES.length]}"><title>${esc(`${s.name ? `${s.name}: ` : ""}${b.labels[i] ?? ""} ${fmt(v)}${b.unit ?? ""}`)}</title></circle>`).join("") : ""}`).join("")
  } else {
    const w = Math.min(46, (slot * 0.72) / b.series.length)
    marks = b.series.map((s, k) => s.values.map((v, i) => { const x = L + slot * (i + 0.5) - (w * b.series.length) / 2 + w * k; const top = Math.min(y(v), y(0)); return `<rect x="${x}" y="${top}" width="${Math.max(1, w - 2)}" height="${Math.max(1, Math.abs(y(v) - y(0)))}" rx="3" fill="currentColor" fill-opacity="${SHADES[k % SHADES.length]}"><title>${esc(`${s.name ? `${s.name}: ` : ""}${b.labels[i] ?? ""} ${fmt(v)}${b.unit ?? ""}`)}</title></rect>${b.series.length === 1 && n <= 10 ? `<text x="${x + (w - 2) / 2}" y="${top - 4}" text-anchor="middle" class="bk-v">${fmt(v)}${esc(b.unit ?? "")}</text>` : ""}` }).join("")).join("")
  }
  const legend = b.series.length > 1 ? `<ul class="bk-legend">${b.series.map((s, k) => `<li><i style="opacity:${SHADES[k % SHADES.length]}"></i>${esc(s.name || `Series ${k + 1}`)}</li>`).join("")}</ul>` : ""
  return `<svg class="bk-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(b.caption ?? "Chart")}"><line x1="${L}" x2="${W - L}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".14"/>${marks}${labels}</svg>${legend}`
}

/** a block that only shows, as markup */
function shown(b, refs) {
  switch (b.type) {
    // the brief's Markdown has no links: made here from its escaped output, https only
    case "text": return `<div class="bk-text">${mdHtml(b.text).replace(/\[([^\]<>]{1,120})\]\((https:\/\/[^\s)<>"&]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')}</div>`
    case "heading": return `<h4 class="bk-h">${esc(b.text)}</h4>`
    case "callout": return `<p class="bk-callout" data-tone="${esc(b.tone)}">${esc(b.text)}</p>`
    case "quote": return `<blockquote class="bk-quote">${esc(b.text)}${b.by ? `<cite>${esc(b.by)}</cite>` : ""}</blockquote>`
    case "image": case "video": case "audio": return `<figure class="bk-media">${media(b, refs, b.type)}${cap(b.caption)}</figure>`
    case "table": return `<div class="bk-scroll"><table class="bk-table">${b.columns.length ? `<thead><tr>${b.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>` : ""}<tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${b.caption ? `<p class="bk-cap">${esc(b.caption)}</p>` : ""}`
    case "list": return `<${b.ordered ? "ol" : "ul"} class="bk-list">${b.items.map((x) => `<li>${esc(x)}</li>`).join("")}</${b.ordered ? "ol" : "ul"}>`
    case "stats": return `<dl class="bk-stats">${b.items.map((x) => `<div><dd>${esc(x.value)}</dd><dt>${esc(x.label)}</dt>${x.note ? `<small>${esc(x.note)}</small>` : ""}</div>`).join("")}</dl>`
    case "chart": return `<figure class="bk-fig">${chart(b)}${cap(b.caption)}</figure>`
    case "timeline": return `<ol class="bk-time">${b.items.map((x) => `<li><time>${esc(x.at)}</time><div><b>${esc(x.label)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ""}</div></li>`).join("")}</ol>`
    case "steps": return `<ol class="bk-steps">${b.items.map((x) => `<li><b>${esc(x.label)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ""}</li>`).join("")}</ol>`
    case "pairs": return `<dl class="bk-pairs">${b.items.map((x) => `<dt>${esc(x.label)}</dt><dd>${esc(x.value)}</dd>`).join("")}</dl>`
    case "code": return `<div class="bk-code"><pre>${esc(b.text)}</pre><button type="button" class="bk-copy">Copy</button></div>`
    case "link": return `<a class="bk-link" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">${esc(b.label)}<span aria-hidden="true">↗</span></a>`
    case "progress": return `<div class="bk-prog">${b.label ? `<span>${esc(b.label)}</span>` : ""}<b>${Math.round(b.value * 100)}%</b><i><u style="width:${Math.round(b.value * 100)}%"></u></i>${b.note ? `<small>${esc(b.note)}</small>` : ""}</div>`
    case "divider": return `<hr class="bk-hr">`
  }
  return ""
}

/** a card's swatches: a palette as one thing to pick */
const strip = (colors) => (Array.isArray(colors) && colors.length ? `<span class="bk-strip">${colors.map((c) => `<i style="background:${esc(c)}" title="${esc(c)}"></i>`).join("")}</span>` : "")
/** the things a pickable block offers: what's drawn for each, and the name its pick comes back as */
function offers(b, refs) {
  if (b.type === "gallery") return b.items.map((x, i) => ({ name: x.caption || x.ref || `Picture ${i + 1}`, html: `${media(x, refs)}${x.caption ? `<small>${esc(x.caption)}</small>` : ""}` }))
  if (b.type === "cards") return b.items.map((x) => ({ name: x.title, html: `${x.src || x.ref ? media(x, refs) : ""}${strip(x.colors)}<b>${esc(x.title)}</b>${x.tag ? `<em>${esc(x.tag)}</em>` : ""}${x.body ? `<small>${esc(x.body)}</small>` : ""}` }))
  if (b.type === "compare") return b.columns.map((x) => ({ name: x.title, html: `${x.src || x.ref ? media(x, refs) : ""}${strip(x.colors)}<b>${esc(x.title)}</b>${x.tag ? `<em>${esc(x.tag)}</em>` : ""}<ul>${x.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` }))
  return b.colors.map((x) => ({ name: x.name || x.hex, html: `<i style="background:${esc(x.hex)}"></i><small>${esc(x.name || x.hex)}</small>${x.name ? `<code>${esc(x.hex)}</code>` : ""}` }))
}

export function blockStack(host, show, { refs = [] } = {}) {
  const el = document.createElement("div")
  el.className = "ch bk"
  el.setAttribute("role", "dialog")
  el.setAttribute("aria-label", show.title || "From the agent")
  const blocks = Array.isArray(show.blocks) ? show.blocks : []
  const asks = blocks.filter((b) => typeof b.id === "string")
  const values = {}
  const body = blocks.map((b, k) => {
    const label = b.label ? `<label class="bk-l" for="bk-${k}">${esc(b.label)}${b.required ? ` <span>needed</span>` : ""}</label>` : ""
    if (["gallery", "cards", "compare", "palette"].includes(b.type)) {
      const tag = b.pick ? "button" : "div"
      return `<section class="bk-b" data-k="${k}">${b.pick && b.label ? `<p class="bk-l">${esc(b.label)}${b.pick === "many" ? " <span>pick any</span>" : ""}</p>` : ""}<div class="bk-${b.type}${b.pick ? " pick" : ""}">${offers(b, refs).map((o, i) => `<${tag}${b.pick ? ` type="button" aria-pressed="false"` : ""} class="bk-o" data-i="${i}">${o.html}</${tag}>`).join("")}</div></section>`
    }
    if (!ASKS.has(b.type)) return `<section class="bk-b" data-k="${k}">${shown(b, refs)}</section>`
    let field = ""
    if (b.type === "input") field = b.kind === "long" ? `<textarea id="bk-${k}" rows="3" placeholder="${esc(b.placeholder ?? "")}">${esc(b.value ?? "")}</textarea>` : `<input id="bk-${k}" type="${b.kind === "text" ? "text" : esc(b.kind)}" placeholder="${esc(b.placeholder ?? "")}" value="${esc(b.value ?? "")}" autocomplete="off">`
    else if (b.type === "choice" || b.type === "buttons") field = `<div class="bk-opts">${b.options.map((o, i) => `<button type="button" class="bk-opt" data-i="${i}" aria-pressed="false">${esc(o)}</button>`).join("")}</div>`
    else if (b.type === "toggle") field = `<button type="button" id="bk-${k}" class="bk-toggle" role="switch" aria-checked="${b.value ? "true" : "false"}"><i></i></button>`
    else if (b.type === "slider") field = `<div class="bk-slider"><input id="bk-${k}" type="range" min="${b.min}" max="${b.max}" step="${b.step}" value="${b.value}"><output></output></div>`
    else if (b.type === "rating") field = `<div class="bk-rate" role="radiogroup">${Array.from({ length: b.max }, (_, i) => `<button type="button" class="bk-star" data-i="${i + 1}" role="radio" aria-checked="false" aria-label="${i + 1} of ${b.max}">${i + 1}</button>`).join("")}</div>`
    else if (b.type === "rank") field = `<ol class="bk-rank">${b.items.map((x) => `<li data-v="${esc(x)}"><span>${esc(x)}</span><button type="button" class="bk-up" aria-label="Move ${esc(x)} up">↑</button><button type="button" class="bk-down" aria-label="Move ${esc(x)} down">↓</button></li>`).join("")}</ol>`
    else if (b.type === "checklist") field = `<div class="bk-checks">${b.items.map((x, i) => `<label><input type="checkbox" data-i="${i}"${b.value?.includes(x) ? " checked" : ""}><span>${esc(x)}</span></label>`).join("")}</div>`
    return `<section class="bk-b bk-ask${b.type === "toggle" ? " row" : ""}" data-k="${k}">${label}${field}</section>`
  }).join("")
  el.innerHTML = `<div class="ch-q"><b>${esc(show.title || "")}</b><button type="button" class="ch-x" aria-label="Put away">${CLOSE}</button></div>
    ${show.note ? `<p class="bk-note">${esc(show.note)}</p>` : ""}
    <div class="bk-body">${body}</div>
    ${asks.length && !asks.every((b) => b.type === "buttons") ? `<div class="ch-foot"><button type="button" class="ch-ok">${esc(show.submit || "Done")}</button></div>` : ""}`
  host.append(el)

  let resolve, finished = false
  const done = new Promise((r) => (resolve = r))
  const finish = (v) => {
    if (finished) return
    finished = true
    el.querySelectorAll("video, audio").forEach((m) => m.pause())
    el.classList.add("out")
    setTimeout(() => el.remove(), still() ? 0 : 200)
    resolve(v)
  }
  const ok = el.querySelector(".ch-ok")
  /** what's needed and still empty holds Done back */
  const check = () => { if (ok) ok.disabled = asks.some((b) => b.required && (values[b.id] === undefined || values[b.id] === "" || (Array.isArray(values[b.id]) && !values[b.id].length))) }
  const submit = () => finish(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))))
  const set = (id, v) => { values[id] = v; check() }

  blocks.forEach((b, k) => {
    const sec = el.querySelector(`.bk-b[data-k="${k}"]`)
    if (!sec) return
    sec.querySelector(".bk-copy")?.addEventListener("click", (e) => { navigator.clipboard?.writeText(b.text); e.currentTarget.textContent = "Copied" })
    if (b.pick) {
      const names = offers(b, refs).map((o) => o.name)
      const many = b.pick === "many"
      const picked = new Set()
      sec.querySelectorAll(".bk-o").forEach((o) => (o.onclick = () => {
        const name = names[Number(o.dataset.i)]
        if (!many) { picked.clear(); sec.querySelectorAll(".bk-o").forEach((x) => x.setAttribute("aria-pressed", "false")) }
        picked.has(name) ? picked.delete(name) : picked.add(name)
        o.setAttribute("aria-pressed", String(picked.has(name)))
        set(b.id, many ? [...picked] : ([...picked][0] ?? ""))
      }))
      return
    }
    if (b.type === "input") {
      const i = sec.querySelector("input, textarea")
      const read = () => set(b.id, b.kind === "number" ? (i.value === "" ? "" : Number(i.value)) : i.value.trim())
      i.oninput = read
      if (b.kind !== "long") i.onkeydown = (e) => { if (e.key === "Enter" && ok && !ok.disabled) { e.preventDefault(); submit() } }
      read()
    } else if (b.type === "choice" || b.type === "buttons") {
      const picked = new Set(b.multi ? (b.value ?? []) : b.value ? [b.value] : [])
      const draw = () => sec.querySelectorAll(".bk-opt").forEach((o) => o.setAttribute("aria-pressed", String(picked.has(b.options[Number(o.dataset.i)]))))
      sec.querySelectorAll(".bk-opt").forEach((o) => (o.onclick = () => {
        const v = b.options[Number(o.dataset.i)]
        if (!b.multi) picked.clear()
        picked.has(v) ? picked.delete(v) : picked.add(v)
        draw()
        set(b.id, b.multi ? [...picked] : ([...picked][0] ?? ""))
        // a quick answer goes at once
        if (b.type === "buttons") setTimeout(submit, still() ? 0 : 140)
      }))
      draw()
      if (picked.size) set(b.id, b.multi ? [...picked] : [...picked][0])
    } else if (b.type === "toggle") {
      const t = sec.querySelector(".bk-toggle")
      t.onclick = () => { const on = t.getAttribute("aria-checked") !== "true"; t.setAttribute("aria-checked", String(on)); set(b.id, on) }
      set(b.id, !!b.value)
    } else if (b.type === "slider") {
      const i = sec.querySelector("input"), o = sec.querySelector("output")
      const read = () => { o.textContent = `${+Number(i.value).toFixed(2)}${b.unit ? ` ${b.unit}` : ""}`; set(b.id, Number(i.value)) }
      i.oninput = read
      read()
    } else if (b.type === "rating") {
      const stars = [...sec.querySelectorAll(".bk-star")]
      const draw = (n) => stars.forEach((s) => { s.setAttribute("aria-checked", String(Number(s.dataset.i) === n)); s.classList.toggle("on", Number(s.dataset.i) <= n) })
      stars.forEach((s) => (s.onclick = () => { draw(Number(s.dataset.i)); set(b.id, Number(s.dataset.i)) }))
      if (b.value) { draw(b.value); set(b.id, b.value) }
    } else if (b.type === "rank") {
      const ol = sec.querySelector(".bk-rank")
      const read = () => set(b.id, [...ol.children].map((li) => li.dataset.v))
      ol.onclick = (e) => {
        const li = e.target.closest("li")
        if (!li) return
        if (e.target.closest(".bk-up") && li.previousElementSibling) ol.insertBefore(li, li.previousElementSibling)
        else if (e.target.closest(".bk-down") && li.nextElementSibling) ol.insertBefore(li.nextElementSibling, li)
        read()
      }
      read()
    } else if (b.type === "checklist") {
      const read = () => set(b.id, [...sec.querySelectorAll("input:checked")].map((c) => b.items[Number(c.dataset.i)]))
      sec.onchange = read
      read()
    }
  })
  check()
  ok?.addEventListener("click", submit)
  el.querySelector(".ch-x").onclick = () => finish(null)
  // the first thing to type in takes the caret, so a form is ready as it rises
  setTimeout(() => el.querySelector(".bk-ask input:not([type=range]):not([type=checkbox]), .bk-ask textarea")?.focus({ preventScroll: true }), 60)

  return {
    el,
    done,
    close: () => finish(null),
    /** said aloud: an option's name picks it (a show with one thing to pick from), "done" sends what's filled in */
    answer(said) {
      const s = String(said).toLowerCase().trim()
      if (!asks.length) return false
      if (ok && !ok.disabled && /^(done|that'?s (it|all)|send( it)?|submit|use (these|that|those))\b/.test(s)) { submit(); return true }
      if (asks.length !== 1 || s.split(/\s+/).length > 8) return false
      const b = asks[0]
      const k = blocks.indexOf(b)
      const sec = el.querySelector(`.bk-b[data-k="${k}"]`)
      const opts = b.pick ? offers(b, refs).map((o) => o.name) : (b.type === "choice" || b.type === "buttons") ? b.options : null
      if (opts) {
        const i = opts.findIndex((o) => s.includes(String(o).toLowerCase()))
        if (i < 0) return false
        sec.querySelectorAll(b.pick ? ".bk-o" : ".bk-opt")[i]?.click()
        if (b.type !== "buttons" && !b.multi && b.pick !== "many") submit()
        return true
      }
      if (b.type === "toggle" && /^(yes|yeah|yep|sure|no|nope)\b/.test(s)) { set(b.id, /^(yes|yeah|yep|sure)/.test(s)); submit(); return true }
      return false
    },
  }
}

/** what they entered, as the agent hears it when no interrupt carries it (a rehearsal, a run that was cut short):
 *  the same line the API writes from an answered interrupt */
export function answerText(show, values) {
  const parts = (show.blocks ?? []).filter((b) => typeof b.id === "string").flatMap((b) => {
    const v = values?.[b.id]
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return []
    const said = Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "yes" : "no") : `${v}${b.type === "slider" && b.unit ? ` ${b.unit}` : ""}`
    return [`${b.label || b.id}: ${said}`]
  })
  return parts.length ? `[Answered${show.title ? ` "${show.title}"` : ""}: ${parts.join("; ")}]` : ""
}

export const BLOCKS_CSS = `
/* tall, so it keeps clear of the bar and the caption under it: the layer centres it in what's left above them */
.vb-layer > .bk { max-height: min(680px, calc(100dvh - 300px)); margin-bottom: 150px; overflow: hidden; }
.bk { width: min(560px, calc(100vw - 40px)); max-height: min(680px, calc(100dvh - 300px)); display: flex; flex-direction: column; }
.bk > .ch-q { flex: none; } .bk > .ch-q b:empty { display: none; } .bk > .ch-q:has(b:empty) { justify-content: flex-end; margin-bottom: 0; }
.bk-note { margin: -6px 2px 12px; font-size: 13px; color: var(--ink-3); }
.bk-body { overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 14px; padding: 2px; margin: -2px; }
.bk > .ch-foot { flex: none; }
.bk-b { min-width: 0; font-size: 14px; line-height: 1.5; }
.bk-text > :first-child { margin-top: 0; } .bk-text > :last-child { margin-bottom: 0; } .bk-text a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }
.bk-h { margin: 4px 0 -6px; font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3); }
.bk-callout { margin: 0; padding: 10px 12px; border-radius: 12px; background: color-mix(in srgb, var(--ink) 5%, transparent); font-size: 13.5px; }
.bk-callout[data-tone="warn"], .bk-callout[data-tone="bad"] { background: color-mix(in srgb, var(--ink) 9%, transparent); font-weight: 500; }
.bk-quote { margin: 0; padding-left: 12px; border-left: 2px solid color-mix(in srgb, var(--ink) 22%, transparent); font-size: 15px; }
.bk-quote cite { display: block; margin-top: 4px; font-style: normal; font-size: 12.5px; color: var(--ink-3); }
.bk-media, .bk-fig { margin: 0; } .bk-media img, .bk-media video { display: block; width: 100%; max-height: 46dvh; object-fit: contain; border-radius: 12px; background: color-mix(in srgb, var(--ink) 5%, transparent); } .bk-media audio { width: 100%; }
.bk figcaption, .bk-cap { margin: 6px 2px 0; font-size: 12px; color: var(--ink-3); }
.bk-none { display: grid; place-items: center; min-height: 64px; padding: 8px; border-radius: 12px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink-3); font-size: 12px; text-align: center; }
.bk-scroll { overflow-x: auto; } .bk-table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
.bk-table th { text-align: left; font-weight: 600; font-size: 11.5px; color: var(--ink-3); padding: 0 10px 6px 0; white-space: nowrap; }
.bk-table td { padding: 7px 10px 7px 0; border-top: 1px solid color-mix(in srgb, var(--ink) 8%, transparent); vertical-align: top; }
.bk-list { margin: 0; padding-left: 20px; } .bk-list li + li { margin-top: 3px; }
.bk-stats { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; }
.bk-stats > div { padding: 10px 12px; border-radius: 12px; background: color-mix(in srgb, var(--ink) 4%, transparent); display: flex; flex-direction: column; }
.bk-stats dd { margin: 0; font-size: 22px; font-weight: 600; letter-spacing: -.01em; } .bk-stats dt { font-size: 12px; color: var(--ink-3); } .bk-stats small { font-size: 11.5px; color: var(--ink-4, var(--ink-3)); }
.bk-chart { display: block; width: 100%; height: auto; color: var(--ink); } .bk-chart text { font-size: 10px; fill: var(--ink-3); } .bk-chart .bk-v { fill: var(--ink); font-weight: 600; }
.bk-legend, .bk-pie ul { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--ink-3); }
.bk-legend i, .bk-pie i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; background: var(--ink); margin-right: 6px; }
.bk-pie { display: flex; align-items: center; gap: 18px; color: var(--ink); } .bk-pie ul { flex-direction: column; margin: 0; } .bk-pie b { margin-left: 8px; color: var(--ink); font-weight: 600; }
.bk-time, .bk-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.bk-time li { display: grid; grid-template-columns: 72px 1fr; gap: 12px; padding: 7px 0; border-top: 1px solid color-mix(in srgb, var(--ink) 8%, transparent); } .bk-time li:first-child { border-top: 0; }
.bk-time time { font-size: 12.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; padding-top: 1px; }
.bk-time b, .bk-steps b { display: block; font-weight: 600; } .bk-time small, .bk-steps small { display: block; font-size: 12.5px; color: var(--ink-3); }
.bk-steps { counter-reset: bk; gap: 10px; } .bk-steps li { counter-increment: bk; position: relative; padding-left: 32px; }
.bk-steps li::before { content: counter(bk); position: absolute; left: 0; top: 0; width: 22px; height: 22px; border-radius: 99px; display: grid; place-items: center; font-size: 11.5px; font-weight: 600; background: color-mix(in srgb, var(--ink) 7%, transparent); }
.bk-pairs { margin: 0; display: grid; grid-template-columns: minmax(90px, auto) 1fr; gap: 6px 16px; font-size: 13.5px; } .bk-pairs dt { color: var(--ink-3); } .bk-pairs dd { margin: 0; }
.bk-code { position: relative; } .bk-code pre { margin: 0; padding: 12px 64px 12px 12px; border-radius: 12px; background: color-mix(in srgb, var(--ink) 5%, transparent); font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; }
.bk-copy { position: absolute; top: 8px; right: 8px; height: 24px; padding: 0 10px; border: 0; border-radius: 99px; background: var(--card, #fff); color: var(--ink-3); font-size: 11.5px !important; cursor: pointer; }
.bk-link { display: inline-flex; gap: 6px; align-items: center; color: var(--ink); font-weight: 600; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--ink) 25%, transparent); text-underline-offset: 3px; }
.bk-prog { display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; font-size: 13px; } .bk-prog i { grid-column: 1 / -1; height: 6px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 8%, transparent); overflow: hidden; } .bk-prog u { display: block; height: 100%; background: var(--ink); border-radius: 99px; } .bk-prog small { grid-column: 1 / -1; color: var(--ink-3); font-size: 12px; } .bk-prog b:first-child { grid-column: 2; }
.bk-hr { border: 0; height: 1px; margin: 2px 0; background: color-mix(in srgb, var(--ink) 9%, transparent); }
.bk-gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; }
.bk-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.bk-compare { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
.bk-palette { display: flex; flex-wrap: wrap; gap: 8px; }
.bk-o { all: unset; box-sizing: border-box; display: flex; flex-direction: column; gap: 3px; min-width: 0; padding: 10px; border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); font-size: 13px; line-height: 1.4; color: var(--ink); }
.bk-gallery .bk-o { padding: 4px; } .bk-o img, .bk-o video { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 10px; margin-bottom: 4px; } .bk-gallery .bk-o small { padding: 0 4px 3px; }
.bk-o b { font-weight: 600; font-size: 14px; } .bk-o small { color: var(--ink-3); font-size: 12.5px; } .bk-o em { align-self: flex-start; font-style: normal; font-size: 11px; color: var(--ink-3); padding: 1px 7px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 7%, transparent); }
.bk-strip { display: flex; height: 44px; border-radius: 10px; overflow: hidden; margin-bottom: 6px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 10%, transparent); } .bk-strip i { flex: 1; }
.bk-o ul { margin: 4px 0 0; padding-left: 16px; color: var(--ink-2, var(--ink)); font-size: 12.5px; }
.bk-palette .bk-o { width: 84px; padding: 6px; } .bk-palette .bk-o i { display: block; height: 52px; border-radius: 9px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 10%, transparent); } .bk-o code { font: 11px ui-monospace, Menlo, monospace; color: var(--ink-3); }
.pick > .bk-o { cursor: pointer; transition: background .15s, box-shadow .15s; } .pick > .bk-o:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.pick > .bk-o[aria-pressed="true"] { box-shadow: 0 0 0 2px var(--ink); background: color-mix(in srgb, var(--ink) 7%, transparent); }
.pick > .bk-o:focus-visible, .bk-opt:focus-visible, .bk-star:focus-visible, .bk-toggle:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.bk-l { display: block; margin: 0 2px 6px; font-size: 13px; font-weight: 600; } .bk-l span { font-weight: 400; color: var(--ink-3); font-size: 12px; margin-left: 4px; }
.bk-ask.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; } .bk-ask.row .bk-l { margin-bottom: 0; }
.bk-ask input[type="text"], .bk-ask input[type="number"], .bk-ask input[type="email"], .bk-ask input[type="url"], .bk-ask input[type="date"], .bk-ask input[type="time"], .bk-ask textarea { width: 100%; box-sizing: border-box; border: 0; border-radius: 12px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); padding: 10px 12px; font: inherit; font-size: 14px; resize: vertical; }
.bk-ask input:focus, .bk-ask textarea:focus { outline: 2px solid color-mix(in srgb, var(--ink) 30%, transparent); }
.bk-ask input[type="color"] { width: 56px; height: 36px; padding: 2px; border: 0; border-radius: 10px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.bk-opts { display: flex; flex-wrap: wrap; gap: 6px; }
.bk-opt { border: 0; border-radius: 99px; padding: 8px 14px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font-size: 13.5px !important; cursor: pointer; }
.bk-opt:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); } .bk-opt[aria-pressed="true"] { background: var(--ink); color: var(--card, #fff); }
.bk-toggle { flex: none; width: 42px; height: 26px; border: 0; padding: 3px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 14%, transparent); cursor: pointer; transition: background .15s; }
.bk-toggle i { display: block; width: 20px; height: 20px; border-radius: 99px; background: var(--card, #fff); transition: transform .15s; } .bk-toggle[aria-checked="true"] { background: var(--ink); } .bk-toggle[aria-checked="true"] i { transform: translateX(16px); }
.bk-slider { display: flex; align-items: center; gap: 12px; } .bk-slider input { flex: 1; accent-color: var(--ink); } .bk-slider output { min-width: 56px; text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
.bk-rate { display: flex; gap: 6px; } .bk-star { width: 34px; height: 34px; border: 0; border-radius: 99px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink-3); font-size: 13px !important; font-weight: 600; cursor: pointer; } .bk-star.on { background: var(--ink); color: var(--card, #fff); }
.bk-rank { list-style: none; margin: 0; padding: 0; counter-reset: rk; display: flex; flex-direction: column; gap: 6px; }
.bk-rank li { counter-increment: rk; display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-radius: 12px; background: color-mix(in srgb, var(--ink) 4%, transparent); } .bk-rank li::before { content: counter(rk); width: 16px; font-size: 12px; font-weight: 600; color: var(--ink-3); } .bk-rank span { flex: 1; min-width: 0; }
.bk-rank button { width: 28px; height: 28px; border: 0; border-radius: 99px; background: none; color: var(--ink-3); cursor: pointer; } .bk-rank button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink); } .bk-rank li:first-child .bk-up, .bk-rank li:last-child .bk-down { visibility: hidden; }
.bk-checks { display: flex; flex-direction: column; gap: 2px; } .bk-checks label { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 10px; cursor: pointer; } .bk-checks label:hover { background: color-mix(in srgb, var(--ink) 4%, transparent); } .bk-checks input { width: 16px; height: 16px; accent-color: var(--ink); margin: 0; }
@media (max-width: 520px) { .bk-compare { grid-auto-flow: row; } }
@media (prefers-reduced-motion: reduce) { .bk-toggle, .bk-toggle i, .pick > .bk-o { transition: none; } }
`
