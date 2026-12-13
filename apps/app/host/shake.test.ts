import { describe, expect, test } from "vitest"
import { blockShift, frameMove, type Gray, LEVELS, steady, type Step, zoomFor } from "./shake.ts"

// A clip's shake found and smoothed away (raea docs/timeline.feature TL7k), on frames made from a known camera path.

const W = 320, H = 180
// a seeded texture: a coarse grid of random levels, read between its points
const texture = (() => {
  let s = 99
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff), s / 0x7fffffff)
  const gw = 160, gh = 100, step = 3
  const grid = Float32Array.from({ length: gw * gh }, () => 40 + 180 * rand())
  return (x: number, y: number) => {
    const gx = Math.min(gw - 1.001, Math.max(0, x / step + gw / 2)), gy = Math.min(gh - 1.001, Math.max(0, y / step + gh / 2))
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j
    const at = (a: number, b: number) => grid[b * gw + a]
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy
  }
})()

/** The frame with what the camera sees moved by a turn (radians, about the centre) and then a shift; `box` is a
 *  bright thing at (bx, by) that moves on its own. */
const frame = (turn: number, sx: number, sy: number, box?: { x: number; y: number }): Gray => {
  const c = Math.cos(-turn), s = Math.sin(-turn), data = new Float32Array(W * H)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const qx = i + 0.5 - W / 2 - sx, qy = j + 0.5 - H / 2 - sy
      data[j * W + i] = texture(c * qx - s * qy, s * qx + c * qy)
      if (box && Math.abs(i - box.x) < 14 && Math.abs(j - box.y) < 14) data[j * W + i] = 250 - ((i + j) % 7) * 20
    }
  return { w: W, h: H, data }
}

test("a block's shift is read to a fraction of a pixel", () => {
  const got = blockShift(frame(0, 0, 0), frame(0, 2.3, -1.6), 80, 38)!
  expect(Math.abs(got.dx - 2.3)).toBeLessThan(0.2)
  expect(Math.abs(got.dy + 1.6)).toBeLessThan(0.2)
  expect(got.sure).toBeGreaterThan(0.3)
})

test("a flat block has nothing to follow", () => {
  const flat: Gray = { w: W, h: H, data: new Float32Array(W * H).fill(128) }
  expect(blockShift(flat, flat, 80, 38)).toBeNull()
})

test("a frame's shift and turn are read from its blocks, a thing moving across it left out", () => {
  const turn = (0.6 * Math.PI) / 180
  const m = frameMove(frame(0, 0, 0, { x: 40, y: 30 }), frame(turn, 1.5, -0.8, { x: 52, y: 36 }))
  expect(Math.abs(m.tx - 1.5)).toBeLessThan(0.25)
  expect(Math.abs(m.ty + 0.8)).toBeLessThan(0.25)
  expect(Math.abs(((m.turn - turn) * 180) / Math.PI)).toBeLessThan(0.12)
  expect(m.used).toBeGreaterThan(8)
})

