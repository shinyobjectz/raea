// A pitch deck's look and its designed slides (12-02, Shane: "I asked it to design a deck to be on brand, then it
// didn't… I'd love to have a slide be fully custom by the agent if need be"). Shared, as plain functions with no
// imports, by the API (the Worker's voice-slides.ts imports this file and checks what the agent sends) and the deck designer's
// bundle (this folder draws, edits and exports it), so both read a look and a design the same way.
//
//   Look     the deck's colours, its two typefaces and its logo: set by the agent from the client's brand kit
//            (set_look), or picked in the designer. Carried as a theme id, "look~" + base64url(JSON), so a deck that
//            stores a theme name keeps working.
//   Design   a slide laid out by hand on its 1920 x 1080 canvas: a background (a colour, or a picture full-bleed under
//            a shade) and elements placed anywhere: text, a box, a picture, the logo, a line. A slide with a design
//            shows it (layout "free") until a layout is chosen for it.

export const CANVAS = { w: 1920, h: 1080 } as const
/** the look's colours an element can name instead of a hex, so a designed slide follows the deck when its look changes */
export const PAINTS = ["bg", "ink", "soft", "accent", "onAccent", "line"] as const
export type PaintName = (typeof PAINTS)[number]
export const EL_TYPES = ["text", "box", "image", "logo", "line"] as const
export type ElType = (typeof EL_TYPES)[number]

export interface Look {
  name: string
  bg: string
  ink: string
  soft: string
  accent: string
  onAccent: string
  line: string
  /** the typeface of titles and big type; "" the deck's default (Geist) */
  head: string
  /** the typeface of everything else */
  body: string
  /** the logo's address (https or data:image); "" none */
  logo: string
  /** the brand's other colours, for designed slides */
  colors: string[]
}

export interface El {
  type: ElType
  /** where it sits on the 1920 x 1080 canvas, in its pixels: its left, top, width and height */
  x: number
  y: number
  w: number
  h: number
  /** text: its words, Markdown (lines; "- " a point; **bold**, *italic*) */
  text?: string
  /** "head", "body" (the look's typefaces) or a typeface's name */
  font?: string
  /** text size in canvas pixels */
  size?: number
  weight?: number
  italic?: boolean
  upper?: boolean
  /** letter spacing, in em */
  tracking?: number
  /** line height, times the size */
  leading?: number
  align?: "left" | "center" | "right"
  valign?: "top" | "middle" | "bottom"
  /** a hex colour or one of the look's (PAINTS) */
  color?: string
  fill?: string
  stroke?: string
  strokeWidth?: number
  radius?: number
  /** 0-1 */
  opacity?: number
  /** degrees */
  rotate?: number
  /** image: a reference's id from the session, or an https address */
  src?: string
  fit?: "cover" | "contain"
}

export interface Design {
  /** the canvas's colour: a hex or one of the look's */
  bg?: string
  /** a picture under everything, full-bleed: a reference's id or an https address */
  picture?: string
  /** how dark a shade lies over that picture, 0-1 */
  shade?: number
  els: El[]
}

