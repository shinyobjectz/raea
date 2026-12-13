// The deck designer: Ideate's slides as they'll be shown. A rail of slides to pick, reorder, add and remove; the slide on
// its canvas, typed into in place; its layout, picture and notes under it; the deck's theme; Present; and Export
// (PowerPoint, PDF, a web page that presents itself). It owns no deck: every change goes to the caller (onSlides,
// onTheme), which keeps it in the document, and the caller sets the deck again when the agent changes it (set()).
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { createRoot } from "react-dom/client"
import { LAYOUTS, SLIDE_CSS, Scaled, SlideView, THEMES, brandThemes, layoutOf, themeOf, type Slide, type Theme } from "./slides"
import { download, fileName, htmlBlob, pptxBlob, printDeck, type Deck } from "./export"

export type Ref = { id: string; title?: string; image?: string | null }
export type DesignerOpts = {
  title: string
  slides: Slide[]
  theme?: string | null
  /** the document's references: a slide's picture is one of them */
  refs(): Ref[]
  onSlides(list: Slide[]): void
  onTheme(id: string): void
  onClose(): void
  /** the slide it opens on (the one the document's block was showing) */
  at?: string
  /** a picture the page can't read itself (another site's), fetched for the export; null when it can't be had */
  picture?(url: string): Promise<Blob | null>
  /** whose deck it is (the client the session is for): its colours make themes named for it */
  brand?: { name: string; colors: string[]; fonts?: string[]; logo?: string } | null
}
/** The deck as the document shows it: one slide at a time at the block's width, stepped through with its arrows or the
 *  arrow keys. Nothing is typed here: Edit (the caller's) opens the designer over the page on the slide in view. */
export type ViewerOpts = { title: string; slides: Slide[]; theme?: string | null; refs(): Ref[]; at?: string; onAt?(id: string): void; onOpen?(id: string): void }
type State = { title: string; slides: Slide[]; theme: string }

const newId = () => `sl-${Math.random().toString(16).slice(2, 8).padEnd(6, "0")}`

export function mountDesigner(host: HTMLElement, o: DesignerOpts) {
  let state: State = { title: o.title, slides: o.slides, theme: themeOf(o.theme).id }
  const subs = new Set<() => void>()
  const store = { get: () => state, sub: (f: () => void) => (subs.add(f), () => subs.delete(f)) }
  const put = (next: Partial<State>) => { state = { ...state, ...next }; subs.forEach((f) => f()) }
  if (!document.getElementById("dk-css")) document.head.append(Object.assign(document.createElement("style"), { id: "dk-css", textContent: SLIDE_CSS + CHROME_CSS }))
  const root = createRoot(host)
  root.render(<Designer store={store} o={o} put={(n) => { put(n); if (n.slides) o.onSlides(n.slides); if (n.theme) o.onTheme(n.theme) }} />)
  return {
    /** the deck as it now stands (the agent changed it, or its title did) */
    set(next: Partial<State>) { put(next) },
    close() { root.unmount() },
  }
}

/** the deck as a PowerPoint file, downloaded: the page's own button, without the designer open */
export async function downloadDeck(o: { title: string; slides: Slide[]; theme?: string | null; refs(): Ref[]; picture?(url: string): Promise<Blob | null> }) {
  const pictures = Object.fromEntries(o.refs().filter((r) => r.image).map((r) => [r.id, r.image as string]))
  download(`${fileName(o.title)}.pptx`, await pptxBlob({ title: o.title, slides: o.slides, theme: themeOf(o.theme), pictures, picture: o.picture }))
}

export function mountViewer(host: HTMLElement, o: ViewerOpts) {
  let state: State = { title: o.title, slides: o.slides, theme: themeOf(o.theme).id }
  const subs = new Set<() => void>()
  const store = { get: () => state, sub: (f: () => void) => (subs.add(f), () => subs.delete(f)) }
  if (!document.getElementById("dk-css")) document.head.append(Object.assign(document.createElement("style"), { id: "dk-css", textContent: SLIDE_CSS + CHROME_CSS }))
  const root = createRoot(host)
  root.render(<Viewer store={store} o={o} />)
  return {
    set(next: Partial<State>) { state = { ...state, ...next, ...(next.theme !== undefined ? { theme: themeOf(next.theme).id } : {}) }; subs.forEach((f) => f()) },
    close() { root.unmount() },
  }
}

