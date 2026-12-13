// Sprite stacking: a model is a grid of voxels, cut into one pixel slice per layer of height; each slice is drawn as a
// horizontal quad, a few quads a layer so the stack reads solid from a low camera, all slices in one atlas and one
// draw call. Shading is baked into the pixels: a normal from the voxels around each one, the sun, and an ordered
// dither between a material's few tones, so every object is cel-shaded the same way.
import * as THREE from "three"

export const SUN = new THREE.Vector3(-0.5, 0.78, 0.38).normalize()

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5)
export const bayer = (x, y, z) => BAYER[((x + z) & 3) + ((y + z * 3) & 3) * 4]

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

/** a material: its tones, lightest first */
export function tones(...list) {
  return list.map(hex)
}

export class Vox {
  constructor(w, h, d) {
    Object.assign(this, { w, h, d })
    this.mat = new Uint8Array(w * h * d)
    this.rgb = new Uint8Array(w * h * d * 3)
    this.lit = new Uint8Array(w * h * d) // 1: shaded by bake(), 0: its colour is set by hand
  }
  i(x, y, z) {
    return x + this.w * (z + this.d * y)
  }
  in(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.h && z < this.d
  }
  has(x, y, z) {
    return this.in(x, y, z) && this.mat[this.i(x, y, z)] > 0
  }
  /** a voxel of a material (an index into the materials passed to bake) */
  put(x, y, z, m) {
    x = Math.round(x), y = Math.round(y), z = Math.round(z)
    if (!this.in(x, y, z)) return
    const i = this.i(x, y, z)
    this.mat[i] = m
    this.lit[i] = 1
  }
  /** a voxel of a fixed colour, unshaded (a lit window, a lamp) */
  paint(x, y, z, h) {
    x = Math.round(x), y = Math.round(y), z = Math.round(z)
    if (!this.in(x, y, z)) return
    const i = this.i(x, y, z)
    this.mat[i] = 255
    this.lit[i] = 0
    this.rgb.set(hex(h), i * 3)
  }
  clear(x, y, z) {
    if (this.in(x, y, z)) this.mat[this.i(x, y, z)] = 0
  }
}

/**
 * Colour every voxel: its normal from the voxels within `r` (pointing away from the filled ones), lit by the sun, a
 * little darker where it's hemmed in, then a tone of its material by ordered dither. `extra(x, y, z, n)` adds to the
 * light (a cloud's bottom is darker; grass is lighter on top).
 */
export function shade(v, materials, { r = 2, ambient = 0.52, sun = 0.5, extra, dir = SUN } = {}) {
  const n = new THREE.Vector3()
  for (let y = 0; y < v.h; y++)
    for (let z = 0; z < v.d; z++)
      for (let x = 0; x < v.w; x++) {
        const i = v.i(x, y, z)
        const m = v.mat[i]
        if (!m || !v.lit[i]) continue
        const surface = !v.has(x + 1, y, z) || !v.has(x - 1, y, z) || !v.has(x, y + 1, z) || !v.has(x, y - 1, z) || !v.has(x, y, z + 1) || !v.has(x, y, z - 1)
        const t = materials[m - 1]
        if (!surface) {
          v.rgb.set(t[Math.min(t.length - 1, 2)], i * 3)
          continue
        }
        n.set(0, 0, 0)
        let filled = 0, count = 0
        for (let dz = -r; dz <= r; dz++)
          for (let dy = -r; dy <= r; dy++)
            for (let dx = -r; dx <= r; dx++) {
              if (!dx && !dy && !dz) continue
              count++
              if (v.has(x + dx, y + dy, z + dz)) {
                n.x -= dx, n.y -= dy, n.z -= dz
                filled++
              }
            }
        if (n.lengthSq() < 1e-6) n.set(0, 1, 0)
        n.normalize()
        let light = ambient + sun * n.dot(dir) - 0.35 * Math.max(0, filled / count - 0.5)
        if (extra) light += extra(x, y, z, n)
        const k = Math.max(0, Math.min(t.length - 1, Math.floor((1 - light) * (t.length - 0.001) + bayer(x, y, z) * 0.9 + 0.5)))
        v.rgb.set(t[k], i * 3)
      }
}

