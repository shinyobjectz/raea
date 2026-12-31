import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { command } from "../../sdk/edit/commands.ts";
import { chosen, compared, goalOf, judge, sorted, standing } from "../../sdk/edit/learned.ts";
import { learned, missed, open, start } from "../../sdk/edit/project.ts";
import { clear, folder } from "./clear.mjs";

const ad = (opening, spend, sales) => ({ name: opening, factors: { opening }, spend, sales });

test("a goal is a count over another, as it's typed", () => {
  expect(goalOf("cost per purchase 28")).toMatchObject({ at: 28, low: true });
  expect(goalOf("Cost per purchase $28").say(9.5)).toBe("$9.50");
  expect(goalOf("click rate 1.2%").at).toBeCloseTo(0.012);
  expect(goalOf("return on spend 2.5").say(2.5)).toBe("2.5×");
  for (const no of [undefined, "", "good vibes", "cost per smile 3"])
    expect(goalOf(no)).toBeUndefined();
});

test("one lucky ad proves nothing, and several that agree do", () => {
  const goal = goalOf("cost per purchase 30"),
    guess = judge(
      [
        ...[400, 420, 380, 410].map((s) => ad("price", s, 40)),
        ...[900, 950, 1000, 980].map((s) => ad("joke", s, 10)),
        ad("story", 100, 20),
      ],
      goal,
    );
  expect(guess({ opening: "price" })).toMatchObject({ ads: 4, call: "works" });
  expect(guess({ opening: "price" }).at).toBeWithin(8, 16);
  expect(guess({ opening: "joke" }).call).toBe("not");
  expect(guess({ opening: "story" })).toMatchObject({ ads: 1, call: "early" });
  expect(guess({ opening: "never" }).ads).toBe(0);
});

test("a space's three layers come together, and an agent is told only what's sure", async () => {
  const { root, put } = folder("learned");
  try {
    put("space.md", "---\ngoal: cost per purchase 30\nwatch: [rival.example]\n---\n");
    put("may/brief.md", "Four ads.\n");
    put("factors/opening.csv", 'value,means,also\nprice,"What it costs, first",money; cost\n');
    put("research/rival/identity.md", "---\nname: Rival\n---\n");
    put(
      "research/rival/found.json",
      JSON.stringify({ posts: [{ id: "tiktok-1", url: "https://x", text: "$9!", score: 3 }] }),
    );
    put("research.csv", "id,opening\ntiktok-1,price\ntiktok-gone,joke\n");
    put(
      "results.csv",
      `name,opening,who,spend,sales\n${["a", "b", "c", "d"].map((n) => `${n},price,${n < "c" ? "host" : "nobody"},"$1,200",100`).join("\n")}\ne,joke,host,50,1\n`,
    );
    open(start(root), root).close();
    put("own.csv", "video,opening\nmay/a.mp4,price\n");
    const got = await command("learn", ["add", "all"], { person: "sam" }, root);
    expect(got.meanings.opening.price).toEqual({
      means: "What it costs, first",
      also: "money; cost",
    });
    expect(got.research).toMatchObject([{ who: "Rival", factors: { opening: "price" }, score: 3 }]);
    expect(got.results[0]).toMatchObject({
      spend: 1200,
      sales: 100,
      factors: { opening: "price" },
    });
    expect(got.own).toEqual({ "may/a.mp4": { opening: "price" } });
    // price with a host works too, but that says nothing price alone doesn't
    expect(got.known.join()).not.toContain(" with ");
    expect(got.known[0]).toStartWith("opening price works: $12 a purchase, from 4 videos");
    const brief = await command("brief", [], { person: "sam" }, join(root, "may"));
    expect(brief.known).toEqual(got.known);
  } finally {
    clear(root);
  }
});