export const ELS_MAX = 40
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const num = (v: unknown, lo: number, hi: number, d?: number): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 100) / 100)) : d
}
const words = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const name = (v: unknown, max = 60) => words(v, max).replace(/[^\p{L}\p{N} &'.,-]+/gu, "").trim()
/** a hex (six digits, lower case; #abc is #aabbcc), or one of the look's colours; "" for neither */
export function paint(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : ""
  if ((PAINTS as readonly string[]).includes(s)) return s
  if (!HEX.test(s)) return ""
  const h = s.toLowerCase()
  return h.length === 4 ? `#${[...h.slice(1)].map((c) => c + c).join("")}` : h
}
const hex = (v: unknown) => { const p = paint(v); return p.startsWith("#") ? p.slice(0, 7) : "" }
/** an address a picture can come from: https, or a picture written into the page */
export function picAddress(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : ""
  if (/^https:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 2000) return s
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(s) && s.length <= 150_000) return s
  return ""
}
/** a picture an element names: a reference's id, or an address */
const source = (v: unknown) => { const s = typeof v === "string" ? v.trim() : ""; return picAddress(s) || (/^[\w-]{1,80}$/.test(s) ? s : "") }

/** one element from a model's arguments, kept to its shape; null when it can't be drawn */
export function elOf(v: unknown): El | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const type = (EL_TYPES as readonly string[]).includes(o.type as string) ? (o.type as ElType) : o.text ? "text" : o.src ? "image" : null
  if (!type) return null
  const x = num(o.x, -1920, 3840, 0)!, y = num(o.y, -1080, 2160, 0)!
  const w = num(o.w ?? o.width, 1, 3840, type === "line" ? 400 : 600)!, h = num(o.h ?? o.height, type === "line" ? 0 : 1, 2160, type === "line" ? 0 : 200)!
  const el: El = { type, x, y, w, h }
  if (type === "text") {
    el.text = words(o.text, 1200)
    if (!el.text.trim()) return null
    const f = typeof o.font === "string" ? o.font.trim() : ""
    if (f) el.font = f === "head" || f === "heading" ? "head" : f === "body" ? "body" : name(f)
    const size = num(o.size, 10, 480); if (size) el.size = size
    const weight = num(o.weight, 100, 900); if (weight) el.weight = Math.round(weight / 100) * 100
    if (o.italic === true) el.italic = true
    if (o.upper === true || o.uppercase === true) el.upper = true
    const tr = num(o.tracking, -0.2, 1); if (tr !== undefined) el.tracking = tr
    const ld = num(o.leading, 0.7, 3); if (ld) el.leading = ld
    if (["left", "center", "right"].includes(o.align as string)) el.align = o.align as El["align"]
    if (["top", "middle", "bottom"].includes(o.valign as string)) el.valign = o.valign as El["valign"]
  }
  if (type === "image") { const s = source(o.src); if (!s) return null; el.src = s; if (o.fit === "contain") el.fit = "contain" }
  if (type === "logo" && o.fit === "cover") el.fit = "cover"
  const color = paint(o.color); if (color) el.color = color
  const fill = paint(o.fill); if (fill) el.fill = fill
  const stroke = paint(o.stroke); if (stroke) el.stroke = stroke
  const sw = num(o.strokeWidth ?? o.stroke_width, 0, 80); if (sw !== undefined && (stroke || type === "line")) el.strokeWidth = sw
  const r = num(o.radius, 0, 1080); if (r) el.radius = r
  const op = num(o.opacity, 0, 1); if (op !== undefined && op < 1) el.opacity = op
  const rot = num(o.rotate, -360, 360); if (rot) el.rotate = rot
  return el
}

/** a slide's design, kept to its shape; null when there's nothing to draw */
export function designOf(v: unknown): Design | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const els = (Array.isArray(o.els ?? o.elements) ? ((o.els ?? o.elements) as unknown[]) : []).slice(0, ELS_MAX).flatMap((e) => elOf(e) ?? [])
  const d: Design = { els }
  const bg = paint(o.bg ?? o.background); if (bg) d.bg = bg
  const pic = source(o.picture); if (pic) d.picture = pic
  const sh = num(o.shade, 0, 0.95); if (sh && pic) d.shade = sh
  return els.length || d.picture || d.bg ? d : null
}

