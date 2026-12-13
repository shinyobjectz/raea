// raea's own 3D emoji (Shane 11-15: "put in the new emoji 3D emoji work as our emojis to replace icons and stuff"): a
// mark's emoji drawn from a sprite atlas of its 3D splat (Noto Emoji's 3D picture through Idol; public/emoji3d/LICENSE),
// turned toward the pointer. Each atlas is 9 x 5 cells of 128 px: across, the turn from -45 to 45 degrees (column 0 has
// the face toward the screen's right); down, the tilt from 25 degrees from above to 25 from below (row 0 looks down,
// row 4 up). Turned no further than that, its unseen back never shows ([[emoji3d-noto-idol]]: about 25 up and down).
// An emoji with no atlas yet is the font's glyph, as before.
//
// One pointer listener for every 3D emoji on the page, a frame at most per move: each moves its own picture to the
// cell facing the pointer, without a React render. Reduced motion keeps them facing front.
//
// Where they come from: the emoji pipeline's library (media.raea.io/emoji3d/v1/, through the host, which keeps each on
// this computer: host/emoji3d.ts), its index read once a page load; the four bundled in public/emoji3d until the index is
// there (offline, a first run). A mark "tinted to its colour" wears the pipeline's tint in the app's hue N
// (tint/a<N>/<code>.webp: the body takes the colour, eyes and whites stay), where the index says it has them.
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { engine } from "@/compositions/live"
import { hostUrl } from "@/host"
import { fitOf, FRONT, frontBoxOf, type FrontBox } from "./emoji3dFit"

const COLS = 9
const ROWS = 5
/** how far from the emoji (px) the pointer must be for the whole turn or tilt */
const REACH = 360

/** The atlases bundled with the app, by Noto's file code (code points in lowercase hex joined by "_", without fe0f). */
const BUNDLED = new Set(["1f600", "1f680", "1f44d", "2764"])

// ---- the library's index: code -> whether its eight tints are there, and its front frame's box (emoji3dFit.ts)
type Row = { tints: boolean; box?: FrontBox; char?: string; name?: string; group?: string }
let index: Map<string, Row> | null = null
let asked = false
const subs = new Set<() => void>()
const str = (v: unknown, k: string) => {
  const s = v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined
  return typeof s === "string" && s.length > 0 && s.length < 80 ? s : undefined
}
/** Reads the index's few shapes: { code: {...} }, { codes: ... }, or a list of codes or { code } rows. */
export function readIndex(j: unknown): Map<string, Row> {
  const out = new Map<string, Row>()
  const add = (code: unknown, v: unknown) =>
    typeof code === "string" && /^[0-9a-f]{2,6}(?:_[0-9a-f]{2,6})*$/.test(code) && out.set(code, { tints: !!(v && typeof v === "object" && (v as { tints?: unknown }).tints === true), box: frontBoxOf(v), char: str(v, "char"), name: str(v, "name"), group: str(v, "group") })
  const walk = (x: unknown) => {
    if (Array.isArray(x)) for (const r of x) typeof r === "string" ? add(r, null) : add((r as { code?: unknown })?.code, r)
    else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) add(k, v)
  }
  const o = j as { codes?: unknown; emoji?: unknown } | null
  walk(o && typeof o === "object" && !Array.isArray(o) && (o.codes || o.emoji) ? (o.codes ?? o.emoji) : j)
  return out
}
function ask() {
  if (asked) return
  asked = true
  fetch(hostUrl("/host/emoji3d/index.json"))
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (!j) return
      index = readIndex(j)
      for (const f of subs) f()
    })
    .catch(() => {})
}
const useIndex = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), ask(), () => void subs.delete(f)),
    () => index,
  )

const codeOf = (emoji: string) =>
  [...emoji]
    .map((c) => c.codePointAt(0)!.toString(16))
    .filter((cp) => cp !== "fe0f")
    .join("_")