test("what does well is what does for more than one brand, over each one's own usual", () => {
  const post = (id, who, score, opening) => ({ id, who, score, factors: { opening } }),
    research = [
      post("tiktok-1", "Oak", 3, "question"),
      post("tiktok-2", "Oak", 2, "question"),
      post("instagram-3", "Elm", 1.5, "question"),
      ...[9, 9, 9].map((n, i) => post(`tiktok-x${i}`, "Oak", n, "price")),
      post("tiktok-4", "Oak", 0.5, "dog"),
      post("tiktok-5", "Elm", 0.4, "dog"),
      post("tiktok-6", "Elm", 0.6, "dog"),
      // how long an ad ran is another kind of number
      post("ads-7", "Elm", 1, "dog"),
    ],
    is = standing({ research, results: [] });
  expect([is.posts, is.brands, is.results]).toEqual([10, 2, 0]);
  expect(is.good).toEqual([{ name: "opening", value: "question", who: 2, posts: 3, times: 2 }]);
  expect(standing({ research: [], results: [] }).good).toEqual([]);
  // the middle of an even few is the higher of the two
  expect(compared(research, "opening").map((x) => [x.value, x.times, x.who])).toEqual([
    ["price", 9, 1],
    ["question", 2, 2],
    ["dog", 0.5, 2],
  ]);
});

