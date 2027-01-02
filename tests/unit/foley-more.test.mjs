// The second bank of sounds, which lies beside the first and is numbered apart from it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { catalog, collection } from "../../sdk/edit/foley/library.ts";
import { excerpt, openPalette } from "../../sdk/edit/foley/perform.ts";
import { clear, folder } from "./clear.mjs";

const plan = (...cuts) => [{ layers: cuts.map((cut) => ({ cut, at: 0, db: 0, rate: 1 })) }];

test("a sound from each end of the second bank is as long and as loud as it says", async () => {
  const { file, palette } = collection(),
    { first, count } = palette.more,
    cuts = [0, first, first + (count >> 1), first + count - 1],
    kit = await openPalette(file, plan(...cuts), palette);
  for (const c of cuts) {
    const [, n, attack, , peak, rms] = palette.cuts[c],
      x = excerpt(kit, c),
      // the loudest 20 ms of it
      heard = Math.sqrt(
        Math.max(
          ...Array.from(
            { length: Math.ceil(n / 240) },
            (_, i) => x.slice(i * 240, i * 240 + 960).reduce((s, v) => s + v * v, 0) / 960,
          ),
        ),
      );
    assert.equal(x.length, n);
    assert.ok(attack < n && peak < n);
    assert.ok(Math.abs(20 * Math.log10(heard / rms)) < 2, `${c}: ${heard} against ${rms}`);
  }
});

test("names are told apart, and every one of them has a take", () => {
  const { palette } = collection(),
    names = palette.materials.map((m) => m.name.toLowerCase());
  assert.equal(new Set(names).size, names.length);
  for (const m of palette.materials) {
    assert.ok(m.cuts.length, m.name);
    for (const c of m.cuts) assert.ok(palette.cuts[c], m.name);
  }
});

test("a recording saved with a plan keeps its number, and a built-in sound's is never taken", () => {
  const { root, put } = folder("foley-more");
  put("mine.wav", "");
  put("library.json", JSON.stringify({ Mine: ["mine.wav"] }));
  const open = (saved) => collection("builtin", [root + "/library.json"], saved).palette,
    fresh = open(),
    [[id, { key }]] = fresh.recordings,
    taken = fresh.more.first;
  assert.ok(id >= taken + fresh.more.count);
  // 0.3.2 numbered a project's own from straight after the first bank
  assert.deepEqual([...open({ 674: key }).recordings.keys()], [674]);
  assert.notEqual([...open({ [taken]: key }).recordings.keys()][0], taken);
  clear(root);
});

test("words find sounds, the nearest first, and a miss is called a guess", () => {
  assert.equal(catalog(undefined, undefined, "dog barking")[0].name, "Dog bark");
  assert.equal(catalog(undefined, undefined, "qwertyuiop").length, 0);
  const { root } = folder("foley-miss"),
    { notes } = JSON.parse(
      execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../sdk/cli.mjs", import.meta.url)),
          "foley",
          "--note",
          "qwertyuiop",
          "--takes",
          "1",
          "--json",
          "--out",
          root + "/out",
        ],
        { cwd: root, encoding: "utf8" },
      ),
    );
  assert.match(notes.join(" "), /only a guess/);
  clear(root);
});