function Viewer({ store, o }: { store: { get(): State; sub(f: () => void): () => void }; o: ViewerOpts }) {
  const { title, slides, theme: themeId } = useSyncExternalStore(store.sub, store.get)
  const theme = themeOf(themeId)
  const [at, setAt] = useState(o.at ?? slides[0]?.id ?? "")
  const el = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    // off the page for a moment (the block redrew, or shows its outline) it keeps the width it had
    const fit = () => setW((was) => el.current?.clientWidth || was)
    fit()
    const ro = new ResizeObserver(fit)
    if (el.current) ro.observe(el.current)
    return () => ro.disconnect()
  }, [])
  const pictures = Object.fromEntries(o.refs().filter((r) => r.image).map((r) => [r.id, r.image as string]))
  const i = Math.max(0, slides.findIndex((s) => s.id === at))
  const slide = slides[i]
  const go = (d: number) => { const n = slides[Math.min(slides.length - 1, Math.max(0, i + d))]; if (n && n.id !== slide?.id) { setAt(n.id); o.onAt?.(n.id) } }
  return (
    <div className="dv" ref={el} tabIndex={0} role="group" aria-roledescription="deck" aria-label={`${title || "The deck"}: slide ${i + 1} of ${slides.length}`}
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); go(1) } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); go(-1) } else if (e.key === "Home") { e.preventDefault(); go(-slides.length) } else if (e.key === "End") { e.preventDefault(); go(slides.length) } else if (e.key === "Enter" && slide) { e.preventDefault(); o.onOpen?.(slide.id) } }}>
      {slide && w ? <div className="dv-face" onDoubleClick={() => o.onOpen?.(slide.id)}><Scaled width={w}><SlideView pictures={pictures} key={slide.id} slide={slide} n={i + 1} of={slides.length} theme={theme} picture={slide.ref ? pictures[slide.ref] : null} deck={title} /></Scaled></div> : null}
      <div className="dv-bar">
        <button type="button" className="dv-step" aria-label="Previous slide" title="Previous slide (←)" disabled={i === 0} onClick={() => go(-1)}>‹</button>
        <span className="dv-n" aria-live="polite">{slides.length ? i + 1 : 0} / {slides.length}</span>
        <button type="button" className="dv-step" aria-label="Next slide" title="Next slide (→)" disabled={i >= slides.length - 1} onClick={() => go(1)}>›</button>
      </div>
    </div>
  )
}

