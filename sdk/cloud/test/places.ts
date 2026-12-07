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
{ const f = place(9.5, p, false, fps); (f === null || f / fps < 9.51 || f / fps > 9.52) || fail("a place with no frame inside is never used") }
place(9.5, { in: [], out: [[9.51, 9.52]] }, false, fps) === null || fail("no frame inside: none")
// round 55: Body Shop's start at 147.23, inside an overlap, goes to its place at 148.02-148.04 (frame 4441, 0.803 s on)
place(147.23, { in: [[144.12, 144.14], [148.02, 148.04]], out: [] }, true, fps) === 4441 || fail("start 147.23 -> 148.03, 0.803 s on")
// nothing within REACH (2.5 s), or no places for the take: null (Cut.tsx then keeps the words-only clear)
place(20, p, true, fps) === null || fail("nothing near: null")
// a place 1.6 s off is reached, MARGIN (60 ms) inside its end: 41.94 s -> frame 1258
place(43.6, p, true, fps) === 1258 || fail(`a place 1.6 s off is reached, 60 ms in: ${place(43.6, p, true, fps)}`)
// rounds 56 and 57: Elfster's out at 365.20 s, the first frame of 365.18-365.26, cut "I'm" when the export was heard
// again; a place under 120 ms wide is entered at its middle (365.22 s -> frame 10957, 365.233 s)
place(365.2, { in: [], out: [[365.18, 365.26]] }, false, fps) === 10957 || fail(`365.20 -> ${place(365.2, { in: [], out: [[365.18, 365.26]] }, false, fps)}, not 10957`)
place(20, undefined, true, fps) === null || fail("no places: null")
console.log("ok")