test("what research found waits for a person, who adds it all, picks, or leaves it out", async () => {
  const { root, put } = folder("picks"),
    space = join(root, "oak"),
    learn = (args, who = { person: "sam" }) => command("learn", args, who, space),
    has = ({ research, meanings, proposed }) => ({
      on: research.map((r) => [r.id, r.factors]),
      values: Object.entries(meanings).flatMap(([k, l]) => Object.keys(l).map((v) => `${k}=${v}`)),
      waits: proposed.research.map((r) => r.id),
      new: Object.entries(proposed.meanings).flatMap(([k, l]) =>
        Object.keys(l).map((v) => `${k}=${v}`),
      ),
    });
  try {
    put("oak/space.md", "---\nname: Oak\nidentity: oak\n---\n");
    put("identities/oak/identity.md", "---\nname: Oak\n---\n");
    put(
      "identities/oak/found.json",
      JSON.stringify({ posts: [{ id: "tiktok-9", url: "https://x/9", text: "" }] }),
    );
    put("oak/factors/opening.csv", 'value,means\nprice,Cost\n"joke, told",Funny\ndog,A dog\n');
    put("oak/factors/voice.csv", "value,means\nnews,Like the news\n");
    put("oak/research/elm/identity.md", "---\nname: Elm\n---\n");
    const posts = [1, 2, 3, 4, 5].map((n) => ({
      id: `tiktok-${n}`,
      url: `https://x/${n}`,
      text: "",
    }));
    put("oak/research/elm/found.json", JSON.stringify({ posts }));
    put(
      "oak/research.csv",
      'id,opening,voice\ntiktok-1,price,news\ntiktok-2,"joke, told",\ntiktok-3,dog,\ntiktok-4,dog,news\ntiktok-9,dog,\n',
    );
    // its own posts, and those nobody sorted, can be shown but aren't learned from
    expect(learned(space).loose.map((r) => [r.id, r.who, r.from])).toEqual([
      ["tiktok-9", "Oak", "identities/oak"],
      ["tiktok-5", "Elm", "oak/research/elm"],
    ]);
    open(start(space), space).close();
    expect(has(await learn([]))).toEqual({
      on: [],
      values: [],
      waits: ["tiktok-1", "tiktok-2", "tiktok-3", "tiktok-4"],
      new: ["opening=price", "opening=joke, told", "opening=dog", "voice=news", "source=TikTok"],
    });
    await expect(learn(["add", "all"], { agent: "raea" })).rejects.toThrow("only a person");
    await expect(learn(["add", "tiktok-9"])).rejects.toThrow("isn't waiting");
    // a value that's left out isn't brought back by a post that has it, and the post stays
    const ids = (l) => l.map((r) => r.id);
    await learn(["leave", "voice=news"]);
    expect(has(await learn(["add", "tiktok-1", "tiktok-2"]))).toEqual({
      on: [
        ["tiktok-1", { opening: "price", source: "TikTok" }],
        ["tiktok-2", { opening: "joke, told", source: "TikTok" }],
      ],
      values: ["opening=price", "opening=joke, told", "source=TikTok"],
      waits: ["tiktok-3", "tiktok-4"],
      new: ["opening=dog"],
    });
    await learn(["back", "voice=news"]);
    await learn(["leave", "tiktok-3"]);
    const all = has(await learn(["add", "all"]));
    expect([all.on.length, all.waits, all.new]).toEqual([3, [], []]);
    // what's there already can be left out too, and what's put back is as it was
    await learn(["leave", "tiktok-1", "opening=dog"]);
    const less = await learn([]);
    expect(has(less).on).toEqual([
      ["tiktok-2", { opening: "joke, told", source: "TikTok" }],
      ["tiktok-4", { voice: "news", source: "TikTok" }],
    ]);
    expect(ids(less.left.research)).toEqual(["tiktok-1", "tiktok-3"]);
    await expect(learn(["back", "tiktok-2"])).rejects.toThrow("isn't waiting");
    await learn(["back", "opening=dog", "tiktok-1", "tiktok-3"]);
    const again = has(await learn([]));
    expect([again.on.map(([id]) => id), again.waits]).toEqual([
      ["tiktok-1", "tiktok-2", "tiktok-4"],
      ["tiktok-3"],
    ]);
    // without a factor every post is still there, and none is sorted by it
    await learn(["leave", "opening"]);
    const bare = await learn([]);
    expect(has(bare).on).toEqual([
      ["tiktok-1", { voice: "news", source: "TikTok" }],
      ["tiktok-2", { source: "TikTok" }],
      ["tiktok-4", { voice: "news", source: "TikTok" }],
    ]);
    expect(bare.left.factors).toEqual(["opening"]);
    await learn(["back", "opening"]);
    expect(has(await learn([])).on[0][1].opening).toBe("price");
    // an idea is starred as it's written, and is still there when the report isn't
    const like = (does, who) => learn([does, "idea", "week", "A dog, voting"], { person: who });
    put(
      "oak/week/report.md",
      '# Week\n\n<Idea title="A dog, voting" opening="dog" of="https://x/4">\nOne dog, "two" bowls.\n</Idea>\n',
    );
    await like("like", "sam");
    await like("like", "ann");
    await like("like", "ann");
    rmSync(join(space, "week/report.md"));
    await like("pass", "sam");
    expect((await learn([])).passed.map((x) => [x.title, x.who])).toEqual([
      ["A dog, voting", ["sam"]],
    ]);
    await like("unlike", "sam");
    expect((await learn([])).passed).toEqual([]);
    expect((await learn([])).liked).toEqual([
      {
        kind: "idea",
        project: "week",
        title: "A dog, voting",
        text: 'One dog, "two" bowls.',
        factors: { opening: "dog" },
        of: ["https://x/4"],
        who: ["ann"],
      },
    ]);
    await expect(learn(["like", "idea", "week", "A cat"])).rejects.toThrow("no idea");
    // a pattern goes by its title too, and a post is a reference by its id
    put(
      "oak/week/report.md",
      '<Columns>\n<Pattern title="Dogs" opening="dog">\nThey bark.\n</Pattern>\n</Columns>\n',
    );
    await learn(["like", "pattern", "week", "Dogs"]);
    await learn(["like", "reference", "tiktok-1", "tiktok-2"]);
    await learn(["unlike", "reference", "tiktok-2"]);
    expect((await learn([])).liked.map((x) => [x.kind, x.title])).toEqual([
      ["idea", "A dog, voting"],
      ["pattern", "Dogs"],
      ["reference", "tiktok-1"],
    ]);
    // one that somebody put together is in no report, and goes by its factors
    const own = ["pattern", "", "mood=sad; opening=dog"];
    await learn(["like", ...own]);
    expect((await learn([])).liked.find((x) => !x.project && x.kind === "pattern")).toMatchObject({
      factors: { mood: "sad", opening: "dog" },
      of: [],
    });
    await learn(["unlike", ...own]);
    expect((await learn([])).liked).toHaveLength(3);
    await expect(learn(["like", "pattern", "", "dogs"])).rejects.toThrow("no pattern");
    await expect(learn(["like", "reference", "tiktok-99"])).rejects.toThrow("no reference");
  } finally {
    clear(root);
  }
});

