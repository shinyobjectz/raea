// When words are said, with made-up letters and made-up sound.
import assert from "node:assert/strict";
import { test } from "node:test";
import { path, reach } from "../../sdk/edit/align.ts";
import { holes, loops, pieces } from "../../sdk/edit/listen.ts";
import { tiny } from "../../sdk/edit/tiny.ts";
import { PACKS } from "../../zoo/models.ts";

const OF = new Map([..."abcdefghij"].map((c, i) => [c, i + 2])),
  WIDE = OF.size + 2;
/** What a model would hear: each letter at its step, and nothing in between. */
function letters(steps, said) {
  const at = new Float32Array(steps * WIDE).fill(-12);
  for (let f = 0; f < steps; f++) at[f * WIDE] = -0.01;
  for (const [f, c] of said) {
    at[f * WIDE] = -9;
    at[f * WIDE + 1] = -0.02;
    if (OF.has(c)) at[f * WIDE + OF.get(c)] = -0.02;
  }
  return { of: OF, wide: WIDE, at };
}
const word = (text, from, to = from + 0.02) => ({ text, from, to });

test("words are found by their letters, however wrong their times were", () => {
  const heard = letters(500, [
    [50, "a"],
    [55, "b"],
    [200, "c"],
    [204, "d"],
    [400, "e"],
  ]);
  // the second was said to be before the first, and the last a second and a half early
  assert.deepEqual(path([word("Ab,", 1.4), word("cd", 0.9), word("e.", 6.5)], heard), [
    [50, 55],
    [200, 204],
    [400, 400],
  ]);
});
test("the same letter twice is two letters, and a number is whatever is heard there", () => {
  const heard = letters(300, [
    [40, "a"],
    [44, "a"],
    [100, "z"],
    [160, "b"],
  ]);
  assert.deepEqual(path([word("aa", 0.8), word("$60", 2), word("b", 3.1)], heard), [
    [40, 44],
    [100, 100],
    [160, 160],
  ]);
});
test("a long recording keeps to where each word was said to be, about", () => {
  // the same word every ten seconds: each is its own, not the first one's
  const said = Array.from({ length: 30 }, (_, i) => [i * 500 + 100, "a"]),
    words = said.map(([f]) => word("a", f / 50 + 0.4));
  assert.deepEqual(
    path(words, letters(15000, said)).map(([a]) => a),
    said.map(([f]) => f),
  );
});
test("a word reaches as far as its sound, and two that run together part where it's quietest", () => {
  const x = new Float32Array(16000 * 3).fill(0).map((_, i) => Math.sin(i * 7.3) * 0.0005),
    loud = (from, to, much = 0.3) => {
      for (let i = from * 16000; i < to * 16000; i++) x[i | 0] = Math.sin(i * 0.2) * much;
    };
  loud(0.9, 1.3);
  loud(1.3, 1.34, 0.05);
  loud(1.34, 1.8);
  const [a, b] = reach(
    x,
    [word("one", 1), word("two", 1.5)],
    [
      [50, 60],
      [70, 85],
    ],
  );
  for (const [is, is_] of [
    [a.from, 0.9],
    [a.to, 1.32],
    [b.from, 1.32],
    [b.to, 1.8],
  ])
    assert.ok(Math.abs(is - is_) < 0.03, `${is} is about ${is_}`);
});
test("going round in circles is told from saying something twice", () => {
  const of = (t) => loops(t.split(" "));
  assert.ok(of("okay so um so um so um so um so um so um"));
  assert.ok(
    of("that is great and that is great and that is great and that is great and that is great and"),
  );
  assert.ok(!of("no no no only before only before"));
  assert.ok(!of("blah blah blah that's a great that's a great name"));
});

test("talk that no words came of is found, and quiet or a cough isn't", () => {
  const talk = [
    [0, 4],
    [10, 14],
    [20, 20.5],
  ];
  // the last word before the hole is said to go on through it
  assert.deepEqual(holes([word("one", 0.5, 1), word("two", 1.2, 9)], talk, 30), [[2.2, 30]]);
  assert.deepEqual(
    holes(
      [word("one", 0, 1), word("two", 1.5, 3.8), word("three", 9.5, 10), word("four", 14, 15)],
      talk,
      30,
    ),
    [
      [2.5, 9.5],
      [10, 14],
    ],
  );
  assert.deepEqual(holes([], [[20, 20.5]], 30), []);
});

test("a long sound is always parted, whatever its length, and nothing of it is lost", () => {
  for (const long of [100001, 100002, 316533]) {
    const all = [...pieces(new Float32Array(long).fill(0.1), Math.round(long * 0.67))];
    assert.equal(all.length, 2);
    assert.equal(all[0][1].length + all[1][1].length, long);
  }
});

test("each language is heard by one file, and where nobody talks none is fetched", async () => {
  const all = Object.values(PACKS).flatMap(([of]) => of.split(" "));
  assert.equal(new Set(all).size, all.length);
  let n = 1;
  const noise = Float32Array.from({ length: 5 * 16000 }, () => {
    n = (n * 48271) % 2147483647;
    return (n / 2147483647 - 0.5) * 0.4;
  });
  assert.deepEqual(await tiny(noise), []);
});
