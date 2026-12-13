// A deck's slides as React, each on a fixed 1920 x 1080 canvas (scaled to wherever it's shown: the designer's stage, its
// rail, the presenter, the exported page). A slide is what Ideate's agent and the brief's Slides block hold
// ({ id, kind, title, body, notes, ref?, layout? }); how it's laid out comes from `layout`, or from what the slide does
// in the pitch (`kind`) and what's on it when no layout was chosen. The look is a theme: a handful of colours, two
// typefaces and a logo (a brand's, set by the agent or picked here). A slide can also be laid out by hand (`design`:
// elements placed anywhere on the canvas, design.ts), shown while it has no layout or "free".
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { designOf, lookFromId, lookId, lookOf, type Design, type El, type Look } from "./design"

export type Slide = { id: string; kind?: string; title: string; body: string; notes: string; ref?: string; layout?: string; design?: Design }
export const LAYOUTS = [["auto", "Auto"], ["cover", "Cover"], ["statement", "Statement"], ["bullets", "Points"], ["split", "Picture"], ["metric", "Number"], ["quote", "Quote"], ["closing", "Closing"], ["free", "Designed"]] as const
export type Layout = Exclude<(typeof LAYOUTS)[number][0], "auto">

/** a deck's look. `why` says where it came from: every theme is named for what it is or whose it is */
export type Theme = { id: string; name: string; why: string; bg: string; ink: string; soft: string; accent: string; onAccent: string; line: string; head?: string; body?: string; logo?: string; colors?: string[] }
export const THEMES: Theme[] = [
  { id: "paper", name: "Paper", why: "raea's own: warm paper and one orange. The default", bg: "#f7f5f0", ink: "#141416", soft: "#6f6e75", accent: "#f0612e", onAccent: "#ffffff", line: "#dedbd3" },
  { id: "ink", name: "Ink", why: "The same deck on black, for a dark room or a big screen", bg: "#121214", ink: "#f4f2ed", soft: "#9a99a1", accent: "#f0612e", onAccent: "#ffffff", line: "#2c2c31" },
  { id: "mono", name: "Mono", why: "Black on white and no colour, for a deck that gets printed", bg: "#ffffff", ink: "#0b0b0c", soft: "#707075", accent: "#0b0b0c", onAccent: "#ffffff", line: "#e4e4e6" },
]

/* A brand's themes are made from its colours and carried whole in their id (brand~<name>~<accent>~<light|dark>), so a
   deck keeps its look wherever it's opened, exported or saved, with nothing else to look up. */
