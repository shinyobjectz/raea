// A clip's in and out moved into the places its take may start and end (image/places.ts, used by image/Cut.tsx's
// clearEdges), as frames of the edit. 12-07, round 54: the word-only snap left six cut words in Dutch's cuts; the
// render check's own rule, run on each take ahead (raea check TAKE -o NAME.points.json), names where they go.
// Run: node test/places.ts (prints ok, or FAIL and exits 1)
import { place, type Places } from "../image/places.ts"

const fail = (m: string): never => {
  console.error(`FAIL ${m}`)
  process.exit(1)
}
const p: Places = { in: [[36.46, 36.52], [40, 42]], out: [[6.82, 6.86], [6.98, 7.04], [9.51, 9.52]] }
const fps = 30
// round 54's points: Interview2's start at 36.23 goes into its place at 36.46-36.52, on a frame inside it
const a = place(36.23, p, true, fps)
a !== null && a / fps >= 36.46 && a / fps <= 36.52 || fail(`start 36.23 -> ${a && a / fps}, not inside 36.46-36.52`)
// an end goes to the nearest end place: 6.73 -> 6.82-6.86 (a frame inside: 205 = 6.833)
place(6.73, p, false, fps) === 205 || fail(`end 6.73 -> frame ${place(6.73, p, false, fps)}, not 205`)
// a point inside a place stays on its own frame
place(41, p, true, fps) === 1230 || fail("a start inside a place stays")
// a place no frame falls in is passed over (9.50-9.51 holds no 1/30 s frame)
place(9.5, p, false, fps) === 205 || place(9.5, p, false, fps) === null || fail("a place with no frame inside is never used")
place(9.5, { in: [], out: [[9.51, 9.52]] }, false, fps) === null || fail("no frame inside: none")
// nothing within 0.8 s, or no places for the take: null (Cut.tsx then keeps the words-only clear)
place(20, p, true, fps) === null || fail("nothing near: null")
place(20, undefined, true, fps) === null || fail("no places: null")
console.log("ok")