/** The emoji's atlas name, when it has one (bundled, or in the library's index once that's read). */
export function emoji3dCode(emoji: string): string | undefined {
  const code = codeOf(emoji)
  return BUNDLED.has(code) || index?.has(code) ? code : undefined
}
/** emoji3dCode, drawn again when the library's index arrives. */
export function useEmoji3dCode(emoji: string | undefined): string | undefined {
  useIndex()
  return emoji ? emoji3dCode(emoji) : undefined
}
/** One of the library's emoji, to pick: its atlas name, the character a mark keeps, its words. */
export type LibraryEmoji = { code: string; char: string; name: string; group: string }
/** the four bundled, before the index is read (offline, a first run) */
const BUNDLED_ROWS: LibraryEmoji[] = [
  { code: "1f600", char: "😀", name: "grinning face", group: "Smileys & Emotion" },
  { code: "1f44d", char: "👍", name: "thumbs up", group: "People & Body" },
  { code: "1f680", char: "🚀", name: "rocket", group: "Travel & Places" },
  { code: "2764", char: "❤️", name: "red heart", group: "Smileys & Emotion" },
]
/** Unicode's order of the groups, which the picker keeps */
const GROUPS = ["Smileys & Emotion", "People & Body", "Animals & Nature", "Food & Drink", "Travel & Places", "Activities", "Objects", "Symbols", "Flags"]
/** Every emoji the library has (the bundled four until its index is read), in Unicode's group order. */
export function useEmoji3dLibrary(): { all: LibraryEmoji[]; complete: boolean } {
  const idx = useIndex()
  if (!idx) return { all: BUNDLED_ROWS, complete: false }
  const all: LibraryEmoji[] = []
  for (const [code, r] of idx) if (r.char) all.push({ code, char: r.char, name: r.name ?? code, group: r.group ?? "Other" })
  const at = (g: string) => (GROUPS.indexOf(g) + GROUPS.length + 1) % (GROUPS.length + 1)
  all.sort((a, b) => at(a.group) - at(b.group) || a.code.localeCompare(b.code))
  return { all, complete: true }
}

/** Whether the library has the emoji's eight tints (so a mark can wear its colour), drawn again when the index arrives. */
export function useEmoji3dTints(emoji: string | undefined): boolean {
  useIndex()
  return !!emoji && !!index?.get(codeOf(emoji))?.tints
}

/** A tint: one of the app's eight hues (the pipeline's pre-rendered tints), or any colour as "#rrggbb" (made by the
 *  host from the atlas and its parts map: host/emoji-tint.ts; Shane 11-15: "a full picker"). */
export type Tint = number | string
const HEX = /^#[0-9a-f]{6}$/i
/** Where the atlas is: the library's (tinted when asked and there), else the bundled one. `plain`: the untinted
 *  library atlas, when a colour made by the host is asked (shown if the host can't make it). */
function sourceOf(code: string, tint?: Tint): { url: string; host: boolean; plain?: string } {
  const lib = index?.get(code)
  const plain = hostUrl(`/host/emoji3d/${code}.webp`)
  if (lib && typeof tint === "string" && HEX.test(tint)) return { url: hostUrl(`/host/emoji3d/tint/x${tint.slice(1).toLowerCase()}/${code}.webp`), host: true, plain }
  if (lib) return { url: typeof tint === "number" && lib.tints ? hostUrl(`/host/emoji3d/tint/a${((tint % 8) + 8) % 8}/${code}.webp`) : plain, host: true }
  return { url: `${import.meta.env.BASE_URL}emoji3d/${code}.webp`, host: false }
}

// raea's window can't load a /host/ address into an <img> (preview/HostImg.tsx): the atlas is fetched once and kept
// as a data URL for every mark that wears it
const data = new Map<string, Promise<string>>()
function dataOf(url: string): Promise<string> {
  let p = data.get(url)
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`${r.status}`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      let text = ""
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return `data:image/webp;base64,${btoa(text)}`
    })
    data.set(url, p)
    p.catch(() => data.delete(url))
  }
  return p
}
/** A picture the host serves, as an <img> can show it: in raea's window a data URL (fetched once, kept), elsewhere its
 *  address. `fallback`: shown when the picture can't be had. */
export function useHostPicture(url: string | null, fallback?: string): string | null {
  const viaFetch = !!url && !!engine()
  const [got, setGot] = useState<{ url: string; src: string } | null>(null)
  useEffect(() => {
    if (!viaFetch || !url) return
    let live = true
    dataOf(url).then(
      (src) => live && setGot({ url, src }),
      () => {
        if (!live || !fallback) return
        // a fallback the host serves goes through the same fetch; a bundled one is an address the window loads
        if (fallback.includes("/host/")) dataOf(fallback).then((src) => live && setGot({ url, src }), () => {})
        else setGot({ url, src: fallback })
      },
    )
    return () => void (live = false)
  }, [url, viaFetch, fallback])
  if (!url) return null
  if (!viaFetch) return url
  return got?.url === url ? got.src : null
}