/**
 * The stacked mesh: every non-empty layer's slice cut to its own bounds and packed into one atlas, and `sub` quads a
 * layer, each only as big as its slice, so a tall cloud that narrows to a point doesn't draw a full square per layer.
 * `pivot` is the model's origin in voxels (its centre at the bottom by default); one voxel is `unit` world units.
 */
export function bake(v, { sub = 4, unit = 1, pivot, side = THREE.DoubleSide } = {}) {
  const [px, py, pz] = pivot ?? [v.w / 2, 0, v.d / 2]
  const layers = []
  for (let y = 0; y < v.h; y++) {
    let x0 = v.w, x1 = -1, z0 = v.d, z1 = -1
    for (let z = 0; z < v.d; z++)
      for (let x = 0; x < v.w; x++)
        if (v.mat[v.i(x, y, z)]) {
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (z < z0) z0 = z
          if (z > z1) z1 = z
        }
    if (x1 >= 0) layers.push({ y, x0, x1: x1 + 1, z0, z1: z1 + 1 })
  }
  // shelf packing, tallest tiles first, into a square-ish sheet; a pixel of gap round each tile
  let area = 0, widest = 0
  for (const l of layers) area += (l.x1 - l.x0 + 2) * (l.z1 - l.z0 + 2), widest = Math.max(widest, l.x1 - l.x0 + 2)
  const W = Math.max(widest, Math.ceil(Math.sqrt(area) * 1.08))
  let cx = 0, cy = 0, shelf = 0
  for (const l of [...layers].sort((a, b) => b.z1 - b.z0 - (a.z1 - a.z0))) {
    const tw = l.x1 - l.x0 + 2, th = l.z1 - l.z0 + 2
    if (cx + tw > W) cx = 0, cy += shelf, shelf = 0
    l.ox = cx + 1
    l.oy = cy + 1
    cx += tw
    shelf = Math.max(shelf, th)
  }
  const H = cy + shelf
  const canvas = document.createElement("canvas")
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext("2d")
  const img = ctx.createImageData(W, H)
  for (const l of layers)
    for (let z = l.z0; z < l.z1; z++)
      for (let x = l.x0; x < l.x1; x++) {
        const i = v.i(x, l.y, z)
        if (!v.mat[i]) continue
        const o = ((l.oy + z - l.z0) * W + l.ox + x - l.x0) * 4
        img.data[o] = v.rgb[i * 3]
        img.data[o + 1] = v.rgb[i * 3 + 1]
        img.data[o + 2] = v.rgb[i * 3 + 2]
        img.data[o + 3] = 255
      }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.colorSpace = THREE.SRGBColorSpace

  const quads = layers.length * sub
  const pos = new Float32Array(quads * 12), uv = new Float32Array(quads * 8), idx = new Uint32Array(quads * 6)
  let q = 0
  for (const l of layers) {
    const x0 = (l.x0 - px) * unit, x1 = (l.x1 - px) * unit, z0 = (l.z0 - pz) * unit, z1 = (l.z1 - pz) * unit
    const u0 = l.ox / W, u1 = (l.ox + l.x1 - l.x0) / W, vt = 1 - l.oy / H, vb = 1 - (l.oy + l.z1 - l.z0) / H
    for (let s = 0; s < sub; s++) {
      const Y = (l.y - py + s / sub) * unit
      pos.set([x0, Y, z0, x1, Y, z0, x1, Y, z1, x0, Y, z1], q * 12)
      uv.set([u0, vt, u1, vt, u1, vb, u0, vb], q * 8)
      idx.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4, q * 4 + 3, q * 4 + 2], q * 6)
      q++
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  g.computeBoundingSphere()
  const m = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side, fog: true })
  return new THREE.Mesh(g, m)
}