const hex = (c: string) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim()); if (!m) return null; const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1]; return h.toLowerCase() }
const rgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const sat = (h: string) => { const [r, g, b] = rgb(h); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0 }
const mix = (a: string, b: string, t: number) => rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("")
function brandTheme(name: string, accent: string, mode: "light" | "dark"): Theme {
  const onAccent = lum(accent) > 0.45 ? "#111113" : "#ffffff"
  const id = `brand~${encodeURIComponent(name)}~${accent}~${mode}`
  return mode === "light"
    ? { id, name, why: `Made from ${name}'s brand: its #${accent} on a paper tinted with it`, bg: `#${mix("f8f7f4", accent, 0.035)}`, ink: "#141416", soft: "#6c6b72", accent: `#${accent}`, onAccent, line: `#${mix("dedbd3", accent, 0.06)}` }
    : { id, name: `${name}, dark`, why: `Made from ${name}'s brand: its #${accent} on a black tinted with it`, bg: `#${mix("111113", accent, 0.06)}`, ink: "#f4f2ed", soft: "#9d9ca4", accent: `#${accent}`, onAccent, line: `#${mix("2b2b30", accent, 0.1)}` }
}
/** the themes a brand's colours make: light and dark on its strongest colour (none when it has no colour to use) */
export function brandThemes(name: string, colors: string[], fonts: string[] = [], logo = ""): Theme[] {
  const list = colors.map(hex).filter((c): c is string => !!c)
  // the colours that carry the brand: saturated ones. On paper, the strongest that reads against it; on black, the
  // strongest that reads against that (a navy and a yellow give a navy deck on paper and a yellow one on black)
  const strong = list.filter((c) => sat(c) >= 0.15 && lum(c) > 0.015 && lum(c) < 0.9).sort((a, b) => sat(b) - sat(a))
  const n = name.trim().slice(0, 40)
  if (!n || !strong.length) return []
  // with the brand's typefaces and logo: a look, carried whole in its id like any other
  const own = (t: Theme): Theme => {
    if (!fonts.length && !logo) return t
    const l = lookOf({ name: t.name, bg: t.bg, ink: t.ink, soft: t.soft, accent: t.accent, onAccent: t.onAccent, line: t.line, head: fonts[0] ?? "", body: fonts[1] ?? fonts[0] ?? "", logo, colors: list.map((c) => `#${c}`) })
    return l ? { ...t, ...l, id: lookId(l), why: `${t.why}${fonts.length ? `, set in ${fonts[0]}` : ""}${logo ? ", with its logo" : ""}` } : t
  }
  return [own(brandTheme(n, strong.find((c) => lum(c) < 0.55) ?? strong[0], "light")), own(brandTheme(n, strong.find((c) => lum(c) > 0.12) ?? strong[0], "dark"))]
}
/** a look as a theme */
export const lookTheme = (l: Look, id = lookId(l)): Theme => ({ id, why: `${l.name}'s look${l.head ? `, set in ${l.head}` : ""}${l.logo ? ", with its logo" : ""}`, ...l, name: l.name })
export function themeOf(id?: string | null): Theme {
  const l = lookFromId(id)
  if (l) return lookTheme(l, id!)
  const m = /^brand~([^~]+)~([0-9a-f]{6})~(light|dark)$/.exec(id ?? "")
  if (m) { try { return brandTheme(decodeURIComponent(m[1]), m[2], m[3] as "light" | "dark") } catch {} }
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

/** what's on a slide, read from its Markdown: bullets (lines led by - or *), and the lines that aren't */
export function parts(body: string) {
  const lines = String(body ?? "").split("\n").map((l) => l.trim()).filter(Boolean)
  const bullets = lines.filter((l) => /^([-*•]|\d+[.)])\s+/.test(l)).map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, ""))
  const text = lines.filter((l) => !/^([-*•]|\d+[.)])\s+/.test(l)).map((l) => l.replace(/^#+\s*/, "").replace(/^>\s*/, ""))
  return { bullets, text }
}
/** a number that leads a line ("38% of players…", "$1.2M to make it"): the number, and the rest */
export function leadNumber(s: string): [string, string] | null {
  const m = /^\**([$€£]?\d[\d.,]*\s?(?:%|x|k|m|bn|b)?\+?)\**[\s:,-]+(.*)$/i.exec(s.trim())
  return m && m[1].length <= 9 ? [m[1].trim(), m[2].trim()] : null
}
/** the layout a slide takes when none was chosen */
export function layoutOf(s: Slide, hasPicture: boolean): Layout {
  if (s.design && (!s.layout || s.layout === "free" || s.layout === "auto")) return "free"
  if (s.layout === "free") return layoutOf({ ...s, layout: undefined }, hasPicture)
  if (s.layout && s.layout !== "auto" && s.layout !== "free" && LAYOUTS.some(([k]) => k === s.layout)) return s.layout as Layout
  const { bullets, text } = parts(s.body)
  if (s.kind === "title") return "cover"
  if (s.kind === "ask") return "closing"
  if (hasPicture) return "split"
  if ((s.kind === "proof" || s.kind === "budget") && (leadNumber(text[0] ?? "") || leadNumber(s.title))) return "metric"
  if (/^>/.test(s.body.trim()) || /^[“"].+[”"]$/.test(s.title.trim())) return "quote"
  if (bullets.length >= 2) return "bullets"
  return "statement"
}

/** **bold** and *italic* in a line */
export function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean).map((p, i) => (p.startsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith("*") && p.length > 2 ? <em key={i}>{p.slice(1, -1)}</em> : p))
}

export type SlideProps = {
  slide: Slide
  n: number
  of: number
  theme: Theme
  /** the slide's picture, when its reference has one */
  picture?: string | null
  deck?: string
  /** every picture the deck can show, by reference id (a designed slide's images name them) */
  pictures?: Record<string, string>
  /** the designer's stage: the title and what's on it take typing in place; a designed slide's words too */
  edit?: { title(v: string): void; body(v: string): void; design?(d: Design): void }
}