function Designer({ store, o, put }: { store: { get(): State; sub(f: () => void): () => void }; o: DesignerOpts; put(n: Partial<State>): void }) {
  const { title, slides, theme: themeId } = useSyncExternalStore(store.sub, store.get)
  const theme = themeOf(themeId)
  const [at, setAt] = useState(o.at && slides.some((s) => s.id === o.at) ? o.at : (slides[0]?.id ?? ""))
  const [menu, setMenu] = useState<"" | "export" | "style" | "layout">("")
  const [rail, setRail] = useState(railWidth)
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 760)
  const [busy, setBusy] = useState("")
  const [show, setShow] = useState(false)
  const [drag, setDrag] = useState<string | null>(null)
  const refs = o.refs().filter((r) => r.image)
  const pictures = Object.fromEntries(refs.map((r) => [r.id, r.image as string]))
  const i = Math.max(0, slides.findIndex((s) => s.id === at))
  const slide = slides[i]
  // the themes on offer: the brand's own first (made from its colours), then raea's; a deck already on some other
  // brand's theme keeps it in the list
  const themes: Theme[] = [...(o.brand ? brandThemes(o.brand.name, o.brand.colors, o.brand.fonts ?? [], o.brand.logo ?? "") : []), ...THEMES]
  if (!themes.some((t) => t.id === theme.id)) themes.unshift(theme)
  const railW = narrow ? 132 : rail
  const thumbW = Math.max(72, railW - 56)
  const step = (d: number) => { const n = slides[Math.min(slides.length - 1, Math.max(0, i + d))]; if (n) setAt(n.id) }
  useEffect(() => { const f = () => setNarrow(window.innerWidth <= 760); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f) }, [])
  // a menu closes on a click anywhere else
  useEffect(() => { if (!menu) return; const f = (e: MouseEvent) => { if (!(e.target as HTMLElement)?.closest?.(".dz-pop, [aria-haspopup]")) setMenu("") }; window.addEventListener("click", f); return () => window.removeEventListener("click", f) }, [menu])
  // the slide in hand stays in sight in the rail
  useEffect(() => { document.querySelector(".dz-thumb.on")?.scrollIntoView({ block: "nearest" }) }, [slide?.id])
  const deck = (): Deck => ({ title, slides, theme, pictures, picture: o.picture })
  const change = (id: string, patch: Partial<Slide>) => put({ slides: slides.map((s) => { if (s.id !== id) return s; const n = { ...s, ...patch }; if (!n.ref) delete n.ref; if (!n.layout || n.layout === "auto") delete n.layout; return n }) })
  const add = () => { const s: Slide = { id: newId(), kind: "other", title: "", body: "", notes: "" }; put({ slides: [...slides.slice(0, i + 1), s, ...slides.slice(i + 1)] }); setAt(s.id) }
  const copy = () => { if (!slide) return; const s = { ...slide, id: newId() }; put({ slides: [...slides.slice(0, i + 1), s, ...slides.slice(i + 1)] }); setAt(s.id) }
  const remove = () => { if (!slide) return; const out = slides.filter((s) => s.id !== slide.id); put({ slides: out }); setAt(out[Math.min(i, out.length - 1)]?.id ?? "") }
  const move = (id: string, before: string) => { if (id === before) return; const s = slides.find((x) => x.id === id); if (!s) return; const out = slides.filter((x) => x.id !== id); const j = out.findIndex((x) => x.id === before); out.splice(j < 0 ? out.length : j, 0, s); put({ slides: out }) }

  // the keys: up and down through the deck when nothing's being typed in; Escape leaves (the show first, then the menu)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // typing in the designer, that is: the document under it may still hold the caret
      const typing = (e.target as HTMLElement)?.closest?.(".dz")?.contains(e.target as Node) ? (e.target as HTMLElement).closest("input, textarea, select, [contenteditable]") : null
      // Escape is the designer's own here: the dialog it sits in would otherwise take it as its cancel and close the designer whole
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); if (typing) (e.target as HTMLElement).blur(); else if (show) setShow(false); else if (menu) setMenu(""); else o.onClose(); return }
      // a menu and the rail's handle take the arrows themselves
      if (typing || menu || (e.target as HTMLElement)?.closest?.(".dz-grip") || e.metaKey || e.ctrlKey || e.altKey) return
      const d = show ? (["ArrowRight", "ArrowDown", " ", "Enter", "PageDown"].includes(e.key) ? 1 : ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key) ? -1 : 0)
        : ["ArrowDown", "ArrowRight", "PageDown"].includes(e.key) ? 1 : ["ArrowUp", "ArrowLeft", "PageUp"].includes(e.key) ? -1 : e.key === "Home" ? -slides.length : e.key === "End" ? slides.length : 0
      if (d) { e.preventDefault(); e.stopPropagation(); step(d) }
    }
    window.addEventListener("keydown", key, true)
    return () => window.removeEventListener("keydown", key, true)
  })

  const out = async (kind: "pptx" | "pdf" | "html") => {
    setMenu("")
    setBusy(kind === "pptx" ? "Writing the PowerPoint file" : kind === "pdf" ? "Opening print: choose Save as PDF" : "")
    try {
      if (kind === "pptx") download(`${fileName(title)}.pptx`, await pptxBlob(deck()))
      else if (kind === "pdf") await printDeck(deck())
      else download(`${fileName(title)}.html`, htmlBlob(deck()))
      setBusy("")
    } catch (e) { setBusy(`That didn't export: ${e instanceof Error ? e.message : String(e)}`) }
  }

  return (
    <div className="dz" data-theme={theme.id}>
      <header className="dz-top">
        <button type="button" className="dz-back" onClick={o.onClose} aria-label="Back to the document">←</button>
        <b className="dz-title">{title || "Untitled deck"}</b>
        <small className="dz-count">{slides.length} slide{slides.length === 1 ? "" : "s"}</small>
        <span className="dz-gap" />
        <Pick cls="dz-style" label="Style" open={menu === "style"} onOpen={(y) => setMenu(y ? "style" : "")} value={theme.id} onPick={(id) => put({ theme: id })} align="right"
          options={themes.map((t) => ({ id: t.id, name: t.name, why: t.why, mark: <i className="dz-sw" style={{ background: t.bg }}><i style={{ background: t.accent }} /></i> }))} />
        <button type="button" className="dz-btn dz-present" disabled={!slides.length} onClick={() => setShow(true)}>Present</button>
        <div className="dz-out">
          <button type="button" className="dz-btn dz-export" disabled={!slides.length} aria-haspopup="menu" aria-expanded={menu === "export"} onClick={() => setMenu(menu === "export" ? "" : "export")}>Export</button>
          {menu === "export" ? <div className="dz-menu dz-pop" role="menu">
            <button type="button" role="menuitem" data-out="pptx" onClick={() => out("pptx")}><b>PowerPoint</b><small>.pptx, text stays editable; opens in Keynote and Google Slides</small></button>
            <button type="button" role="menuitem" data-out="pdf" onClick={() => out("pdf")}><b>PDF</b><small>through print: a slide a page</small></button>
            <button type="button" role="menuitem" data-out="html" onClick={() => out("html")}><b>Web page</b><small>one .html file that presents itself</small></button>
          </div> : null}
        </div>
      </header>
      {busy ? <p className="dz-busy" role="status">{busy}</p> : null}
      <div className="dz-main">
        <ol className="dz-rail" aria-label="Slides" style={{ width: railW }}>
          {slides.map((s, n) => (
            <li key={s.id} className={`dz-thumb${s.id === slide?.id ? " on" : ""}${drag === s.id ? " drag" : ""}`} data-id={s.id} draggable
              onDragStart={(e) => { setDrag(s.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id) }} onDragEnd={() => setDrag(null)}
              onDragOver={(e) => { if (drag) e.preventDefault() }} onDrop={(e) => { e.preventDefault(); if (drag) move(drag, s.id); setDrag(null) }}>
              <button type="button" aria-label={`Slide ${n + 1}: ${s.title || "untitled"}`} aria-current={s.id === slide?.id ? "true" : undefined} onClick={() => setAt(s.id)}>
                <i>{n + 1}</i>
                <Scaled width={thumbW}><SlideView pictures={pictures} slide={s} n={n + 1} of={slides.length} theme={theme} picture={s.ref ? pictures[s.ref] : null} deck={title} /></Scaled>
              </button>
            </li>
          ))}
          <li className="dz-thumb add"><button type="button" className="dz-add" style={{ width: thumbW, height: Math.round((thumbW * 9) / 16) }} onClick={add} aria-label="Add a slide" title="Add a slide">+</button></li>
        </ol>
        {narrow ? null : <Grip width={rail} onWidth={(w) => { setRail(w); try { localStorage.setItem(RAIL_KEY, String(w)) } catch {} }} />}
        <div className="dz-work">
          {slide ? (<>
            <Stage><SlideView pictures={pictures} key={slide.id} slide={slide} n={i + 1} of={slides.length} theme={theme} picture={slide.ref ? pictures[slide.ref] : null} deck={title} edit={{ title: (v) => change(slide.id, { title: v }), body: (v) => change(slide.id, { body: v }), design: (d) => change(slide.id, { design: d }) }} /></Stage>
            <div className="dz-props">
              <div className="dz-row">
                <span className="dz-nav" role="group" aria-label="Slide">
                  <button type="button" className="dz-step dz-prev" aria-label="Previous slide" title="Previous slide (↑ or ←)" disabled={i === 0} onClick={() => step(-1)}>‹</button>
                  <span className="dz-n" aria-live="polite">{i + 1} / {slides.length}</span>
                  <button type="button" className="dz-step dz-next" aria-label="Next slide" title="Next slide (↓ or →)" disabled={i >= slides.length - 1} onClick={() => step(1)}>›</button>
                </span>
                <Pick cls="dz-layout" label="Layout" open={menu === "layout"} onOpen={(y) => setMenu(y ? "layout" : "")} value={slide.design && (!slide.layout || slide.layout === "auto") ? "free" : slide.layout ?? "auto"} onPick={(k) => change(slide.id, { layout: k as Slide["layout"] })} align="left" up
                  options={LAYOUTS.filter(([k]) => k !== "free" || slide.design).map(([k, name]) => ({ id: k, name, why: k === "auto" ? `Chosen by what's on the slide: now ${(LAYOUTS.find(([x]) => x === layoutOf({ ...slide, layout: undefined }, !!(slide.ref && pictures[slide.ref])))?.[1] ?? "").toLowerCase()}` : LAYOUT_WHY[k] ?? "" }))} />
                <span className="dz-gap" />
                {refs.length ? <label className="dz-pick">Picture <select aria-label="The slide's picture" value={slide.ref && pictures[slide.ref] ? slide.ref : ""} onChange={(e) => change(slide.id, { ref: e.target.value || undefined })}><option value="">None</option>{refs.map((r) => <option key={r.id} value={r.id}>{(r.title || r.id).slice(0, 48)}</option>)}</select></label> : null}
                <button type="button" className="dz-chip" onClick={copy}>Duplicate</button>
                <button type="button" className="dz-chip dz-remove" onClick={remove}>Remove</button>
              </div>
              <textarea key={slide.id} className="dz-notes" defaultValue={slide.notes} placeholder="Notes: what's said over this slide" aria-label="Speaker notes" onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== slide.notes) change(slide.id, { notes: v }) }} />
            </div>
          </>) : <p className="dz-none">No slides yet. <button type="button" className="dz-chip" onClick={add}>Add one</button></p>}
        </div>
      </div>
      {show && slide ? <Show onClose={() => setShow(false)} onStep={(d) => { const n = slides[Math.min(slides.length - 1, Math.max(0, i + d))]; if (n) setAt(n.id) }}><SlideView pictures={pictures} slide={slide} n={i + 1} of={slides.length} theme={theme} picture={slide.ref ? pictures[slide.ref] : null} deck={title} /></Show> : null}
    </div>
  )
}