describe("a shaky clip held steady", () => {
  // four seconds at 30 fps: a slow pan, a sway once a second, a shake of a few pixels and a fraction of a degree, a
  // thing crossing it
  const fps = 30, n = 120
  let s = 7
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff), s / 0x7fffffff - 0.5)
  const truth = Array.from({ length: n }, (_, k) => ({ x: 0.5 * k + 6 * Math.sin((2 * Math.PI * k) / fps) + 3 * Math.sin(k * 1.7) + 2 * rand(), y: 2.5 * Math.sin(k * 2.3 + 1) + 2 * rand(), turn: ((0.4 * Math.sin(k * 1.3) + 0.2 * rand()) * Math.PI) / 180 }))
  const frames = truth.map((t, k) => frame(t.turn, t.x, t.y, { x: 20 + k, y: 70 }))
  const moves: Step[] = frames.slice(1).map((f, k) => frameMove(frames[k], f))
  const held = (level: keyof typeof LEVELS) => steady(moves, { w: W, h: H, fps, from: 0, frames: n, level })
  // where the camera's view is once each frame is moved: the truth's shift turned and shifted by the move
  const after = (st: ReturnType<typeof held>) =>
    truth.map((t, k) => {
      const [x, y, deg] = st.at[k], d = (deg * Math.PI) / 180, c = Math.cos(d), si = Math.sin(d)
      return { x: c * t.x - si * t.y + x * W, y: si * t.x + c * t.y + y * H, turn: t.turn + d }
    })
  // the shake: how much the path bends from frame to frame (its second difference), in pixels
  const shake = (p: { x: number; y: number }[]) => Math.sqrt(p.slice(2).reduce((a, q, i) => a + (q.x - 2 * p[i + 1].x + p[i].x) ** 2 + (q.y - 2 * p[i + 1].y + p[i].y) ** 2, 0) / (p.length - 2))
  const turnShake = (p: { turn: number }[]) => Math.sqrt(p.slice(2).reduce((a, q, i) => a + (((q.turn - 2 * p[i + 1].turn + p[i].turn) * 180) / Math.PI) ** 2, 0) / (p.length - 2))

  test("the path read is the camera's, frame by frame", () => {
    // each move against the truth's: the turn between the frames swings the path's shift with it
    const off = moves.map((m, k) => {
      const d = truth[k + 1].turn - truth[k].turn, c = Math.cos(d), s = Math.sin(d)
      return Math.hypot(m.tx - (truth[k + 1].x - (c * truth[k].x - s * truth[k].y)), m.ty - (truth[k + 1].y - (s * truth[k].x + c * truth[k].y)))
    })
    expect(Math.max(...off)).toBeLessThan(0.6)
    expect(off.reduce((a, b) => a + b, 0) / off.length).toBeLessThan(0.2)
  })

  test("each level takes out most of the shake, the most stable the most, and keeps the pan", () => {
    const was = shake(truth)
    const left = (["minimal", "recommended", "most"] as const).map((l) => shake(after(held(l))))
    expect(left[0]).toBeLessThan(was / 3)
    expect(left[1]).toBeLessThan(was / 5)
    expect(left[2]).toBeLessThan(was / 5)
    expect(turnShake(after(held("recommended")))).toBeLessThan(turnShake(truth) / 3)
    // the pan stays: the steadied view still travels most of the way the camera did
    const p = after(held("recommended"))
    expect((p[n - 10].x - p[10].x) / (truth[n - 10].x - truth[10].x)).toBeGreaterThan(0.8)
  })

  test("its zoom keeps the frame's edges out of sight on every frame, and grows with the level's reach", () => {
    const z = (["minimal", "recommended", "most"] as const).map((l) => held(l))
    for (const st of z) for (const m of st.at) expect(zoomFor(m, W / H)).toBeLessThanOrEqual(st.zoom + 1e-6)
    // (a minimal cut leaves the sway in, the most stable holds the picture against it too and zooms the most;
    // recommended is between, near one or the other by how slow the sway is)
    expect(z[0].zoom + 0.01).toBeLessThan(z[2].zoom)
    expect(z[0].zoom).toBeLessThanOrEqual(z[1].zoom + 0.005)
    expect(z[1].zoom).toBeLessThanOrEqual(z[2].zoom + 0.005)
    // and no more than its reach allows
    for (const st of z) expect(st.zoom).toBeLessThan(1 / (1 - 2 * LEVELS[st.level].reach) + 0.12)
  })

  test("read every other frame (a long clip), every frame still has its move, and the frames read are held steady", () => {
    const sparse = frames.filter((_, k) => k % 2 === 0)
    const st = steady(sparse.slice(1).map((f, k) => frameMove(sparse[k], f)), { w: W, h: H, fps, from: 30, frames: n, every: 2, level: "recommended" })
    expect(st.at.length).toBe(n)
    expect(st.from).toBe(30)
    // (a shake between the frames read can't be seen, so it is measured on those)
    const even = <T,>(p: T[]) => p.filter((_, k) => k % 2 === 0)
    expect(shake(even(after(st)))).toBeLessThan(shake(even(truth)) / 4)
  })
})

test("the player's levels are the host's", async () => {
  const { STEADY_LEVELS } = await import("../src/timeline/steadyLevels.ts")
  expect(STEADY_LEVELS.map((l) => [l.kind, l.title])).toEqual(Object.entries(LEVELS).map(([k, v]) => [k, v.title]))
})

test("a still picture needs no zoom; a shift of 5% needs 1/0.9", () => {
  expect(zoomFor([0, 0, 0], 16 / 9)).toBe(1)
  expect(zoomFor([0.05, 0, 0], 16 / 9)).toBeCloseTo(1 / 0.9, 4)
  expect(zoomFor([0, -0.05, 0], 16 / 9)).toBeCloseTo(1 / 0.9, 4)
  expect(zoomFor([0, 0, 2], 16 / 9)).toBeGreaterThan(1.03)
})