/* ---------- the look ---------- */
const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
const mix = (a: string, b: string, t: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("")}`
/** the text that reads on a colour */
export const inkOn = (bg: string) => (lum(bg) > 0.45 ? "#111113" : "#ffffff")

/** a look from a model's (or a saved deck's) arguments: the background, the ink and the accent are needed, the rest
 *  is made from them when not given; null without them */
export function lookOf(v: unknown): Look | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const bg = hex(o.bg ?? o.background), accent = hex(o.accent)
  if (!bg || !accent) return null
  const ink = hex(o.ink ?? o.text) || inkOn(bg)
  return {
    name: name(o.name, 60) || "Custom",
    bg, ink, accent,
    soft: hex(o.soft) || mix(ink, bg, 0.38),
    onAccent: hex(o.onAccent ?? o.on_accent) || inkOn(accent),
    line: hex(o.line) || mix(bg, ink, 0.12),
    head: name(o.head ?? o.heading_font),
    body: name(o.body ?? o.body_font),
    logo: picAddress(o.logo),
    colors: [...new Set((Array.isArray(o.colors) ? o.colors : []).map(hex).filter(Boolean))].slice(0, 8),
  }
}
const b64 = (s: string) => {
  const u = new TextEncoder().encode(s)
  let bin = ""
  for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))
/** a look as the theme id a deck keeps */
export const lookId = (l: Look) => `look~${b64(JSON.stringify(l))}`
/** the look a theme id carries; null for a named theme or one that doesn't read */
export function lookFromId(id: unknown): Look | null {
  if (typeof id !== "string" || !id.startsWith("look~") || id.length > 600_000) return null
  try { return lookOf(JSON.parse(unb64(id.slice(5)))) } catch { return null }
}
/** a look in a line or two, as the agent reads it */
export function lookText(l: Look | null, named?: string | null): string {
  if (!l) return `The deck's look: ${named ? `"${named}", one of the built-in themes` : "the default (Paper: warm paper, near-black ink, one orange)"}. Set its own with set_look.`
  return `The deck's look, "${l.name}": background ${l.bg}, ink ${l.ink}, soft ${l.soft}, accent ${l.accent}${l.colors.length ? `, more colours ${l.colors.join(" ")}` : ""}; titles in ${l.head || "Geist"}, text in ${l.body || "Geist"}; ${l.logo ? "with the logo" : "no logo"}.`
}

/** a design in a line, with its words, as the agent reads the deck */
export function designText(d: Design): string {
  const said = d.els.filter((e) => e.type === "text").map((e) => (e.text ?? "").replace(/\s+/g, " ").slice(0, 80))
  return `designed: ${d.els.length} element${d.els.length === 1 ? "" : "s"}${d.picture ? ", a picture full-bleed" : ""}${said.length ? `; its words: ${said.map((s) => `"${s}"`).join(", ")}` : ""}`
}

/** how tall an element's words will likely set at its size and width, in canvas px: a rough measure (an average
 *  glyph is about half the size wide), so the agent hears when a box is too small for what's in it */
export function textHeight(e: El): number {
  const size = e.size ?? 48, lead = e.leading ?? (size >= 96 ? 1.04 : size >= 60 ? 1.15 : 1.35)
  const perLine = Math.max(1, Math.floor(e.w / (size * (e.upper ? 0.62 : 0.5) * (1 + (e.tracking ?? 0)))))
  const lines = (e.text ?? "").split("\n").filter((l) => l.trim()).reduce((n, l) => n + Math.max(1, Math.ceil(l.replace(/^[-*]\s+|\*\*?/g, "").length / perLine)), 0)
  return Math.round(lines * size * lead + (e.fill ? size * 0.9 : 0))
}
/** the elements whose words likely don't fit their box, as the agent is told */
export function tightText(d: Design): string {
  const tight = d.els.flatMap((e, i) => (e.type === "text" && textHeight(e) > e.h * 1.08 ? [`element ${i + 1} ("${(e.text ?? "").slice(0, 30)}") needs about ${textHeight(e)} px of height at size ${e.size ?? 48} and has ${e.h}`] : []))
  return tight.length ? ` Too small for their words, so they'll be shrunk to fit: ${tight.join("; ")}. Make those boxes taller (moving what's under them) or the type smaller.` : ""
}
