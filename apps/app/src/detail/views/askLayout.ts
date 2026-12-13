// Where an ask's pieces sit on its canvas (AskCanvas.tsx): each question a row, its own preview first and then its
// options', three cards a line, the question's words over them. A card is sized from its kind and, for a still or a
// video, its picture's own shape (Shane 11-10: pictures cropped to a card's 16:9 lost what was in them): 16:9 until the
// file has loaded and said its shape (aspects), so the canvas lays out without measuring the cards.
import { fit, WIDE } from "@/lib/aspect"
import type { Preview, Question } from "@/model/types"

export type Piece = {
  id: string
  /** the question it's under, and its place in the ask */
  q: Question
  n: number
  /** the option it shows; absent, it's the question's own preview */
  option?: string
  kind: Preview["kind"]
  preview?: Preview
  /** a still's media path (an option's frame, or a still preview) */
  image?: string
}

export type Placed =
  | { id: string; type: "head"; x: number; y: number; w: number; h: number; q: Question; n: number }
  | { id: string; type: "piece"; x: number; y: number; w: number; h: number; piece: Piece }

/** a card's title bar */
export const BAR = 36
// the most room a still's or a video's picture takes: a wide one fills the width, a tall one the height
const ROOM = { still: { w: 360, h: 400 }, video: { w: 464, h: 420 } }
// a video sits in a margin of 8 around it, for its play button
const MARGIN = { still: 0, video: 16 }
const MIN_W = 200
const FIXED = { sound: { w: 440, h: 116 }, read: { w: 560, h: 640 } }

/** A card's size: its title bar over its picture at the picture's own shape (16:9 until it's known). */
export function cardSize(kind: Preview["kind"], aspect?: number): { w: number; h: number } {
  if (kind === "sound" || kind === "read") return FIXED[kind]
  const box = fit(aspect ?? WIDE, ROOM[kind].w, ROOM[kind].h)
  return { w: Math.max(MIN_W, Math.round(box.w + MARGIN[kind])), h: Math.round(BAR + box.h + MARGIN[kind]) }
}

const HEAD = 56
const GAP = 24
const ROW_GAP = 72
export const PER_LINE = 3

/** The pieces a question shows: its own preview, then each option that has a frame or a preview. */
export function piecesOf(q: Question, n: number): Piece[] {
  const out: Piece[] = []
  if (q.preview) out.push({ id: `${q.key}:`, q, n, kind: q.preview.kind, preview: q.preview, image: q.preview.kind === "still" ? q.preview.media : undefined })
  for (const o of new Set([q.guess, ...q.options])) {
    const preview = q.previews?.[o]
    const image = q.images?.[o] ?? (preview?.kind === "still" ? preview.media : undefined)
    if (!preview && !image) continue
    out.push({ id: `${q.key}:${o}`, q, n, option: o, kind: image ? "still" : preview!.kind, preview, image })
  }
  return out
}

/** How many pieces the ask has to look at. */
export const piecesIn = (questions: Question[]) => questions.reduce((k, q, n) => k + piecesOf(q, n).length, 0)

/** The ask's cards, placed: each question's words over its cards, PER_LINE cards a line, each at its picture's shape
 *  where `aspects` (by piece id) knows it. A question with nothing to look at has no row. */
export function canvasOf(questions: Question[], aspects: Record<string, number> = {}): Placed[] {
  const out: Placed[] = []
  let y = 0
  questions.forEach((q, n) => {
    const pieces = piecesOf(q, n)
    if (!pieces.length) return
    const head: Placed = { id: `head:${q.key}`, type: "head", x: 0, y, w: 0, h: HEAD, q, n }
    out.push(head)
    y += HEAD
    let x = 0
    let line = 0
    pieces.forEach((piece, i) => {
      if (i && i % PER_LINE === 0) {
        y += line + GAP
        x = 0
        line = 0
      }
      const { w, h } = cardSize(piece.kind, aspects[piece.id])
      out.push({ id: piece.id, type: "piece", x, y, w, h, piece })
      x += w + GAP
      head.w = Math.max(head.w, x - GAP)
      line = Math.max(line, h)
    })
    y += line + ROW_GAP
  })
  return out
}

/** The view an ask's canvas opens on, in a canvas `w` wide: its widest row fills the width (never past full size),
 *  centred, its top under the canvas's own controls. */
export function openingView(placed: Placed[], w: number, top = 64, pad = 32): { x: number; y: number; zoom: number } {
  const wide = Math.max(1, ...placed.map((p) => p.x + p.w))
  const zoom = Math.min(1, Math.max(0.2, (w - 2 * pad) / wide))
  return { x: Math.max(pad, (w - wide * zoom) / 2), y: top, zoom }
}

/** The way an ask's content is shown first: on a canvas once there are several pictures to look at side by side
 *  (stills, clips), else as a page. Takes to hear and texts to read gain nothing from a canvas: they open as the page,
 *  each in its option's card (Shane 11-13: a narrator's four takes opened as cards with their players over their names). */
export const askView = (questions: Question[]): "page" | "canvas" => {
  const pieces = questions.flatMap((q, n) => piecesOf(q, n))
  return pieces.length >= 4 && pieces.some((p) => p.kind === "still" || p.kind === "video") ? "canvas" : "page"
}
