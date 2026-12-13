import { describe, expect, test } from "vitest"
import { aboutAxis, add, AXES, basis, conj, qmulOf, rotated, toLocal, turnedInParent, between, corners, dollied, eulerOf, eye, framed, keyPoints, mul, type Orbit, type Plane, planeMap, type Px, quatOf, slid, through, travelled, turned, turnedAbout, type Vec3, walked } from "./math"
import { shifted } from "./host"

/** A pinhole camera at the orbit, as the stage draws: a point's place on a w x h picture, null behind it. */
function project(o: Orbit, p: Vec3, w = 1280, h = 720, fov = 0.7854): Px | null {
  const { right, up, forward } = basis(o)
  const d: Vec3 = [p[0] - eye(o)[0], p[1] - eye(o)[1], p[2] - eye(o)[2]]
  const z = d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2]
  if (z <= 0.01) return null
  const f = h / 2 / Math.tan(fov / 2)
  return [w / 2 + ((d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / z) * f, h / 2 - ((d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / z) * f]
}

const O: Orbit = { yaw: 0.6, pitch: 0.5, distance: 8, target: [0, 0.5, 0] }

describe("a plane of the scene on the picture", () => {
  const ground: Plane = { origin: [1, 0, -1], u: mul(AXES[0], 2), v: mul(AXES[2], 2) }
  const map = planeMap(ground, corners(ground).map((c) => project(O, c)))!
  test("a pixel reads as the point of the plane drawn there, exactly, under perspective", () => {
    for (const p of [[3.3, 0, 2.1], [-4, 0, -2.5], [0.2, 0, 6]] as Vec3[]) {
      const px = project(O, p)!
      const back = map.toWorld(px[0], px[1])
      expect(back[0]).toBeCloseTo(p[0], 6)
      expect(back[1]).toBeCloseTo(0, 6)
      expect(back[2]).toBeCloseTo(p[2], 6)
    }
  })
  test("and a point of the plane is drawn where the camera draws it", () => {
    const px = project(O, [2, 0, 3])!
    const [a, b] = [(2 - 1) / 2, (3 + 1) / 2]
    expect(map.toPx(a, b)[0]).toBeCloseTo(px[0], 6)
    expect(map.toPx(a, b)[1]).toBeCloseTo(px[1], 6)
  })
  test("a plane seen edge-on, or with a corner behind the camera, has no map", () => {
    const flat: Orbit = { ...O, pitch: 0, target: [0, 0, 0] }
    expect(planeMap(ground, corners({ ...ground, origin: [0, 0, 0] }).map((c) => project(flat, c)))).toBeNull()
    expect(planeMap(ground, [null, [0, 0], [1, 0], [1, 1]])).toBeNull()
  })
  test("a drag along an axis is metres along it, whatever the lens", () => {
    // the plane a gizmo's x axis lies in, at a part's origin
    const at: Vec3 = [1, 0.5, 2]
    const L = 1.3
    const xy: Plane = { origin: at, u: mul(AXES[0], L), v: mul(AXES[1], L) }
    for (const fov of [0.4, 0.7854, 1.4]) {
      const m = planeMap(xy, corners(xy).map((c) => project(O, c, 1280, 720, fov)))!
      const from = project(O, at, 1280, 720, fov)!
      const to = project(O, add(at, [0.42, 0, 0]), 1280, 720, fov)!
      expect((m.toPlane(to[0], to[1])[0] - m.toPlane(from[0], from[1])[0]) * L).toBeCloseTo(0.42, 6)
    }
  })
})

describe("the free camera", () => {
  test("turning keeps its distance; pitch stops short of straight up", () => {
    const t = turned(O, 640, -5000, 1280, 720)
    expect(t.yaw).toBeCloseTo(O.yaw - Math.PI / 2)
    expect(t.pitch).toBe(-1.5)
    expect(t.distance).toBe(O.distance)
  })
  test("a slide moves the target across the view, not along it", () => {
    const s = slid(O, 100, 0, 0.01)
    const { forward, right } = basis(O)
    const d: Vec3 = [s.target[0] - O.target[0], s.target[1] - O.target[1], s.target[2] - O.target[2]]
    expect(d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2]).toBeCloseTo(0)
    expect(d[0] * right[0] + d[1] * right[1] + d[2] * right[2]).toBeCloseTo(-1)
  })
  test("walking ahead goes the way the camera faces, along the ground", () => {
    const wk = walked(O, 2, 0, 0)
    expect(wk.target[1]).toBe(O.target[1])
    const before = Math.hypot(eye(O)[0] - 0, eye(O)[2] - 0)
    // it is nearer the point it was looking at, level with where it was
    expect(Math.hypot(eye(wk)[0], eye(wk)[2])).toBeLessThan(before)
    expect(eye(wk)[1]).toBeCloseTo(eye(O)[1])
  })
  test("the wheel never passes through the target or out of reach", () => {
    expect(dollied({ ...O, distance: 0.06 }, -5000).distance).toBe(0.05)
    expect(dollied(O, 5000, 20).distance).toBe(20)
  })
  test("framing a thing puts it at the middle, and a flight ends where it was sent", () => {
    const f = framed(O, [3, 1, 2], 0.5)
    expect(project(f, [3, 1, 2])![0]).toBeCloseTo(640)
    expect(between(O, f, 1)).toEqual(f)
    // the short way round
    expect(between({ ...O, yaw: 3 }, { ...O, yaw: -3 }, 0.5).yaw).toBeCloseTo(Math.PI, 1)
  })
})