const LAYOUT_WHY: Record<string, string> = {
  cover: "The deck's opening: its title, large", statement: "One line, and a line under it", bullets: "A title and up to four points",
  picture: "The words beside the slide's picture", metric: "One number, large, and what it means", quote: "Someone's words, and who said them", closing: "The ask, on the theme's colour", free: "Laid out by hand: words, shapes and pictures placed anywhere",
}
const RAIL_KEY = "dz-rail", RAIL = { min: 150, max: 440, base: 222 }
const railWidth = () => { try { const n = Number(localStorage.getItem(RAIL_KEY)); return n >= RAIL.min && n <= RAIL.max ? n : RAIL.base } catch { return RAIL.base } }

/** the rail's edge: dragged to size it, the arrow keys nudge it, a double click puts it back */
function Grip({ width, onWidth }: { width: number; onWidth(w: number): void }) {
  const from = useRef<{ x: number; w: number } | null>(null)
  const fit = (w: number) => Math.round(Math.min(RAIL.max, Math.max(RAIL.min, w)))
  return <div className="dz-grip" role="separator" aria-orientation="vertical" aria-label="Resize the slide list" aria-valuemin={RAIL.min} aria-valuemax={RAIL.max} aria-valuenow={width} tabIndex={0} title="Drag to resize; double click to reset"
    onPointerDown={(e) => { from.current = { x: e.clientX, w: width }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault() }}
    onPointerMove={(e) => { if (from.current) onWidth(fit(from.current.w + e.clientX - from.current.x)) }}
    onPointerUp={() => { from.current = null }} onPointerCancel={() => { from.current = null }}
    onDoubleClick={() => onWidth(RAIL.base)}
    onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); onWidth(fit(width + (e.key === "ArrowLeft" ? -16 : 16))) } else if (e.key === "Home") { e.preventDefault(); onWidth(RAIL.min) } else if (e.key === "End") { e.preventDefault(); onWidth(RAIL.max) } }} />
}

