// Where a video's detail is: a few frames sampled into a small canvas, each cell's edge energy (text, faces and
// product shots are dense with edges; skies and walls aren't), the busiest moment of each cell kept. guidelines.ts asks it
// whether that detail sits under a network's buttons (the safe zone) or outside the part a crop keeps. It's a reading
// of pixels, not of meaning: the page says "may be covered" and shows the zone so a person can look.

export interface Busy {
  cols: number
  rows: number
  /** per cell, 0..1: how busy it is at its busiest, against the frame's own spread */
  cells: Float32Array
}

/** The share of a region's cells that are busy (over `level`), region as fractions of the frame. */
export function busyIn(b: Busy, r: { x0: number; y0: number; x1: number; y1: number }, level = 0.45) {
  let n = 0
  let hot = 0
  for (let y = 0; y < b.rows; y++)
    for (let x = 0; x < b.cols; x++) {
      const cx = (x + 0.5) / b.cols
      const cy = (y + 0.5) / b.rows
      if (cx < r.x0 || cx > r.x1 || cy < r.y0 || cy > r.y1) continue
      n++
      if (b.cells[y * b.cols + x] > level) hot++
    }
  return n ? hot / n : 0
}
