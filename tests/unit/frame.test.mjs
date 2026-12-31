import { expect, test } from "bun:test";
import { frame } from "../../library/core/frame.ts";

/** A square picture with one block in it. */
const draw = (behind, block, [l, t, r, b], side = 64) => {
  const px = new Uint8ClampedArray(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const [x, y] = [i % side, Math.floor(i / side)],
      c = x >= l && x < r && y >= t && y < b ? block : behind;
    px.set(typeof c === "function" ? c(x, y) : c, i * 4);
  }
  return frame(px, side, side, side);
};
const by = (f) => Number(/scale\(([\d.]+)/.exec(f.how)[1]),
  black = [0, 0, 0, 255],
  clear = [0, 0, 0, 0];

test("a logo sits on its own background, with the same air around it however it came", () => {
  // a mark that runs to its edges is brought in, and one with too much room is brought out
  const disc = (x, y) => (Math.hypot(x - 31.5, y - 31.5) < 32 ? black : clear),
    bare = draw(disc, black, [0, 0, 0, 0]),
    lost = draw([255, 240, 0, 255], black, [24, 24, 40, 40]);
  expect([bare.on, by(bare)]).toEqual(["#fff", 0.62]);
  expect(lost.on).toBe("rgb(255 240 0)");
  expect(by(lost) * 0.25).toBeCloseTo(0.62, 2);
  // a word is as wide as fits, and a mark off to one side goes to the middle
  const word = draw(clear, black, [0, 28, 32, 36]);
  expect(by(word) * 0.5).toBeCloseTo(0.8, 2);
  expect(word.how).toContain("translate(25.0%, 0.0%)");
  expect(draw(clear, [255, 255, 255, 255], [8, 8, 56, 56]).on).toBe("#171717");
  // a photo is left as it is
  expect(draw((x, y) => [x * 4, y * 4, 90, 255], black, [0, 0, 0, 0])).toEqual({});
});