/** one choice from a list, as one control: what's chosen on its key, the choices (each with a line on what it is) in a
 *  list under it. Arrows move, Enter chooses, Escape puts it away. */
function Pick({ cls, label, value, options, open, onOpen, onPick, align, up }: { cls: string; label: string; value: string; options: { id: string; name: string; why?: string; mark?: React.ReactNode }[]; open: boolean; onOpen(y: boolean): void; onPick(id: string): void; align: "left" | "right"; up?: boolean }) {
  const now = options.find((x) => x.id === value) ?? options[0]
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) { setAt(Math.max(0, options.findIndex((x) => x.id === value))); list.current?.focus() } }, [open])
  const choose = (id: string) => { onPick(id); onOpen(false) }
  return (
    <div className={`dz-pick2 ${cls}`}>
      <button type="button" className="dz-pick-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${now?.name ?? ""}`} title={now?.why} onClick={() => onOpen(!open)}
        onKeyDown={(e) => { if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); e.stopPropagation(); onOpen(true) } }}>
        <small>{label}</small>{now?.mark}<b>{now?.name}</b><span className="dz-caret" aria-hidden="true">▾</span>
      </button>
      {open ? <div className={`dz-pop dz-list ${align}${up ? " up" : ""}`} role="listbox" aria-label={label} tabIndex={-1} ref={list}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); setAt((at + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length) }
          else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); if (options[at]) choose(options[at].id) }
        }}>
        {options.map((x, n) => <button key={x.id} type="button" role="option" data-v={x.id} aria-selected={x.id === value} className={n === at ? "at" : ""} onMouseEnter={() => setAt(n)} onClick={() => choose(x.id)}>{x.mark}<span><b>{x.name}</b>{x.why ? <small>{x.why}</small> : null}</span><i className="dz-tick" aria-hidden="true">{x.id === value ? "✓" : ""}</i></button>)}
      </div> : null}
    </div>
  )
}

