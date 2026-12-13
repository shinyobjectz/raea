// What an agent writes to make or change a whiteboard (docs/whiteboards.feature WB3), and how the page lays it out.
// The agent says what is on the board and how it is grouped; it never places anything. The page turns sections into
// Excalidraw frames side by side, notes into cards stacked in them, and links into arrows joined to the cards, then
// hands the skeletons to Excalidraw's convertToExcalidrawElements, which measures the text in the board's fonts.

/** One whiteboard_write call: the board's sections and the arrows between their notes. */
export interface BoardPlan {
  title: string
  sections: Section[]
  links?: Link[]
}

/** A frame on the board. "notes" stacks cards; "flow" stacks them and joins each to the next; "refs" stacks feed
 *  items' posters and images, each with its caption. */
export interface Section {
  id: string
  title: string
  kind?: "notes" | "flow" | "refs"
  notes: Note[]
}

export type Hue = "yellow" | "blue" | "green" | "pink" | "violet" | "gray"

/** A card. `item` puts a feed item's poster on the board, linked to the item; `image` a library path. */
export interface Note {
  id: string
  text: string
  hue?: Hue
  item?: string
  image?: string
}

export interface Link {
  from: string
  to: string
  label?: string
}

// Excalidraw's own palette (its color picker's background row), so agents' cards match what people draw by hand
const FILL: Record<Hue, string> = { yellow: "#ffec99", blue: "#a5d8ff", green: "#b2f2bb", pink: "#ffc9c9", violet: "#d0bfff", gray: "#e9ecef" }

const COL = 340
const GAP = 120
const PAD = 32
const CARD = { w: COL - PAD * 2, h: 96 }
const THUMB = { w: CARD.w, h: CARD.w * (9 / 16) }
const CAPTION = { size: 14, line: 18, chars: 34, lines: 3 }

/** A caption broken into lines that fit under its poster, at most three (the last ending "…" when cut): an agent's
 *  captions run to sentences, and two to a row they ran into each other. */
export function wrap(text: string, chars = CAPTION.chars, max = CAPTION.lines): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && (line + " " + word).length > chars) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  if (lines.length <= max) return lines
  const cut = lines.slice(0, max)
  cut[max - 1] = cut[max - 1].slice(0, chars - 1).replace(/\s*\S*$/, "") + "…"
  return cut
}

/** An image a card needs: the page fetches it and gives Excalidraw its bytes under this id. */
export interface ImageNeed {
  fileId: string
  src: string
}

/** The plan as Excalidraw element skeletons (any[]: the skeleton type is Excalidraw's, loaded with it), plus the
 *  images they draw. */
export function layout(plan: BoardPlan, posterOf: (item: string) => string | undefined): { skeletons: any[]; images: ImageNeed[] } {
  const skeletons: any[] = []
  const images: ImageNeed[] = []
  // every card's box, so arrows can be drawn edge to edge (the converter binds an arrow but keeps the points it's given)
  const box = new Map<string, { x: number; y: number; w: number; h: number }>()
  skeletons.push({ type: "text", id: "title", x: 0, y: -96, text: plan.title, fontSize: 36 })
  plan.sections.forEach((s, col) => {
    const x0 = col * (COL + GAP)
    const children: string[] = []
    let y = PAD + 24
    if (s.kind === "refs") {
      // one poster to a row, its caption wrapped under it
      s.notes.forEach((n) => {
        const x = x0 + PAD
        const src = n.image ?? (n.item ? posterOf(n.item) : undefined)
        if (src) {
          const fileId = `f-${n.id}`
          images.push({ fileId, src })
          skeletons.push({ type: "image", id: n.id, x, y, width: THUMB.w, height: THUMB.h, fileId, status: "saved", link: n.item ? `raea://item/${n.item}` : undefined })
        }
        const lines = wrap(n.text)
        // the caption links too: a poster's own badge, past its top-right corner, is on the frame's edge, where a
        // click selects the frame (Excalidraw takes the topmost element hit), so the caption's badge is the one to click
        const link = n.item ? `raea://item/${n.item}` : undefined
        skeletons.push({ type: "text", id: `${n.id}-cap`, x, y: y + THUMB.h + 8, text: lines.join("\n"), fontSize: CAPTION.size, link })
        const h = THUMB.h + 8 + lines.length * CAPTION.line
        box.set(n.id, { x, y, w: THUMB.w, h })
        children.push(n.id, `${n.id}-cap`)
        y += h + 28
      })
    } else {
      s.notes.forEach((n, i) => {
        const h = Math.max(CARD.h, 28 * Math.ceil(n.text.length / 26) + 24)
        skeletons.push({
          type: "rectangle",
          id: n.id,
          x: x0 + PAD,
          y,
          width: CARD.w,
          height: h,
          backgroundColor: FILL[n.hue ?? "yellow"],
          fillStyle: "solid",
          strokeColor: "#1e1e1e",
          roundness: { type: 3 },
          label: { text: n.text, fontSize: 18 },
          link: n.item ? `raea://item/${n.item}` : undefined,
        })
        children.push(n.id)
        box.set(n.id, { x: x0 + PAD, y, w: CARD.w, h })
        const next = s.notes[i + 1]
        if (s.kind === "flow" && next) skeletons.push({ type: "arrow", id: `${n.id}->${next.id}`, x: x0 + COL / 2, y: y + h + 4, points: [[0, 0], [0, 48]], start: { id: n.id }, end: { id: next.id } })
        y += h + (s.kind === "flow" ? 56 : 20)
      })
    }
    // the frame's box is ours, not derived from its children: derived boxes came out overlapping
    skeletons.push({ type: "frame", id: s.id, name: s.title, children, x: x0, y: 0, width: COL, height: y + PAD })
  })
  // links between sections aren't bound to their cards: bound, Excalidraw re-routed them and dragged a caption out of
  // its frame. Prototype limit: moving a card leaves its links where they were (WB3 binds them once routed well)
  for (const l of plan.links ?? []) {
    const a = box.get(l.from)
    const b = box.get(l.to)
    if (!a || !b) continue
    // from the side of one card that faces the other, to the facing side of the other
    const right = b.x > a.x
    const sx = right ? a.x + a.w + 4 : a.x - 4
    const sy = a.y + a.h / 2
    const ex = right ? b.x - 4 : b.x + b.w + 4
    const ey = b.y + b.h / 2
    skeletons.push({ type: "arrow", id: `${l.from}->${l.to}`, x: sx, y: sy, points: [[0, 0], [ex - sx, ey - sy]], label: l.label ? { text: l.label, fontSize: 14 } : undefined, strokeStyle: "dashed" })
  }
  return { skeletons, images }
}