/** one slide on its 1920 x 1080 canvas */
export function SlideView({ slide, n, of, theme, picture, deck, edit, pictures }: SlideProps) {
  const layout = layoutOf(slide, !!picture)
  useFonts(theme, slide.design)
  if (layout === "free" && slide.design) return <DesignView slide={slide} design={slide.design} theme={theme} pictures={pictures ?? {}} edit={edit} />
  const { bullets, text } = parts(slide.body)
  const accented = layout === "closing"
  const vars = { "--bg": accented ? theme.accent : theme.bg, "--ink": accented ? theme.onAccent : theme.ink, "--soft": accented ? theme.onAccent : theme.soft, "--accent": accented ? theme.onAccent : theme.accent, "--line": theme.line, ...faceVars(theme) } as CSSProperties
  const title = edit
    ? <h1 className="dk-t" contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false} data-placeholder="Slide title" onBlur={(e) => edit.title(e.currentTarget.textContent?.trim() ?? "")} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur() } }}>{slide.title}</h1>
    : <h1 className="dk-t">{slide.title}</h1>
  // what's on it, as it shows; in the designer a tap turns it into its Markdown to type in
  const body = (shown: ReactNode) => edit
    ? <div className="dk-b dk-edit" tabIndex={0} role="textbox" aria-label="What's on the slide" data-empty={slide.body.trim() ? undefined : "1"} onClick={(e) => write(e.currentTarget, slide.body, edit.body)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); write(e.currentTarget, slide.body, edit.body) } }}>{slide.body.trim() ? shown : <p>What's on it</p>}</div>
    : <div className="dk-b">{shown}</div>
  const lines = <>{text.map((l, i) => <p key={`t${i}`}>{inline(l)}</p>)}{bullets.length ? <ul>{bullets.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul> : null}</>
  const num = layout === "metric" ? (leadNumber(text[0] ?? "") ?? leadNumber(slide.title)) : null
  return (
    <section className={`dk-slide dk-${layout}`} style={vars} data-layout={layout} data-id={slide.id}>
      {layout === "split" && picture ? <div className="dk-pic"><img src={picture} alt="" referrerPolicy="no-referrer" draggable={false} /></div> : null}
      <div className="dk-in">
        {layout === "metric" && num ? (<><div className="dk-num">{num[0]}</div>{title}{body(<><p>{inline(leadNumber(text[0] ?? "") ? num[1] : text[0] ?? "")}</p>{text.slice(1).map((l, i) => <p key={i}>{inline(l)}</p>)}</>)}</>)
          : layout === "quote" ? (<><div className="dk-mark" aria-hidden="true">“</div>{title}{body(lines)}</>)
          : (<>{title}{body(lines)}</>)}
      </div>
      {theme.logo && (layout === "cover" || layout === "closing") ? <img className="dk-logo" src={theme.logo} alt="" referrerPolicy="no-referrer" draggable={false} /> : null}
      <footer className="dk-foot">{theme.logo && layout !== "cover" && layout !== "closing" ? <img className="dk-flogo" src={theme.logo} alt="" referrerPolicy="no-referrer" draggable={false} /> : <span>{deck ?? ""}</span>}<span>{n} / {of}</span></footer>
    </section>
  )
}

/* ---------- typefaces ---------- */
/** faces every machine has, or the page brings (Geist): never asked of Google Fonts */
const OWN_FACES = /^(geist|geist mono|inter|helvetica|helvetica neue|arial|georgia|times|times new roman|sf pro|sf pro display|sf pro text|new york|system-ui|menlo|courier|courier new|verdana|tahoma|trebuchet ms|palatino|garamond|futura|avenir|avenir next|gill sans|optima|didot|baskerville|iowan old style|bodoni 72|american typewriter|copperplate|hoefler text|impact|charter|rockwell)$/i
const quoted = (f: string) => `"${f.replace(/["\\]/g, "")}"`
/** a face's CSS stack: it, then the deck's own */
export const faceStack = (f?: string, then = `"Geist", "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`) => (f ? `${quoted(f)}, ${then}` : then)
const faceVars = (theme: Theme) => ({ "--dk-body": faceStack(theme.body), "--dk-head": faceStack(theme.head, faceStack(theme.body)) })
/** the faces a slide uses, by name */
export function facesOf(theme: Theme, d?: Design): string[] {
  const named = (d?.els ?? []).map((e) => e.font).filter((f): f is string => !!f && f !== "head" && f !== "body")
  return [...new Set([theme.head, theme.body, ...named].filter((f): f is string => !!f && !OWN_FACES.test(f.trim())))]
}
/** Google Fonts' stylesheet for each face (one each: a face it doesn't have fails alone, and shows where it's installed) */
export const fontHrefs = (faces: string[]) => faces.map((f) => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g, "+")}:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,700&display=swap`)
function useFonts(theme: Theme, d?: Design) {
  const faces = facesOf(theme, d).join("|")
  useEffect(() => {
    for (const href of fontHrefs(faces ? faces.split("|") : [])) {
      if ([...document.querySelectorAll<HTMLLinkElement>("link[data-dk-font]")].some((l) => l.href === href)) continue
      const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href })
      l.dataset.dkFont = ""
      document.head.append(l)
    }
  }, [faces])
}

/* ---------- a slide laid out by hand ---------- */
/** a colour an element names: one of the look's, or its own hex */
export function paintOf(p: string | undefined, theme: Theme, d: string): string {
  const v = p || d
  return v === "bg" || v === "ink" || v === "soft" || v === "accent" || v === "onAccent" || v === "line" ? theme[v] : v
}
/** the face an element names, as a CSS stack */
export const elFace = (e: El) => (e.font === "head" ? "var(--dk-head)" : !e.font || e.font === "body" ? "var(--dk-body)" : faceStack(e.font, "var(--dk-body)"))
/** a picture an element names: a reference's, or its own address */
export const picOf = (src: string | undefined, pictures: Record<string, string>) => (!src ? null : pictures[src] ?? (/^(https:|data:image\/)/.test(src) ? src : null))

function DesignView({ slide, design: raw, theme, pictures, edit }: { slide: Slide; design: Design; theme: Theme; pictures: Record<string, string>; edit?: SlideProps["edit"] }) {
  const d = designOf(raw) ?? { els: [] }
  const vars = { "--bg": paintOf(d.bg, theme, "bg"), "--ink": theme.ink, "--soft": theme.soft, "--accent": theme.accent, "--line": theme.line, ...faceVars(theme) } as CSSProperties
  const full = picOf(d.picture, pictures)
  const put = (i: number, patch: Partial<El>) => edit?.design?.({ ...d, els: d.els.map((e, j) => (j === i ? { ...e, ...patch } : e)) })
  return (
    <section className="dk-slide dk-free" style={vars} data-layout="free" data-id={slide.id}>
      {full ? <img className="dk-full" src={full} alt="" referrerPolicy="no-referrer" draggable={false} /> : null}
      {full && d.shade ? <div className="dk-shade" style={{ opacity: d.shade }} /> : null}
      {d.els.map((e, i) => <ElView key={i} e={e} theme={theme} pictures={pictures} edit={edit?.design ? (v) => put(i, { text: v }) : undefined} />)}
    </section>
  )
}

function ElView({ e, theme, pictures, edit }: { e: El; theme: Theme; pictures: Record<string, string>; edit?: (text: string) => void }) {
  const box: CSSProperties = { left: e.x, top: e.y, width: e.w, height: e.type === "line" ? Math.max(e.h, 1) : e.h, ...(e.opacity !== undefined ? { opacity: e.opacity } : {}), ...(e.rotate ? { transform: `rotate(${e.rotate}deg)` } : {}), ...(e.radius ? { borderRadius: e.radius } : {}) }
  const edge = e.stroke ? { border: `${e.strokeWidth ?? 2}px solid ${paintOf(e.stroke, theme, "line")}` } : {}
  if (e.type === "box") return <div className="dk-el dk-box" style={{ ...box, ...edge, background: paintOf(e.fill, theme, "accent") }} />
  if (e.type === "line") {
    const c = paintOf(e.color ?? e.stroke, theme, "line"), sw = e.strokeWidth ?? 3
    return <svg className="dk-el" style={{ ...box, overflow: "visible" }} viewBox={`0 0 ${e.w} ${Math.max(e.h, 1)}`} preserveAspectRatio="none"><line x1={0} y1={e.h ? 0 : 0.5} x2={e.w} y2={e.h || 0.5} stroke={c} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
  }
  if (e.type === "image" || e.type === "logo") {
    const src = e.type === "logo" ? theme.logo || null : picOf(e.src, pictures)
    if (!src) return e.type === "image" ? <div className="dk-el dk-box" style={{ ...box, background: theme.line }} /> : null
    return <img className="dk-el" src={src} alt="" referrerPolicy="no-referrer" draggable={false} style={{ ...box, ...edge, objectFit: e.fit ?? (e.type === "logo" ? "contain" : "cover"), objectPosition: e.type === "logo" ? "left center" : "center" }} />
  }
  const size = e.size ?? 48
  const { bullets, text } = parts(e.text ?? "")
  const words = <>{text.map((l, i) => <p key={`t${i}`}>{inline(l)}</p>)}{bullets.length ? <ul>{bullets.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul> : null}</>
  const style: CSSProperties = {
    ...box, ...edge,
    justifyContent: e.valign === "middle" ? "center" : e.valign === "bottom" ? "flex-end" : "flex-start",
    textAlign: e.align ?? "left", color: paintOf(e.color, theme, "ink"), fontFamily: elFace(e), fontSize: size,
    fontWeight: e.weight ?? (e.font === "head" ? 650 : 400), fontStyle: e.italic ? "italic" : "normal", textTransform: e.upper ? "uppercase" : "none",
    letterSpacing: `${e.tracking ?? (size >= 96 ? -0.035 : size >= 60 ? -0.02 : 0)}em`, lineHeight: e.leading ?? (size >= 96 ? 1.04 : size >= 60 ? 1.15 : 1.35),
    ...(e.fill ? { background: paintOf(e.fill, theme, "bg"), padding: "0.45em 0.6em" } : {}),
    ["--dot" as string]: paintOf(undefined, theme, "accent"),
  }
  // words never spill out of their box onto what's next to it: set smaller until they fit (as PowerPoint's shrink does)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.fontSize = `${size}px`
    for (let s = size, i = 0; i < 40 && s > 14 && (el.scrollHeight > e.h + 2 || el.scrollWidth > e.w + 2); i++) { s = Math.max(14, Math.floor(s * 0.94)); el.style.fontSize = `${s}px` }
  }, [e.text, size, e.w, e.h, e.font, e.leading])
  return edit
    ? <div ref={ref} className="dk-el dk-text dk-edit" style={style} tabIndex={0} role="textbox" aria-label="Words on the slide" onClick={(ev) => write(ev.currentTarget, e.text ?? "", edit)} onKeyDown={(ev) => { if (ev.key === "Enter" && ev.target === ev.currentTarget) { ev.preventDefault(); write(ev.currentTarget, e.text ?? "", edit) } }}>{words}</div>
    : <div ref={ref} className="dk-el dk-text" style={style}>{words}</div>
}

/** the body, swapped for its Markdown while it's typed in */
function write(el: HTMLElement, value: string, done: (v: string) => void) {
  if (el.querySelector("textarea")) return
  const t = document.createElement("textarea")
  t.className = "dk-b-write"
  t.value = value
  t.placeholder = "A line, or up to three short points (start a point with -)"
  t.setAttribute("aria-label", "What's on the slide, as Markdown")
  const was = [...el.childNodes]
  el.replaceChildren(t)
  const fit = () => { t.style.height = "0"; t.style.height = `${t.scrollHeight}px` }
  fit()
  t.focus()
  t.oninput = fit
  t.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); t.value = value; t.blur() } }
  t.onblur = () => { const v = t.value.trim(); el.replaceChildren(...was); if (v !== value.trim()) done(v) }
}

/** a slide at a width: its canvas scaled to fit */
export function Scaled({ width, children, className }: { width: number; children: ReactNode; className?: string }) {
  const k = width / 1920
  return <div className={`dk-scaled ${className ?? ""}`} style={{ width, height: Math.round(1080 * k) }}><div style={{ width: 1920, height: 1080, transform: `scale(${k})`, transformOrigin: "0 0" }}>{children}</div></div>
}

/** the slides' own stylesheet: all of it sized for the 1920 x 1080 canvas, coloured by the theme's variables */
export const SLIDE_CSS = `
.dk-slide { position: relative; width: 1920px; height: 1080px; box-sizing: border-box; overflow: hidden; display: flex; background: var(--bg); color: var(--ink); font-family: var(--dk-body, "Geist", "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif); -webkit-font-smoothing: antialiased; }
.dk-slide * { box-sizing: border-box; }
.dk-in { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 44px; padding: 130px 150px 150px; }
.dk-t { margin: 0; font-size: 104px; line-height: 1.04; letter-spacing: -0.035em; font-weight: 650; text-wrap: balance; outline: none; }
.dk-b { font-size: 46px; line-height: 1.34; color: var(--soft); max-width: 1320px; letter-spacing: -0.01em; }
.dk-b p { margin: 0 0 22px; text-wrap: pretty; } .dk-b p:last-child { margin-bottom: 0; }
.dk-b b { color: var(--ink); font-weight: 600; }
.dk-b ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 26px; }
.dk-b li { position: relative; padding-left: 52px; }
.dk-b li::before { content: ""; position: absolute; left: 4px; top: .52em; width: 18px; height: 18px; border-radius: 99px; background: var(--accent); }
.dk-foot { position: absolute; left: 150px; right: 150px; bottom: 64px; display: flex; justify-content: space-between; font-size: 24px; color: var(--soft); opacity: .7; letter-spacing: 0; }
.dk-cover .dk-in { justify-content: flex-end; padding-bottom: 190px; gap: 40px; }
.dk-cover .dk-t { font-size: 168px; letter-spacing: -0.045em; max-width: 1500px; }
.dk-cover .dk-b { font-size: 50px; }
.dk-cover .dk-in::before { content: ""; width: 120px; height: 14px; border-radius: 99px; background: var(--accent); margin-bottom: 12px; }
.dk-statement .dk-t { font-size: 124px; max-width: 1500px; }
.dk-bullets .dk-in { justify-content: flex-start; padding-top: 150px; gap: 70px; }
.dk-bullets .dk-t { font-size: 84px; max-width: 1400px; }
.dk-bullets .dk-b { font-size: 50px; color: var(--ink); }
.dk-bullets .dk-b li { padding-bottom: 26px; border-bottom: 2px solid var(--line); } .dk-bullets .dk-b li:last-child { border-bottom: 0; }
.dk-split .dk-in { flex: 0 0 54%; padding-right: 90px; }
.dk-split .dk-t { font-size: 84px; }
.dk-split .dk-b { font-size: 40px; }
.dk-split .dk-foot { right: 46%; padding-right: 90px; }
.dk-pic { order: 2; flex: 1; min-width: 0; margin: 56px 56px 56px 0; border-radius: 28px; overflow: hidden; background: var(--line); }
.dk-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.dk-metric .dk-in { gap: 26px; }
.dk-num { font-size: 330px; line-height: .92; letter-spacing: -0.06em; font-weight: 700; color: var(--accent); margin-bottom: 20px; }
.dk-metric .dk-t { font-size: 76px; max-width: 1300px; }
.dk-quote .dk-in { gap: 30px; }
.dk-mark { font-size: 300px; line-height: .6; height: 150px; color: var(--accent); font-weight: 700; }
.dk-quote .dk-t { font-size: 96px; font-weight: 550; letter-spacing: -0.03em; max-width: 1500px; }
.dk-closing .dk-in { align-items: flex-start; }
.dk-closing .dk-t { font-size: 150px; letter-spacing: -0.045em; max-width: 1500px; }
.dk-closing .dk-b { font-size: 50px; opacity: .92; } .dk-closing .dk-b b { color: var(--ink); }
.dk-closing .dk-b li::before { background: var(--ink); }
.dk-t, .dk-num, .dk-mark { font-family: var(--dk-head, inherit); }
.dk-logo { position: absolute; left: 150px; top: 110px; height: 84px; max-width: 520px; object-fit: contain; object-position: left center; }
.dk-flogo { height: 38px; max-width: 260px; object-fit: contain; object-position: left center; }
.dk-free { display: block; }
.dk-full { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.dk-shade { position: absolute; inset: 0; background: #000; }
.dk-el { position: absolute; display: block; margin: 0; }
.dk-text { display: flex; flex-direction: column; overflow: visible; text-wrap: balance; }
.dk-text p { margin: 0 0 .45em; } .dk-text p:last-child { margin-bottom: 0; }
.dk-text ul { margin: 0; padding: 0; list-style: none; display: grid; gap: .5em; }
.dk-text li { position: relative; padding-left: 1.1em; }
.dk-text li::before { content: ""; position: absolute; left: 0; top: .5em; width: .38em; height: .38em; border-radius: 99px; background: var(--dot, currentColor); }
`
