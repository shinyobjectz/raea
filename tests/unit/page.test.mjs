// The page: that it builds, how a matrix is laid out, and where a video stands as it's made, sent back, changed and approved.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { open } from "../../sdk/edit/project.ts";
import { videosOf } from "../../sdk/edit/review.ts";
import { arrange, axes, entries, named, spoken, summary } from "../../ui/arrange.ts";
import { page } from "../../ui/page.ts";
import { clear } from "./clear.mjs";

const root = mkdtempSync(join(tmpdir(), "raea-page-"));
after(() => clear(root));

test("the page builds, and is for a browser", async () => {
  // each by when it last changed, so an old one isn't kept
  assert.match(await (await page("")).text(), /app\.css\?\d+[^]*app\.js\?\d+/);
  const js = await (await page("app.js")).text();
  assert.ok(js.length > 20000 && js.length < 470000, `${js.length} letters`);
  assert.ok(!/node:fs|bun:sqlite/.test(js), "nothing of the server's is in it");
});

test("a matrix: the first factor across, the rest nested down, and one every video shares left out", () => {
  const videos = ["a", "b"].flatMap((opening) =>
    ["x", "y"].flatMap((person) =>
      ["1080x1080", "1080x1920"].map((size) => ({
        id: `${opening}${person}${size}`,
        factors: { type: "ad", opening, person, size },
        versions: [],
        standing: "unmade",
      })),
    ),
  );
  const all = { off: [], hidden: {} },
    m = arrange(videos, all);
  assert.deepEqual(
    axes(videos).map((a) => a.name),
    ["opening", "person", "size"],
  );
  assert.deepEqual([m.columns, m.rows, m.side.map((l) => l.length)], [["a", "b"], 4, [2, 4]]);
  assert.equal(m.side[0][1].size, 2, "a heading covers all its rows");
  assert.ok(m.cells.every((c) => c.videos.length === 1));
  const off = arrange(videos, { ...all, off: ["person"] });
  assert.ok(off.cells.every((c) => c.videos.length === 2) && off.rows === 2);
  assert.equal(arrange(videos, { ...all, hidden: { opening: ["a"] } }).seen.length, 4);
  assert.equal(
    arrange(videos.slice(0, 1), all).cells[0].videos.length,
    1,
    "one video is one square",
  );
  assert.deepEqual(["1080x1920", "1080x1350", "slow"].map(spoken), ["9:16", "4:5", "slow"]);
  assert.equal(summary(videos).text, "Just started");
});

test("where a video stands follows from what was done", async () => {
  const p = open(join(root, "raea.db")),
    sam = { by: "person", who: "sam" },
    agent = { by: "agent", who: "agent" },
    stands = () => videosOf(p).map((v) => v.standing);
  assert.deepEqual(stands(), ["unmade"]);
  const file = join(root, "o.mp4");
  writeFileSync(file, "a video");
  const make = async () => {
      const { parts, pictures } = p.cut();
      return doing(agent, {
        op: "render",
        file: "o.mp4",
        stamp: "",
        head: p.head(),
        for: {},
        length: 1,
        parts,
        pictures,
        files: {},
      });
    },
    doing = async (who, op) => (await p.edit(who, () => [op])).ids[0],
    note = (on) => doing(sam, { op: "note", text: "bigger", shown: 0, for: {}, on });
  const first = await make();
  assert.deepEqual(stands(), ["review"]);
  assert.equal(videosOf(p)[0].versions[0].there, false, "the file isn't the one that was made");
  await doing(sam, { op: "approve", on: first });
  assert.deepEqual(stands(), ["approved"]);
  const said = await note(first);
  assert.deepEqual(stands(), ["changes"], "a comment after a yes sends it back");
  await doing(agent, { op: "answer", note: said, text: "made it bigger" });
  assert.deepEqual(stands(), ["changing"], "answered, and not made again yet");
  const second = await make();
  assert.deepEqual(stands(), ["review"], "a yes to the last one isn't a yes to this one");
  await doing(sam, { op: "approve", on: second });
  assert.deepEqual(stands(), ["approved"]);
  assert.equal(videosOf(p)[0].versions.length, 2);
  p.close();
});

test("what happened is told by the sitting: who did what, to how many videos", () => {
  const at = (id, minute, op, by, who, more) => ({
      id,
      op,
      by,
      who,
      stands: true,
      when: new Date(Date.UTC(2026, 0, 5, 10, minute)).toISOString(),
      for: {},
      ...more,
    }),
    [now, before, ...rest] = entries([
      at(1, 0, "render", "agent", "a", { for: { size: "tall" } }),
      at(2, 1, "render", "agent", "a", { for: { size: "wide" } }),
      at(3, 2, "render", "agent", "a", { for: { size: "wide" } }),
      at(4, 5, "keep", "agent", "a"),
      at(5, 9000, "note", "person", "sam", { text: "bigger" }),
      at(6, 9001, "note", "person", "maya", { text: "slower" }),
      at(7, 9002, "note", "person", "sam", { text: "gone", stands: false }),
    ]);
  assert.deepEqual(rest, []);
  assert.deepEqual(
    before.acts.map((a) => [a.op, a.ids.length, a.videos.length]),
    [["render", 3, 2]],
  );
  assert.deepEqual(now.acts.map((a) => [a.who, a.words]).sort(), [
    ["maya", ["slower"]],
    ["sam", ["bigger"]],
  ]);
  const day = new Date(2026, 0, 7, 9).getTime(),
    on = (d) => named(new Date(2026, 0, d, 23).getTime(), day);
  assert.deepEqual([6, 7, 8, 9, 20].map(on), [
    "Yesterday",
    "Today",
    "Tomorrow",
    "Friday",
    "Jan 20",
  ]);
});