/** the slide at the size its space allows */
function Stage({ children }: { children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const fit = () => { const r = el.current!.getBoundingClientRect(); setW(Math.max(240, Math.floor(Math.min(r.width, (r.height * 16) / 9)))) }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el.current!)
    return () => ro.disconnect()
  }, [])
  return <div className="dz-stage" ref={el}>{w ? <Scaled width={w} className="dz-canvas">{children}</Scaled> : null}</div>
}

/** the deck presented: the slide alone on the whole window (full screen where the browser allows it) */
function Show({ children, onClose, onStep }: { children: React.ReactNode; onClose(): void; onStep(d: number): void }) {
  const el = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const fit = () => setW(Math.floor(Math.min(window.innerWidth, (window.innerHeight * 16) / 9)))
    fit()
    window.addEventListener("resize", fit)
    el.current?.requestFullscreen?.().catch(() => {})
    const left = () => { if (!document.fullscreenElement) onClose() }
    document.addEventListener("fullscreenchange", left)
    return () => { window.removeEventListener("resize", fit); document.removeEventListener("fullscreenchange", left); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}) }
  }, [])
  return <div className="dz-show" ref={el} role="dialog" aria-label="Presenting" onClick={(e) => onStep(e.clientX < window.innerWidth / 3 ? -1 : 1)}>{w ? <Scaled width={w}>{children}</Scaled> : null}<button type="button" className="dz-show-x" aria-label="Stop presenting" onClick={(e) => { e.stopPropagation(); onClose() }}>×</button></div>
}

