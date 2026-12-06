// The staging layer: framing checks (edge, face, things and bodies in front), held things (grip, reach) and checks run
// on a made performance rather than the blocking's guess.
import { expect, test } from "bun:test";
import { checkStaging, staging, story, Timeline, type Performed } from "../src/index.ts";

const s = story({
  title: "one beat",
  idea: { value: "calm", side: "she waits", counter: "she runs" },
  values: { calm: { from: "afraid", to: "calm" } as never },
  facts: { note: "the note says stay" },
  agents: { ann: { want: "to stay", role: "hero" } },
  world: { waits: { who: "ann", does: "waits by the door" } },
  tellings: { t: [{ id: "b", shows: ["waits"] }] },
} as never);

/** ann at the origin facing +z (eyes 1.58 m), one 3 s shot of her; `cam` and `things` vary per test */
const stage = (cam: { at: [number, number, number]; look: [number, number, number]; lens: number }, size = "MCU", things = {}, action: unknown[] = []) =>
  staging(s as never, {
    telling: "t", fps: 24, aspect: 16 / 9,
    marks: { home: [0, 0] },
    cast: { ann: { at: "home", facing: 0, height: 1.7 } },
    things,
    shots: [{ id: "a", beat: "b", seconds: 3, size, subject: "ann", camera: cam, action: [{ who: "ann", does: "waits", at: 0, until: 3 }, ...action] }],
  } as never);
const checks = (st: unknown, o = {}) => checkStaging(st as never, o).map((f) => f.check);
const FRONT = { at: [0, 1.58, 1.3] as [number, number, number], look: [0, 1.58, 0] as [number, number, number], lens: 85 };

test("a close shot from in front is clean: face seen, eyes away from the edge", () => {
  const c = checks(stage(FRONT));
  expect(c).not.toContain("shot:face");
  expect(c).not.toContain("shot:edge");
  expect(c).not.toContain("shot:subject");
});

test("face: a close shot from behind sees the back of the head", () => {
  expect(checks(stage({ ...FRONT, at: [0, 1.58, -1.3] }))).toContain("shot:face");
});

test("edge: eyes riding the bottom of the frame for the whole shot", () => {
  expect(checks(stage({ ...FRONT, look: [0, 1.71, 0] }))).toContain("shot:edge"); // 85 mm at 1.3 m: half the frame is 0.155 m, so 0.13 m low sits at 0.84
});

test("a thing held up in front of the face hides it; grip and reach place it from the hands", () => {
  const things = { box: { at: "home", size: 0.7, grip: 0.5, reach: 0.25 } };
  const st = stage(FRONT, "MCU", things, [{ who: "ann", holds: "box", at: 0 }]);
  const tl = new Timeline(st as never), a = tl.agent("ann", 1), b = tl.thing("box", 1);
  expect(b.heldBy).toBe("ann");
  expect(b.at[1]).toBeCloseTo(a.hands[1] + 0.35, 5);
  expect(b.at[2]).toBeCloseTo(a.hands[2] + 0.25, 5);
  const low = stage(FRONT, "MCU", { box: { ...things.box, grip: -0.6 } }, [{ who: "ann", holds: "box", at: 0 }]);
  expect(checks(st)).toContain("shot:subject");
  expect(checks(low)).not.toContain("shot:subject");
});

test("performed: the checks see the made body, not the blocking's", () => {
  // the blocking stands her up; the made performance has her crouched low, her eyes out of the bottom of the frame
  const performed: Performed = { ann: () => ({ at: [0, 0, 0], facing: 0, eyes: [0, 0.6, 0.1] }) };
  expect(checks(stage(FRONT))).not.toContain("shot:subject");
  expect(checks(stage(FRONT), { performed })).toContain("shot:subject");
});

test("scale: a held thing over a quarter of its holder's height is flagged, unless it is meant big", () => {
  const held = (big?: boolean) => checks(stage(FRONT, "MCU", { lantern: { at: [0, 1, 0.3], size: 0.7, big } }, [{ who: "ann", holds: "lantern", at: 0 }]));
  expect(held()).toContain("shot:scale");
  expect(held(true)).not.toContain("shot:scale");
  expect(checks(stage(FRONT, "MCU", { lantern: { at: [0, 1, 0.3], size: 0.4 } }, [{ who: "ann", holds: "lantern", at: 0 }]))).not.toContain("shot:scale");
});

test("arc: an orbit swings round the look point at its distance, never through it", () => {
  const st = stage(FRONT, "MCU");
  (st as any).shots[0] = { ...(st as any).shots[0], arc: 180 };
  const tl = new Timeline(st as never);
  for (const t of [0, 0.75, 1.5, 2.25, 2.99]) {
    const v = tl.view(t), d = Math.hypot(v.eye[0] - v.look[0], v.eye[2] - v.look[2]);
    expect(Math.abs(d - 1.3)).toBeLessThan(1e-6);
  }
  expect(tl.view(2.999).eye[2]).toBeLessThan(-1.29); // half way round: behind her
});
