// A top title (a cut's hook) is placed clear of the faces under it, shrunk before it lies on one (image/crop.ts
// placeTop, used by image/Title.tsx). 12-08, round 78: Elfster's long hook over a face low in the shot was clamped above
// the captions, back onto the face; the stills and the render check refused it twice.
// Run: node test/title-place.ts (prints ok, or FAIL and exits 1)
import { placeTop } from "../image/crop.ts"

const fail = (m: string): never => {
  console.error(`FAIL ${m}`)
  process.exit(1)
}
const H = 1920
const top = 220
const floor = H - 420 - 0.16 * H // 1192.8
const lines = (n: number) => (s: number) => n * 64 * s * 1.1 + 20 * s
const over = (y: number, h: number, f: number[]) => Math.max(0, Math.min(y + h, f[1] + f[3]) - Math.max(y, f[1]))

// room over the face: at the top, full size
let at = placeTop([[400, 600, 280, 300]], top, floor, H, lines(2))
if (!at || at.y !== top || at.scale !== 1) fail(`room over the face: ${JSON.stringify(at)}`)

// the face just under the top zone, the body below it: under the face, full size
at = placeTop([[400, 300, 280, 300]], top, floor, H, lines(2))
if (!at || at.y <= 300 + 400 || at.scale !== 1) fail(`under a high face: ${JSON.stringify(at)}`)

// round 78's case: three lines don't fit over the face, and there's no room under it; smaller, they fit over it
const face: [number, number, number, number] = [380, 560, 300, 330] // padded: 450 .. 1000
at = placeTop([face], top, floor, H, lines(3))
if (!at) fail("no place")
const h = lines(3)(at!.scale)
if (over(at!.y, h, face) > 0) fail(`the hook lies on the face: y ${at!.y}, ${h.toFixed(0)} px tall, scale ${at!.scale}`)
if (at!.scale === 1) fail("three lines at full size can't fit over that face")

// nowhere clear at any size: the smallest, where it covers the least of the face
const big: [number, number, number, number] = [200, 420, 680, 700]
at = placeTop([big], top, floor, H, lines(4))
if (!at || at.scale !== 0.7) fail(`a face filling the frame: ${JSON.stringify(at)}`)
const n = lines(4)(0.7)
const other = at!.y === top ? Math.max(top, Math.min(big[1] + (big[3] * 4) / 3 + 0.02 * H, floor - n)) : top
if (over(at!.y, n, big) > over(other, n, big)) fail(`placed where it covers more of the face: ${JSON.stringify(at)}`)

// no faces: Region places it
if (placeTop([], top, floor, H, lines(1)) !== null) fail("placed without faces")
console.log("ok a hook is placed clear of the faces, shrunk before it lies on one")
