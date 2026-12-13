// A deck out of the designer: a page that presents itself (one HTML file, nothing to load but its pictures), the same
// page printed a slide a sheet (PDF), and a PowerPoint file whose text stays text.
import { renderToStaticMarkup } from "react-dom/server"
import { SlideView, SLIDE_CSS, layoutOf, parts, leadNumber, facesOf, fontHrefs, paintOf, picOf, type Slide, type Theme } from "./slides"
import { designOf, type El } from "./design"

export type Deck = { title: string; slides: Slide[]; theme: Theme; pictures: Record<string, string>; picture?(url: string): Promise<Blob | null> }
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)
export const fileName = (title: string) => (title.trim().replace(/[^\w\s-]+/g, "").replace(/\s+/g, "-").slice(0, 60) || "deck").toLowerCase()

/** the deck as one page: a slide at a time fitted to the window (arrows, space, a click or a swipe move through it; N
 *  shows the notes), and printed, a slide a sheet */
export function deckHtml(d: Deck): string {
  const slides = d.slides.map((s, i) => `<div class="pg" data-i="${i}">${renderToStaticMarkup(<SlideView slide={s} n={i + 1} of={d.slides.length} theme={d.theme} picture={s.ref ? d.pictures[s.ref] : null} deck={d.title} pictures={d.pictures} />)}<aside class="nt">${esc(s.notes)}</aside></div>`).join("\n")
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(d.title || "Deck")}</title>
${fontHrefs([...new Set(d.slides.flatMap((s) => facesOf(d.theme, s.design)))]).map((h) => `<link rel="stylesheet" href="${esc(h)}">`).join("\n")}
<style>
html, body { margin: 0; height: 100%; background: #0b0b0c; overflow: hidden; }
.pg { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; }
.pg.on { display: flex; }
.pg > .dk-slide { flex: none; transform: scale(var(--k, 1)); }
.nt { position: fixed; left: 0; right: 0; bottom: 0; padding: 18px 28px; background: rgba(11,11,12,.86); color: #f4f2ed; font: 18px/1.5 ui-sans-serif, system-ui, sans-serif; white-space: pre-wrap; display: none; }
body.notes .pg.on .nt:not(:empty) { display: block; }
${SLIDE_CSS}
@page { size: 1920px 1080px; margin: 0; }
@media print {
  html, body { height: auto; overflow: visible; background: none; }
  .pg, .pg.on { position: static; display: block; width: 1920px; height: 1080px; break-after: page; }
  .pg > .dk-slide { transform: none; }
  .nt { display: none !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
</style></head><body>
${slides}
<script>
(() => {
  const pages = [...document.querySelectorAll(".pg")]
  let at = Math.min(pages.length - 1, Math.max(0, (parseInt(location.hash.slice(1), 10) || 1) - 1))
  const fit = () => document.documentElement.style.setProperty("--k", Math.min(innerWidth / 1920, innerHeight / 1080))
  const show = (i) => { at = Math.min(pages.length - 1, Math.max(0, i)); pages.forEach((p, n) => p.classList.toggle("on", n === at)); history.replaceState(null, "", "#" + (at + 1)) }
  addEventListener("resize", fit)
  addEventListener("keydown", (e) => {
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); show(at + 1) }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); show(at - 1) }
    else if (e.key === "Home") show(0); else if (e.key === "End") show(pages.length - 1)
    else if (e.key.toLowerCase() === "n") document.body.classList.toggle("notes")
    else if (e.key.toLowerCase() === "f") document.documentElement.requestFullscreen?.()
  })
  addEventListener("click", (e) => show(at + (e.clientX < innerWidth / 3 ? -1 : 1)))
  let x0 = null
  addEventListener("touchstart", (e) => (x0 = e.touches[0].clientX), { passive: true })
  addEventListener("touchend", (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) show(at + (dx < 0 ? 1 : -1)) })
  // a designed slide's words, set smaller until they fit their box (the designer does the same as it draws)
  const fitWords = () => document.querySelectorAll(".dk-text").forEach((el) => {
    const w = parseFloat(el.style.width), h = parseFloat(el.style.height)
    let s = parseFloat(el.style.fontSize)
    for (let i = 0; i < 40 && s > 14 && (el.scrollHeight > h + 2 || el.scrollWidth > w + 2); i++) { s = Math.max(14, Math.floor(s * 0.94)); el.style.fontSize = s + "px" }
  })
  const wasOn = pages.map((p) => p.style.display)
  pages.forEach((p) => (p.style.display = "flex"))
  ;(document.fonts ? document.fonts.ready : Promise.resolve()).then(() => { fitWords(); pages.forEach((p, n) => (p.style.display = wasOn[n])) })
  fit(); show(at)
})()
</script>
</body></html>`
}

export function download(name: string, blob: Blob) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
export const htmlBlob = (d: Deck) => new Blob([deckHtml(d)], { type: "text/html" })

/** the deck's page in a frame nobody sees, printed: the browser's own Save as PDF, a slide a sheet at 16:9 */
export function printDeck(d: Deck): Promise<void> {
  return new Promise((done) => {
    const f = document.createElement("iframe")
    f.setAttribute("aria-hidden", "true")
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden"
    f.srcdoc = deckHtml({ ...d, title: d.title || "Deck" })
    f.onload = async () => {
      // its pictures first, so no sheet prints with a hole in it
      await Promise.all([...f.contentDocument!.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r }))))
      f.contentWindow!.focus()
      f.contentWindow!.print()
      setTimeout(() => { f.remove(); done() }, 1000)
    }
    document.body.append(f)
  })
}

const hex = (c: string) => c.replace("#", "").toUpperCase()
/** a picture as a data URL, or null when it can't be read from here (another site's, without permission) */
/** a picture as a data: address. Read straight when its site shares it with the page; else through the caller (the
 *  API fetches it), since a picture from another site was a grey box in the file */
async function dataUrl(url: string, other?: (url: string) => Promise<Blob | null>): Promise<string | null> {
  const read = (b: Blob) => new Promise<string | null>((r) => { if (!/^image\//.test(b.type)) return r(null); const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.onerror = () => r(null); fr.readAsDataURL(b) })
  try { const r = await fetch(url, { mode: "cors" }); if (r.ok) { const d = await read(await r.blob()); if (d) return d } } catch {}
  try { const b = /^https:/.test(url) ? await other?.(url) : null; return b ? await read(b) : null } catch { return null }
}

/** the deck as a .pptx: each slide's words as text boxes laid out as its layout lays them (so they can be edited in
 *  PowerPoint, Keynote or Google Slides), its picture, and its notes as speaker notes. The writer is loaded when asked for. */
export async function pptxBlob(d: Deck): Promise<Blob> {
  const { default: Pptx } = await import("pptxgenjs")
  const p = new Pptx()
  p.layout = "LAYOUT_WIDE" // 13.333 x 7.5 in
  p.title = d.title || "Deck"
  const t = d.theme, font = t.body || "Helvetica Neue", headFont = t.head || font
  const logo = t.logo ? await dataUrl(t.logo, d.picture) : null
  const shapeOf = (data: string) => new Promise<number>((r) => { const im = new Image(); im.onload = () => r(im.naturalWidth / Math.max(1, im.naturalHeight)); im.onerror = () => r(0); im.src = data })
  // the canvas's pixels as inches, and its type as points (1920 px across 13.333 in)
  const inch = (px: number) => (px / 1920) * 13.333, pt = (px: number) => Math.round(px * 0.5 * 10) / 10
  for (const [i, s] of d.slides.entries()) {
    const pic = s.ref ? d.pictures[s.ref] : null
    const layout = layoutOf(s, !!pic)
    const design = layout === "free" ? designOf(s.design) : null
    if (design) {
      // a slide laid out by hand: each element as the thing it is in PowerPoint (text stays text, a box a shape)
      const sl = p.addSlide()
      const col = (c: string | undefined, dflt: string) => hex(paintOf(c, t, dflt))
      sl.background = { color: col(design.bg, "bg") }
      const full = picOf(design.picture, d.pictures)
      if (full) {
        const data = await dataUrl(full, d.picture)
        if (data) { const k = await shapeOf(data); const box = { w: 13.333, h: 7.5 }; const own = k > box.w / box.h ? { w: box.h * k, h: box.h } : { w: box.w, h: k ? box.w / k : box.h }; sl.addImage({ data, x: 0, y: 0, ...own, sizing: { type: "cover", w: box.w, h: box.h } }) }
        if (design.shade) sl.addShape("rect" as any, { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color: "000000", transparency: Math.round((1 - design.shade) * 100) }, line: { color: "000000", width: 0 } })
      }
      for (const e of design.els as El[]) {
        const at = { x: inch(e.x), y: inch(e.y), w: inch(e.w), h: inch(Math.max(e.h, 1)), ...(e.rotate ? { rotate: e.rotate } : {}) }
        const fade = e.opacity !== undefined ? Math.round((1 - e.opacity) * 100) : 0
        const line = e.stroke ? { color: col(e.stroke, "line"), width: Math.max(0.5, (e.strokeWidth ?? 2) * 0.5) } : { color: "FFFFFF", width: 0 }
        if (e.type === "box") sl.addShape((e.radius ? "roundRect" : "rect") as any, { ...at, fill: { color: col(e.fill, "accent"), transparency: fade }, line, ...(e.radius ? { rectRadius: Math.min(0.5, e.radius / Math.min(e.w, e.h || 1)) } : {}) })
        else if (e.type === "line") sl.addShape("line" as any, { x: at.x, y: at.y, w: at.w, h: inch(e.h), line: { color: col(e.color ?? e.stroke, "line"), width: Math.max(0.5, (e.strokeWidth ?? 3) * 0.5) } })
        else if (e.type === "image" || e.type === "logo") {
          const src = e.type === "logo" ? logo : picOf(e.src, d.pictures)
          const data = src ? (src.startsWith("data:") ? src : await dataUrl(src, d.picture)) : null
          if (!data) continue
          const k = await shapeOf(data)
          const fit = e.fit ?? (e.type === "logo" ? "contain" : "cover")
          const own = !k ? { w: at.w, h: at.h } : (k > at.w / at.h) === (fit === "cover") ? { w: at.h * k, h: at.h } : { w: at.w, h: at.w / k }
          sl.addImage({ data, ...at, ...own, sizing: { type: fit, w: at.w, h: at.h }, ...(fade ? { transparency: fade } : {}) })
        } else {
          const { bullets, text } = parts(e.text ?? "")
          const face = e.font === "head" ? headFont : !e.font || e.font === "body" ? font : e.font
          const say = (l: string) => { const w = l.replace(/\*\*?/g, ""); return e.upper ? w.toUpperCase() : w }
          const runs = [...text.map((l) => ({ text: say(l), options: { breakLine: true } })), ...bullets.map((l) => ({ text: say(l), options: { bullet: { indent: 20 }, breakLine: true } }))]
          const size = e.size ?? 48
          sl.addText(runs as any, { ...at, fontFace: face, fontSize: pt(size), bold: (e.weight ?? (e.font === "head" ? 650 : 400)) >= 600, italic: !!e.italic, color: col(e.color, "ink"), align: e.align ?? "left", valign: e.valign === "middle" ? "middle" : e.valign === "bottom" ? "bottom" : "top", margin: e.fill ? pt(size * 0.45) : 0, charSpacing: e.tracking ? pt(size * e.tracking) : 0, lineSpacingMultiple: e.leading ?? (size >= 96 ? 1.04 : size >= 60 ? 1.15 : 1.3), ...(e.fill ? { fill: { color: col(e.fill, "bg") } } : {}), ...(fade ? { transparency: fade } : {}), fit: "shrink" })
        }
      }
      if (s.notes.trim()) sl.addNotes(s.notes)
      continue
    }
    const { bullets, text } = parts(s.body)
    const closing = layout === "closing"
    const ink = hex(closing ? t.onAccent : t.ink), soft = hex(closing ? t.onAccent : t.soft), accent = hex(closing ? t.onAccent : t.accent)
    const sl = p.addSlide()
    sl.background = { color: hex(closing ? t.accent : t.bg) }
    const wide = layout === "split" ? 1920 * 0.54 - 240 : 1500
    const titlePx = ({ cover: 168, statement: 124, bullets: 84, split: 84, metric: 76, quote: 96, closing: 150 } as Record<string, number>)[layout]
    const bodyPx = ({ cover: 50, statement: 46, bullets: 50, split: 40, metric: 46, quote: 46, closing: 50 } as Record<string, number>)[layout]
    const body = (y: number, h: number, lines: string[], pts: string[], color: string) => {
      const runs = [...lines.map((l) => ({ text: l.replace(/\*\*?/g, ""), options: { breakLine: true, paraSpaceAfter: 10 } })), ...pts.map((l) => ({ text: l.replace(/\*\*?/g, ""), options: { bullet: { indent: 26 }, breakLine: true, paraSpaceAfter: 12 } }))]
      if (runs.length) sl.addText(runs as any, { x: inch(150), y: inch(y), w: inch(wide), h: inch(h), fontFace: font, fontSize: pt(bodyPx), color, valign: "top", margin: 0 })
    }
    const title = (y: number, h: number, valign: "top" | "bottom" | "middle" = "top") => sl.addText(s.title, { x: inch(150), y: inch(y), w: inch(wide), h: inch(h), fontFace: headFont, fontSize: pt(titlePx), bold: true, color: ink, valign, margin: 0, fit: "shrink" })
    if (layout === "cover") { sl.addShape("roundRect" as any, { x: inch(150), y: inch(330), w: inch(120), h: inch(14), fill: { color: accent }, line: { color: accent, width: 0 }, rectRadius: 0.1 }); title(370, 400, "bottom"); body(800, 150, text, bullets, soft) }
    else if (layout === "bullets") { title(150, 200); body(400, 520, text, bullets, ink) }
    else if (layout === "metric") {
      const num = leadNumber(text[0] ?? "") ?? leadNumber(s.title)
      sl.addText(num?.[0] ?? "", { x: inch(150), y: inch(170), w: inch(1500), h: inch(330), fontFace: font, fontSize: pt(330), bold: true, color: accent, valign: "bottom", margin: 0, fit: "shrink" })
      title(540, 190); body(750, 200, leadNumber(text[0] ?? "") ? [num![1], ...text.slice(1)] : text, bullets, soft)
    } else if (layout === "quote") { sl.addText("“", { x: inch(150), y: inch(170), w: inch(300), h: inch(190), fontFace: font, fontSize: pt(300), bold: true, color: accent, margin: 0 }); title(370, 330); body(730, 220, text, bullets, soft) }
    else { title(layout === "split" ? 250 : 300, 330, "bottom"); body(layout === "split" ? 630 : 680, 280, text, bullets, soft) }
    if (layout === "split" && pic) {
      const data = await dataUrl(pic, d.picture)
      const box = { x: inch(1920 * 0.54), y: inch(56), w: inch(1920 * 0.46 - 56), h: inch(1080 - 112) }
      // cover: the writer crops from the picture's own shape, so it is given that (at any size) and the box to fill;
      // given the box as its shape, it stretched the picture to it
      const shape = data ? await new Promise<number>((r) => { const im = new Image(); im.onload = () => r(im.naturalWidth / Math.max(1, im.naturalHeight)); im.onerror = () => r(0); im.src = data }) : 0
      const own = shape > box.w / box.h ? { w: box.h * shape, h: box.h } : { w: box.w, h: shape ? box.w / shape : box.h }
      if (data) sl.addImage({ data, x: box.x, y: box.y, ...own, sizing: { type: "cover", w: box.w, h: box.h } })
      else sl.addShape("rect" as any, { ...box, fill: { color: hex(t.line) }, line: { color: hex(t.line), width: 0 } })
    }
    sl.addText(`${i + 1} / ${d.slides.length}`, { x: inch(1920 - 150 - 300), y: inch(1080 - 100), w: inch(300), h: inch(40), align: "right", fontFace: font, fontSize: pt(24), color: soft, margin: 0 })
    if (logo) {
      const k = await shapeOf(logo), big = layout === "cover" || layout === "closing"
      const h = inch(big ? 84 : 38), w = Math.min(inch(big ? 520 : 260), k ? h * k : h)
      sl.addImage({ data: logo, x: inch(150), y: big ? inch(110) : inch(1080 - 106), w, h: k ? w / k : h })
    } else if (d.title) sl.addText(d.title, { x: inch(150), y: inch(1080 - 100), w: inch(900), h: inch(40), fontFace: font, fontSize: pt(24), color: soft, margin: 0 })
    if (s.notes.trim()) sl.addNotes(s.notes)
  }
  return (await p.write({ outputType: "blob" })) as Blob
}
