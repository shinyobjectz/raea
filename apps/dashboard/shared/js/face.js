// The bot's face: what its screen shows, drawn on a 60 x 44 canvas (two pixels a voxel of the screen). The face is its
// eye style; the mode is what it's doing: idle (it blinks), happy, work (eyes down at a progress bar), look (eyes to one
// side) and wink. Every face keeps every mode, so a sleepy bot still winks. No three.js here, so a page can draw a face
// tile without loading it.

export const FACES = { classic: "Classic", dots: "Dots", round: "Round", arcs: "Happy", sleepy: "Sleepy", sparkle: "Sparkle", hearts: "Hearts", visor: "Visor" }

const EYE = "#f6f1e6", CHEEK = "#f0612e", BG = "#17181c", HEART = "#ff8597"

// pixel shapes, one string a row; each is drawn centred on an eye
const ROUND = ["..#####..", ".#######.", "#########", "#########", "#########", "#########", "#########", "#########", ".#######.", "..#####.."]
const ARC = ["..#####..", ".#######.", "###...###", "##.....##"]
const LID = ["#######", "#######", ".#####."]
const SPARK = ["....#....", "....#....", "...###...", "..#####..", "#########", "..#####..", "...###...", "....#....", "....#...."]
const HEART_ = [".##...##.", "####.####", "#########", "#########", ".#######.", "..#####..", "...###...", "....#...."]
const CARET = ["...##...", "..####..", ".##..##.", "##....##"]

/** whether a face is one of the known ones (an older look has none: the classic eyes) */
export const faceOf = (f) => (f && FACES[f] ? f : "classic")

/** a key that changes whenever paint() would draw something different */
export function faceKey({ style, mode, lx = 0, t = 0 }) {
  const blink = mode === "idle" && t % 4.2 < 0.13
  const moving = mode === "work" || style === "sleepy" || style === "sparkle" || style === "visor"
  return `${style}${mode}${Math.round(lx * 4)}${blink}${moving ? Math.floor(t * 6) : ""}`
}

/** the face into a 2D context `g` (60 x 44): style is a FACES key, mode one of the modes above, lx -1 to 1, t seconds */
export function paint(g, { style = "classic", mode = "idle", lx = 0, t = 0 }) {
  style = faceOf(style)
  const px = (x, y, w, h, col) => ((g.fillStyle = col), g.fillRect(Math.round(x), Math.round(y), w, h))
  const shape = (rows, cx, cy, col) => {
    const ox = cx - Math.floor(rows[0].length / 2), oy = cy - Math.floor(rows.length / 2)
    rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === "#") px(ox + x, oy + y, 1, 1, col) })
  }
  const blink = mode === "idle" && t % 4.2 < 0.13
  px(0, 0, 60, 44, BG)
  // a faint scanline, the way a little screen looks
  for (let y = 1; y < 44; y += 3) px(0, y, 60, 1, "#1c1d22")
  const ox = Math.round(lx * 5)
  const L = 16 + ox, R = 39 + ox, Y = mode === "work" ? 20 : 19

  /** one open eye of this face, centred at (cx, cy) */
  const eye = (cx, cy) => {
    if (mode === "work" && style === "classic") px(cx - 3, 17, 7, 5, EYE) // eyes narrowed, down at the bar
    else if (style === "dots") px(cx - 2, cy - 2, 5, 5, EYE)
    else if (style === "round") shape(ROUND, cx, cy, EYE), px(cx - 2, cy - 3, 2, 2, BG), px(cx + 1, cy + 1, 1, 1, BG)
    else if (style === "arcs") shape(ARC, cx, cy, EYE)
    else if (style === "sleepy") shape(LID, cx, cy + 2, EYE)
    else if (style === "sparkle") shape(SPARK, cx, cy, EYE)
    else if (style === "hearts") shape(HEART_, cx, cy, HEART)
    else px(cx - 3, cy - 5, 7, 10, EYE), px(cx - 1, cy - 5, 2, 2, BG)
  }
  const shut = (cx, cy) => px(cx - 4, cy, 8, 2, EYE)

  if (style === "visor" && mode !== "happy" && mode !== "wink") {
    // one glowing band across both eyes, a highlight sliding along it
    const h = blink ? 2 : 6, x0 = L - 6, w = R - L + 13
    px(x0 + 1, Y - h / 2, w - 2, h, EYE), px(x0, Y - h / 2 + 1, w, Math.max(1, h - 2), EYE)
    if (!blink) px(x0 + 3 + ((t * 18) % (w - 8)), Y - 2, 3, 4, "#cfc9bd")
  } else if (mode === "happy" && style !== "hearts") {
    shape(CARET, L, 17, EYE), shape(CARET, R, 17, EYE)
  } else if (mode === "wink") {
    eye(L, Y), shut(R, Y)
  } else if (blink && style !== "sleepy") {
    shut(L, Y), shut(R, Y)
  } else {
    eye(L, Y), eye(R, Y)
  }
  // a sleepy face lets out a z now and then; a sparkly one twinkles
  if (style === "sleepy" && mode === "idle") {
    const k = (t * 0.8) % 2
    if (k < 1.4) px(49, 9 - Math.round(k * 3), 4, 1, EYE), px(51, 10 - Math.round(k * 3), 1, 1, EYE), px(50, 11 - Math.round(k * 3), 1, 1, EYE), px(49, 12 - Math.round(k * 3), 4, 1, EYE)
  }
  if (style === "sparkle" && mode !== "work" && t % 1.6 < 0.8) px(R + 6, 9, 1, 3, EYE), px(R + 5, 10, 3, 1, EYE)

  if (mode === "work") {
    const k = (t * 0.5) % 1
    px(14, 31, 32, 3, "#3a3b42")
    px(14, 31, Math.round(32 * k), 3, CHEEK)
  } else {
    px(23 + ox, 29, 14, 2, EYE)
    if (mode === "happy" || mode === "wink") px(21 + ox, 27, 2, 2, EYE), px(37 + ox, 27, 2, 2, EYE)
    px(8, 25, 5, 2, CHEEK), px(47, 25, 5, 2, CHEEK)
  }
}