test("what's shown before the server has heard is what it says then", () => {
  const post = (id, opening) => ({ post: { id, who: "Oak", text: "" }, as: { opening } }),
    rows = [post("tiktok-1", "dog"), post("tiktok-2", "price"), post("tiktok-3", "dog")],
    known = { opening: { dog: {}, price: {} } },
    at = (picks) => ({ liked: [], passed: [], ...sorted(rows, known, new Map(picks)) }),
    flat = (x) =>
      JSON.parse(
        JSON.stringify([x.research, x.proposed, x.left], (_, v) =>
          v?.[0]?.id ? v.toSorted((p, q) => (p.id > q.id ? 1 : -1)) : v,
        ),
      ),
    same = (a, b) => expect(flat(a)).toEqual(flat(b)),
    was = at([]);
  same(chosen(was, "leave", ["tiktok-2"], "sam"), at([["tiktok-2", "no"]]));
  same(chosen(was, "leave", ["opening=dog"], "sam"), at([["opening=dog", "no"]]));
  same(chosen(was, "leave", ["opening"], "sam"), at([["opening", "no"]]));
  same(chosen(at([["tiktok-2", "no"]]), "back", ["tiktok-2"], "sam"), was);
  const all = chosen(was, "add", ["all"], "sam");
  expect([all.research.length, all.proposed.research.length, Object.keys(all.meanings)]).toEqual([
    3,
    0,
    expect.arrayContaining(["opening"]),
  ]);
  // said twice, it's the same, and what it was isn't touched
  const like = (x, does) => chosen(x, does, ["pattern", "", "opening=dog"], "sam");
  expect(like(like(was, "like"), "like").liked).toMatchObject([
    { who: ["sam"], factors: { opening: "dog" } },
  ]);
  expect(like(like(was, "like"), "unlike").liked).toEqual([]);
  expect(was.liked).toEqual([]);
  // saying it isn't for them takes the star back, and a star takes that back
  const not = like(like(was, "like"), "pass");
  expect([not.liked.length, not.passed[0].who]).toEqual([0, ["sam"]]);
  expect(like(not, "like").passed).toEqual([]);
  expect(like(not, "unlike").passed).toEqual([]);
});

test("a report is new to each person until they've read it, version by version", async () => {
  const { root, put } = folder("read"),
    week = join(root, "week");
  try {
    put("space.md", "");
    put("week/brief.md", "---\nname: Week\n---\n");
    const p = open(join(root, "raea.db"), week),
      made = await p.edit({ by: "agent", who: "raea" }, () => [
        { op: "render", file: "report.md", for: {} },
      ]),
      [{ id }] = p.log().filter((e) => e.op === "render"),
      before = p.log().length,
      run = (name, args, by) => command(name, args, by, week);
    expect(made).toBeDefined();
    for (const who of ["sam", "sam", "ann"]) await run("read", [`r${id}`], { person: who });
    expect((await run("stage", [], {})).read).toEqual([
      { on: id, who: "sam" },
      { on: id, who: "ann" },
    ]);
    // it's nothing that was done to the project
    expect(p.log().length).toBe(before);
    await expect(run("read", [`r${id}`], {})).rejects.toThrow("only a person");
    await expect(run("read", ["r99"], { person: "sam" })).rejects.toThrow("no r99");
  } finally {
    clear(root);
  }
});

test("a value that can't be known is told from one that was missed", () => {
  const { root, put } = folder("missed");
  put("research.csv", "id,opening,format\na,joke,sketch\nb,?,sketch\nc,,?\n");
  const all = missed(root);
  expect(all).toHaveLength(1);
  expect(all[0]).toMatch(/^opening is empty for c: /);
  clear(root);
});
