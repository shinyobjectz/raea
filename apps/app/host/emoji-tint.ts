// A 3D emoji tinted to any colour (Shane 11-15: "make sure tint is a full picker not just tint by this color"): the
// emoji pipeline's "tint" look (shinyobjectz/Splatoto web/recolor.js, the same as its tools/recolor.py) on a finished
// atlas, using its parts map (<code>_parts.webp, in the same cells): per pixel, red is how much is the body, green
// the dark features (eyes, mouth), blue the whites, and the rest accent. Only the body moves: its mean colour goes to
// the target in CIELAB and each pixel keeps its offset from that mean (lightness squeezed toward the ends, chroma
// scaled, hue spread narrowed), so the shading and highlights carry over and the eyes and whites stay as they were.
// Pure: RGBA bytes in, RGBA bytes out (host/emoji3d.ts decodes and encodes with sharp).

export type Lab = [number, number, number]

// sRGB (0..1) <-> CIELAB, D65
const lin = (c: number) => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92)
const gam = (c: number) => (c > 0.0031308 ? 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055 : 12.92 * c)
const fwd = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
const inv = (f: number) => (f ** 3 > 0.008856 ? f ** 3 : (f - 16 / 116) / 7.787)

export function toLab(r: number, g: number, b: number): Lab {
  const R = lin(r)
  const G = lin(g)
  const B = lin(b)
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047
  const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883
  const fx = fwd(x)
  const fy = fwd(y)
  const fz = fwd(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

export function toRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116
  const fx = fy + a / 500
  const fz = fy - b / 200
  const x = inv(fx) * 0.95047
  const y = inv(fy)
  const z = inv(fz) * 1.08883
  const R = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z
  const G = -0.969266 * x + 1.8760108 * y + 0.041556 * z
  const B = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z
  return [gam(R), gam(G), gam(B)].map((v) => Math.min(1, Math.max(0, v))) as [number, number, number]
}

/** "#rrggbb" (or "rrggbb") as Lab */
export function hexLab(hex: string): Lab {
  const h = hex.replace("#", "")
  return toLab(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255)
}

const wrap = (h: number) => ((((h + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const polar = (L: number, C: number, H: number): Lab => [L, C * Math.cos(H), C * Math.sin(H)]

/** One body colour moved: the body's mean `m` goes to `t`, the colour keeping its offset from the mean. */
function move(L: number, C: number, H: number, m: Lab, t: Lab): Lab {
  const mC = Math.hypot(m[1], m[2])
  const mH = Math.atan2(m[2], m[1])
  const tC = Math.hypot(t[1], t[2])
  const tH = Math.atan2(t[2], t[1])
  const dL = L - m[0]
  const k = dL > 0 ? (100 - t[0]) / Math.max(100 - m[0], 1) : t[0] / Math.max(m[0], 1)
  const nL = t[0] + dL * clamp(k, 0.3, 1.6)
  // a near-grey body: coloured evenly instead of its noise scaled up
  if (mC < 12) return polar(nL, tC, tH)
  return polar(nL, C * (tC / mC), tH + wrap(H - mH) * 0.35)
}

/** The body's mean colour, measured from the atlas: Lab averaged over pixels by body weight x alpha (every 4th pixel). */
export function bodyLab(atlas: Uint8Array, parts: Uint8Array): Lab {
  let s = 0
  let L = 0
  let A = 0
  let B = 0
  for (let i = 0; i < atlas.length; i += 16) {
    const w = (parts[i] / 255) * (atlas[i + 3] / 255)
    if (w < 0.05) continue
    const lab = toLab(atlas[i] / 255, atlas[i + 1] / 255, atlas[i + 2] / 255)
    s += w
    L += w * lab[0]
    A += w * lab[1]
    B += w * lab[2]
  }
  return s ? [L / s, A / s, B / s] : [70, 0, 0]
}

/** The atlas (RGBA) tinted to `target` in place: each pixel's body share moved, its features, whites and accent kept.
 *  `body`: the body's mean colour (the library's index has it as body_lab), else measured. */
export function tint(atlas: Uint8Array, parts: Uint8Array, target: Lab, body?: Lab): Uint8Array {
  const m = body ?? bodyLab(atlas, parts)
  for (let i = 0; i < atlas.length; i += 4) {
    if (atlas[i + 3] === 0) continue
    const wb = parts[i] / 255
    if (wb < 0.004) continue
    const lab = toLab(atlas[i] / 255, atlas[i + 1] / 255, atlas[i + 2] / 255)
    const rest = Math.max(0, 1 - wb - parts[i + 1] / 255 - parts[i + 2] / 255) + parts[i + 1] / 255 + parts[i + 2] / 255
    const v = move(lab[0], Math.hypot(lab[1], lab[2]), Math.atan2(lab[2], lab[1]), m, target)
    // the body's share takes the moved colour, the rest (features, whites, accent) keeps its own
    const sw = wb + rest
    const rgb = toRgb((wb * v[0] + rest * lab[0]) / sw, (wb * v[1] + rest * lab[1]) / sw, (wb * v[2] + rest * lab[2]) / sw)
    atlas[i] = Math.round(rgb[0] * 255)
    atlas[i + 1] = Math.round(rgb[1] * 255)
    atlas[i + 2] = Math.round(rgb[2] * 255)
  }
  return atlas
}