/** the designer's own chrome, on the dashboard's colours */
const CHROME_CSS = `
.dv { outline: none; }
.dv-face { border-radius: 10px; overflow: hidden; box-shadow: 0 0 0 1px color-mix(in srgb, currentColor 12%, transparent), 0 8px 28px -14px rgba(0,0,0,.35); cursor: default; }
.dv:focus-visible .dv-face { box-shadow: 0 0 0 2px currentColor; }
.dv-bar { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 12px; font-weight: 500; line-height: 1; }
.dv-step { width: 28px; height: 28px; border-radius: 99px; border: 1px solid color-mix(in srgb, currentColor 18%, transparent); background: none; color: inherit; font-size: 18px; line-height: 1; cursor: pointer; display: grid; place-items: center; padding: 0 0 3px; }
.dv-step:hover:not(:disabled) { background: color-mix(in srgb, currentColor 8%, transparent); }
.dv-step:disabled { opacity: .3; cursor: default; }
.dv-n { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; opacity: .7; }
.dz { position: absolute; inset: 0; z-index: 30; display: flex; flex-direction: column; background: var(--page, #f4f3ef); color: var(--ink, #141416); font-family: var(--sans, ui-sans-serif, system-ui, sans-serif); font-size: 13px; }
.dz button { font: inherit; color: inherit; cursor: pointer; }
.dz-top { all: unset; display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 14px; border-bottom: 1px solid var(--line, #e2e0da); box-sizing: border-box; flex: none; }
.dz-back { width: 32px; height: 32px; border: 0; border-radius: 9px; background: none; font-size: 17px; }
.dz-back:hover, .dz-chip:hover, .dz-btn:hover { background: color-mix(in srgb, var(--ink, #141416) 7%, transparent); }
.dz-title { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.dz-count { color: var(--ink-3, #77767c); white-space: nowrap; }
.dz-gap { flex: 1; }
.dz-pick2 { position: relative; }
.dz-pick-btn { display: flex; align-items: center; gap: 7px; height: 32px; padding: 0 10px 0 11px; border-radius: 9px; border: 1px solid var(--line, #d8d6cf); background: none; max-width: 260px; }
.dz-pick-btn:hover, .dz-pick-btn[aria-expanded="true"] { background: color-mix(in srgb, var(--ink, #141416) 7%, transparent); }
.dz-pick-btn small { color: var(--ink-3, #77767c); font-size: 12px; }
.dz-pick-btn b { font-weight: 550; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dz-caret { font-size: 10px; color: var(--ink-3, #77767c); }
.dz-sw { width: 16px; height: 16px; border-radius: 5px; border: 1px solid color-mix(in srgb, var(--ink, #141416) 22%, transparent); display: grid; place-items: center; flex: none; box-sizing: border-box; }
.dz-sw i { width: 6px; height: 6px; border-radius: 99px; }
.dz-list { position: absolute; top: calc(100% + 6px); z-index: 6; width: 300px; max-height: min(420px, 60vh); overflow-y: auto; padding: 6px; border-radius: 12px; background: var(--card, #fff); border: 1px solid var(--line, #e2e0da); box-shadow: 0 10px 34px rgba(20,20,22,.14); display: grid; gap: 2px; outline: none; }
.dz-list.right { right: 0; } .dz-list.left { left: 0; }
.dz-list.up { top: auto; bottom: calc(100% + 6px); }
.dz-list button { display: flex; align-items: flex-start; gap: 10px; text-align: left; padding: 8px 10px; border: 0; border-radius: 8px; background: none; }
.dz-list button.at { background: color-mix(in srgb, var(--ink, #141416) 7%, transparent); }
.dz-list button > span { display: grid; gap: 2px; flex: 1; min-width: 0; }
.dz-list b { font-weight: 550; }
.dz-list small { color: var(--ink-3, #77767c); font-size: 12px; line-height: 1.35; }
.dz-list .dz-sw { margin-top: 1px; }
.dz-tick { width: 12px; font-style: normal; font-size: 12px; flex: none; }
.dz-nav { display: flex; align-items: center; gap: 4px; margin-right: 4px; }
.dz-step { width: 28px; height: 28px; padding: 0 0 3px; border-radius: 99px; border: 1px solid var(--line, #d8d6cf); background: none; font-size: 18px !important; line-height: 1; display: grid; place-items: center; }
.dz-step:hover:not(:disabled) { background: color-mix(in srgb, var(--ink, #141416) 7%, transparent); }
.dz-step:disabled { opacity: .3; cursor: default; }
.dz-n { min-width: 50px; text-align: center; font-size: 12.5px; font-variant-numeric: tabular-nums; color: var(--ink-2, #44434a); }
.dz-layout .dz-pick-btn { height: 28px; border-radius: 99px; font-size: 12.5px; }
.dz-btn { height: 32px; padding: 0 13px; border-radius: 9px; border: 1px solid var(--line, #d8d6cf); background: none; font-weight: 550; }
.dz-btn:disabled { opacity: .45; cursor: default; }
.dz-export { background: var(--ink, #141416); color: var(--page, #fff) !important; border-color: transparent; }
.dz-export:hover { background: var(--ink, #141416); opacity: .88; }
.dz-out { position: relative; }
.dz-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 5; width: 290px; padding: 6px; border-radius: 12px; background: var(--card, #fff); border: 1px solid var(--line, #e2e0da); box-shadow: 0 10px 34px rgba(20,20,22,.14); display: grid; gap: 2px; }
.dz-menu button { display: grid; gap: 2px; text-align: left; padding: 9px 10px; border: 0; border-radius: 8px; background: none; }
.dz-menu button:hover { background: color-mix(in srgb, var(--ink, #141416) 6%, transparent); }
.dz-menu small { color: var(--ink-3, #77767c); }
.dz-busy { margin: 0; padding: 7px 16px; font-size: 12.5px; color: var(--ink-2, #44434a); border-bottom: 1px solid var(--line, #e2e0da); }
.dz-main { flex: 1; min-height: 0; display: flex; }
.dz-rail { all: unset; flex: none; width: 222px; overflow: hidden auto; scrollbar-width: none; padding: 16px 14px 40px 10px; box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; }
.dz-rail::-webkit-scrollbar { display: none; }
.dz-grip { flex: none; width: 9px; margin: 0 -4px; position: relative; z-index: 2; cursor: col-resize; touch-action: none; outline: none; }
.dz-grip::before { content: ""; position: absolute; top: 0; bottom: 0; left: 4px; width: 1px; background: var(--line, #e2e0da); transition: background .12s, box-shadow .12s; }
.dz-grip:hover::before, .dz-grip:active::before, .dz-grip:focus-visible::before { background: var(--ink-3, #77767c); box-shadow: 0 0 0 1px var(--ink-3, #77767c); }
.dz-thumb { list-style: none; }
.dz-thumb > button { display: flex; align-items: flex-start; gap: 8px; padding: 0; border: 0; background: none; width: 100%; text-align: left; outline: none; }
.dz-thumb > button:focus-visible .dk-scaled { outline: 2px solid var(--ink-3, #77767c); outline-offset: 2px; }
.dz-thumb i { width: 14px; padding-top: 2px; font-style: normal; font-size: 11px; color: var(--ink-3, #77767c); text-align: right; flex: none; }
.dz-thumb .dk-scaled { border-radius: 6px; outline: 1px solid var(--line, #d8d6cf); }
.dz-thumb.on .dk-scaled { outline: 2px solid var(--ink, #141416); outline-offset: 2px; }
.dz-thumb.drag { opacity: .4; }
.dz-add { margin-left: 22px; border: 1px dashed var(--ink-4, #b9b8bd) !important; border-radius: 6px; justify-content: center; align-items: center !important; font-size: 20px !important; color: var(--ink-3, #77767c) !important; }
.dz-work { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 22px 28px 18px; gap: 14px; }
.dz-stage { flex: 1; min-height: 0; display: grid; place-items: center; }
.dk-scaled { overflow: hidden; position: relative; flex: none; }
.dz-canvas { border-radius: 10px; box-shadow: 0 1px 0 rgba(20,20,22,.04), 0 12px 40px rgba(20,20,22,.10); }
.dz-props { flex: none; display: grid; gap: 10px; max-width: 1100px; width: 100%; margin: 0 auto; }
.dz-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.dz-chip { height: 28px; padding: 0 11px; border-radius: 99px; border: 1px solid var(--line, #d8d6cf); background: none; font-size: 12.5px; }
.dz-chip[aria-pressed="true"] { background: var(--ink, #141416); color: var(--page, #fff); border-color: transparent; }
.dz-pick { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-2, #44434a); }
.dz-pick select { font: inherit; height: 28px; max-width: 190px; border-radius: 8px; border: 1px solid var(--line, #d8d6cf); background: var(--card, #fff); color: inherit; }
.dz-notes { font: inherit; font-size: 13.5px; line-height: 1.5; height: 74px; resize: vertical; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line, #d8d6cf); background: var(--card, #fff); color: inherit; box-sizing: border-box; width: 100%; }
.dz-none { margin: auto; color: var(--ink-3, #77767c); }
.dz .dk-t:empty::before { content: attr(data-placeholder); opacity: .3; }
.dz .dk-edit { cursor: text; border-radius: 12px; outline-offset: 14px; }
.dz .dk-edit:hover, .dz .dk-t[contenteditable]:hover { outline: 3px dashed color-mix(in srgb, var(--ink) 22%, transparent); }
.dz .dk-t[contenteditable] { border-radius: 12px; outline-offset: 14px; cursor: text; }
.dz .dk-t[contenteditable]:focus { outline: 4px solid var(--accent); }
.dz .dk-edit[data-empty] { opacity: .35; }
.dk-b-write { display: block; width: 100%; min-height: 1.4em; font: inherit; color: inherit; letter-spacing: inherit; background: none; border: 0; outline: 4px solid var(--accent); outline-offset: 14px; border-radius: 12px; resize: none; padding: 0; overflow: hidden; }
.dz-show { position: fixed; inset: 0; z-index: 99; background: #0b0b0c; display: grid; place-items: center; cursor: pointer; }
.dz-show-x { position: absolute; top: 14px; right: 16px; width: 34px; height: 34px; border-radius: 99px; border: 0; background: rgba(255,255,255,.14); color: #fff !important; font-size: 20px !important; opacity: 0; transition: opacity .15s; }
.dz-show:hover .dz-show-x, .dz-show-x:focus-visible { opacity: 1; }
@media (max-width: 760px) { .dz-rail { border-right: 1px solid var(--line, #e2e0da); } .dz-work { padding: 12px; } .dz-count, .dz-pick-btn small { display: none; } .dz-list { width: min(300px, 86vw); } }
`