describe("a part inside a group that moves it", () => {
  // a parent turned a quarter about y and twice the size: its matrix in the world, column by column
  const q = aboutAxis(1, Math.PI / 2)
  const cols = [rotated(q, [2, 0, 0]), rotated(q, [0, 2, 0]), rotated(q, [0, 0, 2])]
  const parent = [...cols[0], 0, ...cols[1], 0, ...cols[2], 0, 5, 0, 0, 1]
  test("a step in the world is the step in its parent's space that takes it there", () => {
    const local = toLocal(parent, [0, 0, -1])
    // the parent's x points down the world's -z, at twice the size: half a unit along it
    expect(local[0]).toBeCloseTo(0.5)
    expect(local[1]).toBeCloseTo(0)
    expect(local[2]).toBeCloseTo(0)
    expect(toLocal(null, [1, 2, 3])).toEqual([1, 2, 3])
  })
  test("a turn about a world axis is written as the turn in its parent's space", () => {
    const local = aboutAxis(0, 0.3)
    const world = qmulOf(q, local)
    const next = turnedInParent(world, local, 2, 0.4)
    // back in the world it is the old turn, then 0.4 about the world's z
    const got = qmulOf(q, next)
    const want = qmulOf(aboutAxis(2, 0.4), world)
    expect(Math.abs(got[0] * want[0] + got[1] * want[1] + got[2] * want[2] + got[3] * want[3])).toBeCloseTo(1)
    expect(conj(q)[1]).toBeCloseTo(-q[1])
  })
})

describe("rotations and paths", () => {
  test("a turn about a world axis is that turn", () => {
    const e = turnedAbout([0, 0.3, 0], 1, 0.4)
    const [a, b] = [quatOf(e), quatOf([0, 0.7, 0])]
    expect(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])).toBeCloseTo(1)
    expect(eulerOf(quatOf([0.2, -0.4, 0.9]))[1]).toBeCloseTo(-0.4)
  })
  test("keys on some axes are points on all three", () => {
    const pts = keyPoints({ x: [[0, -2], [60, 2]], y: [[0, 1], [30, 2]] }, [9, 9, 5])
    expect(pts).toEqual([
      { frame: 0, point: [-2, 1, 5] },
      { frame: 30, point: [0, 2, 5] },
      { frame: 60, point: [2, 2, 5] },
    ])
  })
  test("the path travelled follows each axis's own curve between its keys", () => {
    const line = travelled({ x: { keys: [[0, 0], [10, 10]], ease: "linear" }, y: { keys: [[0, 0], [10, 10]], ease: "in-quad" } }, [0, 0, 7], 10)
    expect(line).toHaveLength(11)
    expect(line[5][0]).toBeCloseTo(5)
    expect(line[5][1]).toBeCloseTo(2.5)
    expect(line[5][2]).toBe(7)
    expect(line[10]).toEqual([10, 10, 7])
  })
  test("a smooth line passes through every point", () => {
    const pts: Px[] = [[0, 0], [10, 5], [20, 0], [30, 8]]
    const line = through(pts, 4)
    for (const p of pts) expect(line.some((q) => Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9)).toBe(true)
  })
  test("a key's stamps move down with the file's lines, the other files' stay", () => {
    expect(shifted("room.tsx:12:7#2|room.tsx:40:5|film.tsx:8:9", "/p/room.tsx", 1)).toBe("room.tsx:13:7#2|room.tsx:41:5|film.tsx:8:9")
  })
})
