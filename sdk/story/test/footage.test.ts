// The footage layer: a story told in stock clips, each beat cast to a clip, checked for coverage, range, what's shown,
// one look, the day's order, repeats, solves and effects that grow with the value they follow.
import { expect, test } from "bun:test";
import { checkFootage, credits, footage, footageCut, footageFrames, story, value } from "../src/index.ts";

const s = story({
  title: "overgrowth, small",
  idea: { value: "wild", side: "the city is a forest that forgot", counter: "concrete is forever" },
  values: { wild: value("paved", "wild") },
  facts: {},
  agents: { city: { want: "to keep moving" }, green: { want: "to come back" } },
  world: {
    rush: { who: "city", does: "traffic pours in", routine: true },
    sprout: { who: "green", does: "a sprout splits the asphalt", because: "rush", turns: { wild: 1 } },
    climb: { who: "green", does: "vines climb the columns", because: "sprout", turns: { wild: 2 } },
  },
  tellings: { t: [{ id: "a", shows: ["rush"] }, { id: "b", shows: ["sprout"] }, { id: "c", shows: ["climb"] }] },
});

const src = (id: string) => ({ library: "pexels", id, by: "Andres Daza", licence: "Pexels License", shoot: "2026-05-12" });
const CLIPS = {
  arch: { src: "a.mp4", source: src("1"), seconds: 10, fps: 23.976, size: [3840, 2160], place: "Manhattan Bridge arch", light: "midday", move: "static", has: ["street", "cars"] },
  canal: { src: "b.mp4", source: src("2"), seconds: 10, fps: 23.976, size: [3840, 2160], place: "Canal St", light: "midday", move: "static", has: ["street", "cars"], solve: { mode: "static", error: null, frames: 120, registered: 120 } },
  wall: { src: "c.mp4", source: src("3"), seconds: 10, fps: 23.976, size: [3840, 2160], place: "Wall St", light: "afternoon", move: "static", has: ["columns", "street", "people"], solve: { mode: "rotation", error: 0.4, frames: 120, registered: 118 } },
} as const;

type Shot = Parameters<typeof footage<"wild", never, "city" | "green", "rush" | "sprout" | "climb", never, "t", keyof typeof CLIPS, "street" | "cars" | "columns" | "people">>[1]["shots"][number];
const SHOTS: Shot[] = [
  { id: "s1", beat: "a", clip: "arch", from: 0, seconds: 2.5 },
  { id: "s2", beat: "b", clip: "canal", from: 2, seconds: 5, effects: [{ kind: "sprout", on: "street", cover: 0.05 }] },
  { id: "s3", beat: "c", clip: "wall", from: 1, seconds: 5, effects: [{ kind: "vines", on: "columns", cover: 0.4, from: 0.5 }] },
];
const make = (shots: Shot[] = SHOTS, extra: object = {}) =>
  footage(s, { telling: "t", fps: 24, size: [1920, 1080], follows: "wild", needs: { climb: ["columns"] }, clips: CLIPS, shots, ...extra });
const checks = (ft: unknown) => checkFootage(ft as never).map((f) => f.check);

test("a clean cut: every beat cast, one shoot, the day forward, effects growing with the value", () => {
  expect(checkFootage(make()).filter((f) => f.level !== "note")).toEqual([]);
});

test("coverage: a beat with no shot, and shots out of the telling's order", () => {
  expect(checks(make(SHOTS.slice(0, 2)))).toContain("footage:coverage");
  expect(checks(make([SHOTS[0], SHOTS[2], SHOTS[1]]))).toContain("footage:coverage");
});

test("range: a shot that runs past its clip's end", () => {
  expect(checks(make([SHOTS[0], { ...SHOTS[1], from: 8 }, SHOTS[2]]))).toContain("footage:range");
});

test("shows: the climb needs columns, and Canal St has none", () => {
  expect(checks(make([SHOTS[0], SHOTS[1], { ...SHOTS[2], clip: "canal", from: 0 }]))).toContain("footage:shows");
});

test("surface: vines on columns the clip doesn't show", () => {
  expect(checks(make([SHOTS[0], { ...SHOTS[1], effects: [{ kind: "vines", on: "columns", cover: 0.05 }] }, SHOTS[2]]))).toContain("footage:surface");
});

test("light: an afternoon shot before a midday one runs the day backward, unless it's a flashback", () => {
  const back = [SHOTS[0], { ...SHOTS[2], beat: "b" }, { ...SHOTS[1], beat: "c", clip: "arch" as const, from: 5, effects: [] }];
  expect(checks(make(back))).toContain("footage:light");
  expect(checks(make(back.map((x, i) => (i === 2 ? { ...x, flashback: true } : x))))).not.toContain("footage:light");
});

test("repeat: one moment of a clip shown twice", () => {
  expect(checks(make([SHOTS[0], { ...SHOTS[1], clip: "arch", from: 1, effects: [] }, SHOTS[2]]))).toContain("footage:repeat");
});

test("track: effects laid into a clip with no solve slide on it", () => {
  expect(checks(make([SHOTS[0], { ...SHOTS[1], clip: "arch", from: 3 }, SHOTS[2]]))).toContain("footage:track");
});

test("follows: the value rises into the climb but the effects shrink", () => {
  const f = checkFootage(make([SHOTS[0], { ...SHOTS[1], effects: [{ kind: "moss", on: "street", cover: 0.6 }] }, SHOTS[2]]));
  expect(f.find((x) => x.check === "footage:follows")?.about).toBe("c");
});

test("look: a clip from another shoot is noted; a measured saturation far from the rest is warned", () => {
  const other = { ...CLIPS, wall: { ...CLIPS.wall, source: { ...src("3"), by: "Someone Else" } } };
  expect(checks(make(SHOTS, { clips: other }))).toContain("footage:look");
  const looks = { arch: { ...CLIPS.arch, look: { luma: 0.5, sat: 0.3, warmth: 0.1 } }, canal: { ...CLIPS.canal, look: { luma: 0.5, sat: 0.32, warmth: 0.1 } }, wall: { ...CLIPS.wall, look: { luma: 0.5, sat: 0.9, warmth: 0.1 } } };
  expect(checkFootage(make(SHOTS, { clips: looks }) as never).some((f) => f.check === "footage:look" && f.level === "warn" && f.about === "wall")).toBe(true);
});

test("compile: whole frames end to end, effects in the shot's seconds, credits once per clip", () => {
  const cut = footageCut(make());
  expect(cut.map((c) => [c.at, c.frames])).toEqual([[0, 60], [60, 120], [180, 120]]);
  expect(cut[2].effects[0]).toEqual({ kind: "vines", on: "columns", from: 0.5, until: 5, cover: 0.4 });
  expect(footageFrames(make())).toBe(300);
  expect(credits(make())).toHaveLength(3);
});