function useSrc(code: string, tint?: Tint): string | null {
  useIndex()
  const { url, host, plain } = sourceOf(code, tint)
  // a tint made here that can't be had (no sharp on this machine) is the atlas in its own colours; the library's copy
  // that can't be had is the bundled one, if there is one
  const fallback = plain ?? (BUNDLED.has(code) ? `${import.meta.env.BASE_URL}emoji3d/${code}.webp` : undefined)
  return useHostPicture(host ? url : null, fallback) ?? (host ? null : url)
}

// ---- the pointer, shared
const shown = new Set<HTMLElement>()
let px = Number.NaN
let py = Number.NaN
let frame = 0
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches

/** The cell facing the pointer: column from left-right, row from up-down, front (4, 2) before the pointer moves.
 *  `reach`: how far off (px) the pointer is for the whole turn. */
export function cellFor(dx: number, dy: number, reach = REACH): { col: number; row: number } {
  if (Number.isNaN(dx) || Number.isNaN(dy)) return { col: (COLS - 1) / 2, row: (ROWS - 1) / 2 }
  const turn = Math.max(-1, Math.min(1, dx / reach))
  const tilt = Math.max(-1, Math.min(1, dy / reach))
  // the pointer to the right: the face turns right (column 0); above: it looks up (row 4)
  return { col: Math.round(((1 - turn) / 2) * (COLS - 1)), row: Math.round(((1 - tilt) / 2) * (ROWS - 1)) }
}

/** In a place marked data-emoji-turn="hover" (the rail), an emoji turns only while the pointer is over its own tile (the
 *  button it's in), across that tile; anywhere else it faces front (Shane 11-15: "only rotate when hovering over their
 *  area not everywhere in the rail"). Elsewhere it follows the pointer across the page. */
function aim(box: HTMLElement) {
  const pic = box.querySelector("img") as HTMLElement | null
  if (!pic) return
  const r = box.getBoundingClientRect()
  if (!r.width) return
  let reach = REACH
  let { x, y } = { x: px, y: py }
  if (box.closest("[data-emoji-turn=hover]")) {
    const a = ((box.closest("button, a, [data-emoji-area]") as HTMLElement | null) ?? box).getBoundingClientRect()
    if (px < a.left || px > a.right || py < a.top || py > a.bottom) x = y = Number.NaN
    reach = Math.max(12, Math.max(a.width, a.height) / 2)
  }
  const { col, row } = cellFor(x - (r.left + r.width / 2), y - (r.top + r.height / 2), reach)
  if (pic.dataset.cell === `${col},${row}`) return
  pic.dataset.cell = `${col},${row}`
  pic.style.transform = `translate(${(-col * 100) / COLS}%, ${(-row * 100) / ROWS}%)`
}

function onMove(e: PointerEvent) {
  px = e.clientX
  py = e.clientY
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    for (const el of shown) aim(el)
  })
}

function follow(el: HTMLElement) {
  if (still()) return () => {}
  if (!shown.size) window.addEventListener("pointermove", onMove, { passive: true })
  shown.add(el)
  aim(el)
  return () => {
    shown.delete(el)
    if (!shown.size) window.removeEventListener("pointermove", onMove)
  }
}

/** A 3D emoji `size` px square, facing the pointer; `tint`: tinted to the app's hue N where the library has it, or to
 *  any colour ("#rrggbb"). */
export function Emoji3d({ code, size, label, tint }: { code: string; size: number; label?: string; tint?: Tint }) {
  const box = useRef<HTMLSpanElement>(null)
  const src = useSrc(code, tint)
  useEffect(() => (box.current ? follow(box.current) : undefined), [code])
  // drawn at the common size by its front frame (emoji3dFit.ts): the library's box for it, else the one measured here
  const fit = fitOf(index?.get(code)?.box ?? FRONT[code])
  return (
    <span ref={box} role={label ? "img" : undefined} aria-label={label} className="relative block shrink-0 overflow-hidden" style={{ width: size, height: size }} data-emoji3d={code} data-tint={tint} data-fit={fit.k.toFixed(2)}>
      {/* clipped to its one cell before it's scaled: shrunk, the outer box alone would show the next cells' edges */}
      <span className="absolute inset-0 overflow-hidden" style={fit.k === 1 && !fit.dx && !fit.dy ? undefined : { transform: `translate(${fit.dx * size}px, ${fit.dy * size}px) scale(${fit.k})` }}>
        <img
          src={src ?? undefined}
          alt=""
          draggable={false}
          className="pointer-events-none absolute top-0 left-0 max-w-none select-none"
          style={{ width: size * COLS, height: size * ROWS, transform: `translate(${(-4 * 100) / COLS}%, ${(-2 * 100) / ROWS}%)` }}
          data-cell="4,2"
        />
      </span>
    </span>
  )
}
