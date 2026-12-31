import { expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { copies, keep, like, near } from "../../sdk/alike.ts";
import { muddled, overlap } from "../../sdk/edit/learned.ts";
import { open, start } from "../../sdk/edit/project.ts";
import { ffmpeg } from "../../sdk/ffmpeg.ts";
import { gather, OURS } from "../../sdk/identity.ts";
import { gate } from "../../sdk/outside.ts";
import { clear, folder, lend } from "./clear.mjs";

test("an ad's copies are found, and something posted twice isn't one", () => {
  const v = (...x) => Float32Array.from(x),
    seen = new Map([
      ["ads-1", v(100, 0, 5)],
      ["ads-2", v(99, 4, 5)],
      ["ads-3", v(0, 100, 0)],
      ["tiktok-1", v(100, 0, 5)],
      ["tiktok-2", v(100, 0, 5)],
    ]),
    posts = [...seen.keys(), "ads-4"].map((id) => ({ id, on: id.split("-")[0] }));
  expect(near(v(1, 0), v(2, 0))).toBeCloseTo(1);
  expect([...copies(posts, seen)]).toEqual([["ads-2", "ads-1"]]);
});

test("two factors that say the same are told apart from two that don't", () => {
  const posts = Array.from({ length: 60 }, (_, i) => ({
      opening: ["joke", "price", "dog"][i % 3],
      mood: ["funny", "plain", "sweet"][i % 3],
      voice: ["news", "friend"][i % 2],
    })),
    research = posts.map((factors) => ({ factors })),
    means = (...l) => Object.fromEntries(l.map((v) => [v, {}])),
    known = {
      opening: means("joke", "price", "dog", "screen"),
      mood: means("funny", "plain", "sweet"),
      voice: means("news", "friend"),
    };
  expect(overlap(posts, "opening", "mood")).toBeGreaterThan(0.95);
  expect(overlap(posts, "opening", "voice")).toBeLessThan(0.1);
  expect(muddled({ research, meanings: known, own: {} })).toEqual([
    "opening=screen has 0 posts: it takes three to be worth a value of its own",
    expect.stringMatching(/^opening and mood mostly say the same/),
  ]);
  // one of its values is in already, and the others wait for a person's yes
  const { mood, ...rest } = known;
  expect(
    muddled({
      research,
      meanings: { ...rest, mood: means("funny") },
      proposed: { research: [], meanings: { mood } },
      own: { "a.mp4": { opening: "screen" } },
    }),
  ).toEqual([
    "opening and mood mostly say the same (1.00 of 1): keep the one that's more use to somebody planning a video, or make one of them",
  ]);
});

test("the index says the same as reading them all, and is only ever the workspace's own", async () => {
  const { root, put } = folder("alike"),
    line = (id, ...v) => `${id},${Buffer.from(Int8Array.from(v).buffer).toString("base64")}\n`,
    kept = new Map(),
    asked = [],
    back = lend({ TURBOPUFFER_API_KEY: undefined, RAEA_OUTSIDE: undefined }),
    others = Bun.serve({
      port: 0,
      async fetch(req) {
        const { pathname } = new URL(req.url),
          is = await req.json();
        asked.push(pathname);
        if (!pathname.endsWith("/query")) {
          for (const r of is.upsert_rows) kept.set(r.id, r);
          return Response.json({ status: "OK" });
        }
        const [, [[, , folders], [, , kind]]] = is.filters,
          rows = [...kept.values()]
            .filter((r) => folders.includes(r.folder) && r.kind === kind)
            .sort((a, b) => near(is.rank_by[2], b.vector) - near(is.rank_by[2], a.vector));
        return Response.json({ rows: rows.slice(0, is.limit).map(({ post }) => ({ post })) });
      },
    });
  try {
    // b looks nothing like a, but says what a says
    const looks = [line("a", 100, 0), line("b", 0, 100), line("c", 90, 20), line("d", 50, 50)],
      says = [line("a+said", 5, 100), line("b+said", 6, 100)],
      here = dirname(put("pond/research/duck/alike.csv", [...looks, ...says].join(""))),
      there = dirname(put("field/research/goat/alike.csv", line("e", 100, 1)));
    const read = await like("a", [here]);
    expect(read).toEqual(["b", "c", "d"]);
    Object.assign(process.env, {
      RAEA_OUTSIDE: `${others.url}`.replace(/\/$/, ""),
      TURBOPUFFER_API_KEY: "test",
    });
    for (const d of [here, there, here]) await keep(d);
    expect(kept.size).toBe(7);
    expect(await like("a", [here])).toEqual(read);
    expect(await like("a", [here], undefined, 2)).toEqual(["b", "c"]);
    expect(new Set(asked)).toEqual(new Set(["/index/raea-mine", "/index/raea-mine/query"]));
    const door = gate("pond"),
      to = (path, method = "POST") =>
        door(
          new Request(`http://door/index/${path}`, {
            method,
            ...(method === "POST" && { body: "{}" }),
          }),
        );
    for (const path of ["raea-field/query", "../raea-field", "query/../raea-field", ""])
      expect((await to(path)).status).toBe(404);
    expect((await to("query", "GET")).status).toBe(404);
  } finally {
    back();
    others.stop(true);
    clear(root);
  }
});

test("footage is found by what's said and seen every ten seconds, and nothing is looked at twice", async () => {
  const { root, put } = folder("moments"),
    space = join(root, "pond");
  let asked = 0;
  // a picture is nothing like any words; words are alike when they have a letter in common
  const brain = Bun.serve({
    port: 0,
    async fetch(req) {
      const { input } = await req.json();
      asked += input.length;
      return Response.json({
        data: input.map(({ content: [c] }) => ({
          embedding:
            c.type === "text"
              ? ["duck", "goat", "newt"].map((w) => +c.text.includes(w)).concat(0)
              : [0, 0, 0, 1],
        })),
      });
    },
  });
  const back = lend({
    RAEA_OUTSIDE: `${brain.url}`.replace(/\/$/, ""),
    OPENROUTER_API_KEY: "test",
    TURBOPUFFER_API_KEY: undefined,
  });
  try {
    put("pond/space.md", "---\nname: Pond\n---\n");
    put("pond/one/brief.md", "One video.\n");
    const clip = join(space, "clip.mp4");
    await ffmpeg([
      ..."-f lavfi -i color=red:s=64x64:r=10:d=25 -f lavfi -i anullsrc=r=48000 -t 25".split(" "),
      ..."-c:v libx264 -preset ultrafast -c:a aac".split(" "),
      clip,
    ]);
    put(
      "pond/clip.words.json",
      JSON.stringify([
        { text: "duck", from: 2, to: 2.5 },
        { text: "goat", from: 12, to: 12.5 },
      ]),
    );
    const p = open(start(join(space, "one")), join(space, "one"));
    await p.add(clip, { shots: false });
    p.close();
    await gather(space);
    // three pictures, and what's said in the two that have words
    expect(asked).toBe(5);
    await gather(space);
    expect(asked).toBe(5);
    // all its pictures are the same, so what's said is all there is to go by
    const pay = { check() {}, pay() {} },
      found = await like("a goat", [join(space, OURS.footage)], pay);
    expect(found.slice(0, 2)).toContain("s1@10");
    expect(found).toHaveLength(3);
  } finally {
    back();
    brain.stop(true);
    clear(root);
  }
}, 60000);

test("who says just those words comes first, however they're written, with nothing to look it up by", async () => {
  const { root, put } = folder("words"),
    posts = [
      { id: "tiktok-1", said: "A duck is a duck." },
      { id: "tiktok-2", said: "Honestly, it's HALF the price, okay?" },
      { id: "tiktok-3" },
    ],
    back = lend({ OPENROUTER_API_KEY: undefined }),
    of = (what) => like(what, [root], { check() {}, pay() {} });
  put("found.json", JSON.stringify({ posts }));
  expect(await of("its half the price")).toEqual(["tiktok-2"]);
  expect(await of("half")).toEqual([]);
  back();
  clear(root);
});