/**
 * Solid boxes, for thin uprights a stack can't hold: a one-voxel leg seen near eye level falls apart into dashes between
 * its slices. Each face is one tone of `t` (a material from tones()), picked by the sun the way shade() picks them.
 * Boxes are [x0, y0, z0, x1, y1, z1] in voxels, placed by `pivot` and `unit` as bake() places a stack.
 */
export function blocks(boxes, t, { unit = 1, pivot = [0, 0, 0], ambient = 0.52, sun = 0.5, dir = SUN } = {}) {
  // a box may carry its own material as a seventh entry
  const pos = [], col = []
  const c = new THREE.Color(), n = new THREE.Vector3()
  for (const [x0, y0, z0, x1, y1, z1, own] of boxes) {
    const tt = own ?? t
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed()
    g.translate((x0 + x1) / 2 - pivot[0], (y0 + y1) / 2 - pivot[1], (z0 + z1) / 2 - pivot[2])
    g.scale(unit, unit, unit)
    const p = g.attributes.position.array, nn = g.attributes.normal.array
    for (let i = 0; i < p.length; i += 3) {
      n.set(nn[i], nn[i + 1], nn[i + 2])
      const light = ambient + sun * n.dot(dir)
      const k = Math.max(0, Math.min(tt.length - 1, Math.floor((1 - light) * (tt.length - 0.001) + 0.5)))
      c.setRGB(tt[k][0] / 255, tt[k][1] / 255, tt[k][2] / 255, THREE.SRGBColorSpace)
      pos.push(p[i], p[i + 1], p[i + 2])
      col.push(c.r, c.g, c.b)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3))
  geo.computeBoundingSphere()
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }))
}

/** a rounded box's signed distance at (x, y, z) */
export function rbox(x, y, z, x0, y0, z0, x1, y1, z1, r) {
  const qx = Math.abs(x - (x0 + x1) / 2) - ((x1 - x0) / 2 - r)
  const qy = Math.abs(y - (y0 + y1) / 2) - ((y1 - y0) / 2 - r)
  const qz = Math.abs(z - (z0 + z1) / 2) - ((z1 - z0) / 2 - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r
}

/** material `m` into every voxel of a box [x0, y0, z0, x1, y1, z1] whose centre `inside` says is in */
export function fill(v, [x0, y0, z0, x1, y1, z1], m, inside = () => true) {
  for (let y = Math.max(0, y0); y < Math.min(v.h, y1); y++)
    for (let z = Math.max(0, z0); z < Math.min(v.d, z1); z++)
      for (let x = Math.max(0, x0); x < Math.min(v.w, x1); x++) if (inside(x + 0.5, y + 0.5, z + 0.5)) v.put(x, y, z, m)
}

/** a seeded random source */
export function rng(seed) {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

/** value noise in 3D, smooth, -1 to 1 */
export function noise3(seed = 1) {
  const p = new Uint8Array(512)
  const r = rng(seed)
  const perm = [...Array(256).keys()]
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[perm[i], perm[j]] = [perm[j], perm[i]]
  }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255]
  const val = new Float32Array(256).map(() => r() * 2 - 1)
  const f = (t) => t * t * (3 - 2 * t)
  const at = (x, y, z) => val[p[p[p[x & 255] + (y & 255)] + (z & 255)]]
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
    const xf = f(x - xi), yf = f(y - yi), zf = f(z - zi)
    const l = (a, b, t) => a + (b - a) * t
    return l(
      l(l(at(xi, yi, zi), at(xi + 1, yi, zi), xf), l(at(xi, yi + 1, zi), at(xi + 1, yi + 1, zi), xf), yf),
      l(l(at(xi, yi, zi + 1), at(xi + 1, yi, zi + 1), xf), l(at(xi, yi + 1, zi + 1), at(xi + 1, yi + 1, zi + 1), xf), yf),
      zf,
    )
  }
}
