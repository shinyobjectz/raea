// What the bot wears on its head, as voxels on its body (avatar.js builds the body, then this). Every piece is chunky
// enough to read at a small size: a thin upright falls apart into dashes between a stack's slices, so stalks and stems
// are three voxels thick. `m` holds the materials' indices: trim, gear (the finish's accent), dark, gold and leaf.
import { fill, rbox } from "./stack.js"

export const GEAR = { headphones: "Headphones", cap: "Cap", beanie: "Beanie", bow: "Bow", antenna: "Antenna", party: "Party hat", crown: "Crown", sprout: "Sprout", none: "Nothing" }

// the body's middle, across and front to back; its top is at y 54
const CX = 27, CZ = 21

/** (x, y) turned by `a` radians about (cx, cy): for pieces worn at a tilt */
const tilt = (x, y, cx, cy, a) => [(x - cx) * Math.cos(a) + (y - cy) * Math.sin(a), -(x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]

export function wear(v, gear, m) {
  const { TRIM, GEARM, DARK, GOLD, LEAF } = m
  const W = v.w, D = v.d
  const free = (x, y, z) => !v.has(x, y, z)
  if (gear === "headphones") {
    // a padded band that sits on the head: a rounded shell over the body's top and down its sides, thick enough to
    // read as one piece (a thin arc falls apart into dashes between slices), then a cup each side
    fill(v, [0, 30, 16, W, 62, 28], GEARM, (x, y, z) => {
      const outer = rbox(x, y, z, 3, 20, 16, 51, 61, 28, 11)
      const inner = rbox(x, y, z, 6, 17, 10, 48, 55, 34, 9)
      return outer <= 0 && inner > 0 && free(x, y, z)
    })
    for (const [x0, x1] of [[0, 8], [46, 54]]) {
      fill(v, [x0, 24, 12, x1, 44, 32], GEARM, (x, y, z) => rbox(x, y, z, x0, 24, 12, x1, 44, 32, 4) <= 0)
      // the cushion where the cup meets the head, and a ring on the outside
      const inner = x0 < 10 ? [x1 - 2, x1] : [x0, x0 + 2]
      fill(v, [inner[0], 27, 15, inner[1], 41, 29], DARK, (x, y, z) => rbox(x, y, z, inner[0] - 1, 27, 15, inner[1] + 1, 41, 29, 3) <= 0)
      const outer = x0 < 10 ? x0 : x1 - 1
      for (let y = 28; y < 41; y++) for (let z = 16; z < 29; z++) if (Math.abs(Math.hypot(y - 34, z - 22) - 4.5) < 0.8 && v.has(outer, y, z)) v.put(outer, y, z, TRIM)
    }
  } else if (gear === "cap") {
    fill(v, [0, 44, 0, W, 64, D], GEARM, (x, y, z) => Math.hypot((x - CX) / 22, (y - 47) / 13, (z - CZ) / 18) < 1 && y >= 47 && free(x, y, z))
    fill(v, [12, 47, 30, 42, 50, 46], GEARM, (x, y, z) => Math.hypot((x - CX) / 15, (z - 34) / 11) < 1)
    fill(v, [25, 60, 19, 29, 62, 23], TRIM)
  } else if (gear === "beanie") {
    fill(v, [0, 44, 0, W, 64, D], GEARM, (x, y, z) => Math.hypot((x - CX) / 22.5, (y - 46) / 16, (z - CZ) / 18.5) < 1 && y >= 46 && free(x, y, z))
    for (let y = 46; y < 50; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) if (v.has(x, y, z) && v.mat[v.i(x, y, z)] === GEARM) v.put(x, y, z, TRIM)
    fill(v, [22, 60, 17, 32, 68, 27], TRIM, (x, y, z) => Math.hypot(x - CX, y - 63.5, z - CZ - 1) < 4.2)
  } else if (gear === "bow") {
    // a big bow worn to one side, tipped a little: two loops that widen away from a knot
    const bx = CX + 6, by = 60, a = -0.28
    fill(v, [10, 48, 14, 54, 76, 32], GEARM, (x, y, z) => {
      const [u, w] = tilt(x, y, bx, by, a)
      const out = Math.abs(u)
      return out < 13 && Math.abs(w) < 2 + out * 0.5 - (out > 10.5 ? (out - 10.5) * 1.6 : 0) && Math.abs(z - 23) < 4.4 - out * 0.1 && free(x, y, z)
    })
    fill(v, [bx - 4, by - 5, 16, bx + 4, by + 5, 31], TRIM, (x, y, z) => {
      const [u, w] = tilt(x, y, bx, by, a)
      return Math.abs(u) < 2.6 && Math.abs(w) < 3.2 && Math.abs(z - 23) < 5.4
    })
  } else if (gear === "antenna") {
    // a collar on the head, a stalk, and a ball on top
    fill(v, [20, 52, 14, 35, 57, 29], DARK, (x, y, z) => Math.hypot(x - CX - 0.5, z - CZ - 0.5) < 4.5 && y < 57 && free(x, y, z))
    fill(v, [24, 56, 18, 32, 66, 26], TRIM, (x, y, z) => Math.hypot(x - CX - 0.5, z - CZ - 0.5) < 1.7)
    fill(v, [20, 62, 14, 36, 76, 30], GEARM, (x, y, z) => Math.hypot(x - CX - 0.5, y - 69, z - CZ - 0.5) < 5)
  } else if (gear === "party") {
    // a striped cone, leaning a touch, with a pompom on its tip
    const base = 53, top = 74, r0 = 10.5
    fill(v, [12, base, 6, 44, top, 38], GEARM, (x, y, z) => {
      const s = (y - base) / (top - base)
      const cx = CX + 0.5 + s * 3
      return Math.hypot(x - cx, z - CZ - 0.5) < r0 * (1 - s) + 0.6 && free(x, y, z)
    })
    for (let y = base; y < top; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++)
      if (v.has(x, y, z) && v.mat[v.i(x, y, z)] === GEARM && Math.floor((y - base + (x - CX) * 0.35) / 4) % 2 === 1) v.put(x, y, z, TRIM)
    fill(v, [24, 70, 16, 38, 82, 28], TRIM, (x, y, z) => Math.hypot(x - CX - 3.5, y - 75.5, z - CZ - 0.5) < 3.8)
  } else if (gear === "crown") {
    // a gold band that hugs the head, five points, a red stone at the front
    const rx = 12.5, rz = 10.5, y0 = 52, y1 = 59, tip = 66
    fill(v, [8, y0, 4, 46, tip, 38], GOLD, (x, y, z) => {
      const e = Math.hypot((x - CX - 0.5) / rx, (z - CZ - 0.5) / rz)
      if (e > 1 || e < 0.72 || !free(x, y, z)) return false
      if (y < y1) return true
      const a = Math.atan2(z - CZ - 0.5, x - CX - 0.5) / (Math.PI * 2) + 0.25
      const f = (((a * 5) % 1) + 1) % 1
      return Math.abs(f - 0.5) * 2 < 1 - (y - y1) / (tip - y1)
    })
    for (const [x, y, z] of [[27, 55, 31], [28, 55, 31], [27, 56, 31], [28, 56, 31]]) if (v.has(x, y, z)) v.paint(x, y, z, "#e0402a")
    for (const [x, y, z] of [[17, 55, 27], [38, 55, 27]]) if (v.has(x, y, z)) v.paint(x, y, z, "#5a9fd6"), v.paint(x, y + 1, z, "#5a9fd6")
  } else if (gear === "sprout") {
    // a stem and two leaves, one a bit higher than the other
    fill(v, [24, 52, 18, 32, 63, 26], LEAF, (x, y, z) => Math.hypot(x - CX - 0.5, z - CZ - 0.5) < 1.6 && free(x, y, z))
    for (const [lx, ly, a, s] of [[CX - 5, 62, 0.45, 1], [CX + 6.5, 64, -0.5, 1.15]])
      fill(v, [lx - 9, ly - 6, 12, lx + 9, ly + 7, 32], LEAF, (x, y, z) => {
        const [u, w] = tilt(x, y, lx, ly, a)
        return Math.hypot(u / (6.5 * s), w / (2.3 * s), (z - CZ - 0.5) / (4 * s)) < 1 && free(x, y, z)
      })
  }
}
