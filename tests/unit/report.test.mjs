// A report: what it's written in, and that nothing in it is shown that isn't so.
import { expect, test } from "bun:test";
import { fared, amiss, finder, marked, report, slides, stat } from "../../sdk/edit/report.ts";

/** All that's known of a space: nothing, but these. */
const knows = (is) => ({
  research: [],
  proposed: { research: [], meanings: {} },
  left: { research: [], meanings: {}, factors: [] },
  loose: [],
  heard: [],
  meanings: {},
  ...is,
});

test("a report is words, and pieces on lines of their own", () => {
  expect(
    report(`# What works

Two lines
of one thing.

1. First
   goes on
2. Second
   - under it

| Post | Views |
|---|---|
| a | 1 |

<Posts title="Dogs" of="https://a.example/1, https://a.example/2" />
<Compare by="opening" />

<Idea title="The news" opening="joke" of="tiktok-1">
Open on a dog.
</Idea>`),
  ).toEqual([
    { is: "head", level: 1, text: "What works" },
    { is: "text", text: "Two lines of one thing." },
    {
      is: "list",
      numbered: true,
      items: [
        { text: "First goes on", numbered: true, items: [] },
        {
          text: "Second",
          numbered: true,
          items: [{ text: "under it", numbered: false, items: [] }],
        },
      ],
    },
    {
      is: "table",
      rows: [
        ["Post", "Views"],
        ["a", "1"],
      ],
    },
    {
      is: "posts",
      title: "Dogs",
      of: ["https://a.example/1", "https://a.example/2"],
      where: {},
      most: 12,
      wall: false,
    },
    { is: "compare", by: "opening" },
    {
      is: "idea",
      title: "The news",
      of: ["tiktok-1"],
      where: { opening: "joke" },
      text: "Open on a dog.",
    },
  ]);
  // what raea doesn't draw is never run, and is said to be wrong
  for (const x of ['<Script src="x" />', '<Idea title="a">\nno end', "<Posts of={evil()} />"])
    expect(report(x)[0].is).toBe("wrong");
  expect(report("<script>alert(1)</script>")[0]).toEqual({
    is: "text",
    text: "<script>alert(1)</script>",
  });
});

test("a list of posts is one, however it was written", () => {
  const at = (n) => `https://a.example/${n}`,
    usual = `<Stat of="${at(1)}" is="usual" />`,
    line = (n, more) => `[Post ${n}](${at(n)})${more}`,
    is = (s) => report(s).map((b) => [b.is, b.items?.map((x) => x.says ?? x.text)]);
  expect(report(`- ${line(1, `, ${usual}: one line, one culprit.`)}`)).toEqual([
    {
      is: "lines",
      items: [
        {
          of: at(1),
          name: "Post 1",
          says: "one line, one culprit.",
          marks: [{ is: "stat", of: [at(1)], by: "usual" }],
          text: line(1, `, ${usual}: one line, one culprit.`),
        },
      ],
    },
  ]);
  // paragraphs one after another are the same thing
  expect(is(`**Good**\n\n${line(1, `, ${usual}: a`)}\n\n${line(2, ": b")}\n\nMore.`)).toEqual([
    ["text", undefined],
    ["lines", ["a", "b"]],
    ["text", undefined],
  ]);
  // a sentence about a post isn't, and neither is one paragraph by itself
  expect(is(`${line(1, " did well: see")}\n\n${line(2, ": b")}`).map(([x]) => x)).toEqual([
    "text",
    "text",
  ]);
  expect(is(`- ${line(1, ": a")}\n- Something else`)[0][0]).toBe("list");
});

test("a post is found however its address was copied, and what isn't there is said", () => {
  const posts = [
      { id: "instagram-1", url: "https://www.instagram.com/p/Ab1/", factors: { opening: "joke" } },
      {
        id: "ads-7",
        url: "https://www.facebook.com/ads/library/?id=7",
        factors: {},
        from: "oak/research/elm",
      },
    ],
    find = finder(posts);
  expect(find("https://instagram.com/p/Ab1?igsh=x")?.id).toBe("instagram-1");
  expect(fared([{ went: "well" }, { went: "well" }])).toBe("good");
  expect(fared([{ went: "badly" }])).toBe("bad");
  expect(fared([{ went: "well" }, {}])).toBe(undefined);
  // any of an ad's copies is that ad
  const twice = finder([
    { ...posts[1], copies: [{ id: "ads-8", url: "https://www.facebook.com/ads/library/?id=8" }] },
  ]);
  expect(twice("https://facebook.com/ads/library/?id=8")?.id).toBe("ads-7");
  expect(find("https://www.instagram.com/reel/Ab1/")?.id).toBe("instagram-1");
  expect(find("https://www.facebook.com/ads/library/?id=7")?.id).toBe("ads-7");
  expect(find("https://www.facebook.com/ads/library/?id=8")).toBeUndefined();
  const known = knows({
    research: [posts[0]],
    proposed: { research: [posts[1]], meanings: {} },
  });
  expect(
    amiss(
      '## Two\n<Posts of="ads-7 instagram-1" />\n## How\n<Compare by="opening" />\n## Jokes\n<Posts opening="joke" />',
      known,
    ),
  ).toEqual([]);
  // a pattern is of posts that are sorted as that, and of more than one
  const pattern = '<Pattern title="Jokes" opening="joke" of="ads-7">\nThey joke.\n</Pattern>';
  expect(amiss(pattern, known)).toEqual([
    '<Pattern title="Jokes">: https://www.facebook.com/ads/library/?id=7 isn\'t sorted as that',
    '<Pattern title="Jokes">: it takes three posts that plainly did well or badly to say anything of it',
  ]);
  expect(amiss(`<Idea title="Long" of="ads-7">\n${"word ".repeat(60)}\n</Idea>`, known)).toEqual([
    '<Idea title="Long">: nothing it comes from plainly did well. Name a post that did, or leave the idea out',
    '<Idea title="Long"> says too much: one or two plain sentences, 240 letters',
  ]);
  expect(
    amiss(
      '<Posts of="https://a.example/x" />\n<Compare by="mood" />\n<Idea opening="sad">\n</Idea>\n<Chart />',
      known,
    ).filter((x) => !/has no title/.test(x)),
  ).toHaveLength(7);
});

test("numbers and what people said come from what was looked up, and pieces hold others", () => {
  const post = (id, more) => ({ id, url: `https://x.example/${id}`, factors: {}, ...more }),
    a = post("tiktok-1", {
      views: 42100,
      likes: 900,
      comments: 1,
      did: 901,
      times: 5.64,
      went: "well",
    }),
    b = post("instagram-2", { likes: 100, comments: 11 }),
    ad = post("ads-3", { at: 1, until: 38 * 86400e3 }),
    known = knows({
      research: [a, b, ad],
      proposed: { research: [], meanings: { opening: { joke: {} } } },
      heard: [
        { on: "tiktok-1", text: "Mine did this too!! \u{1F602}", likes: 4 },
        { on: "instagram-2", text: "What does it cost?", likes: 2 },
      ],
    });
  expect(stat([a], "views")).toBe("42K views");
  expect(stat([a], "usual")).toBe("5.6× its usual");
  expect(stat([a], "comments")).toBe("1 comment");
  expect(stat([a, b], "likes")).toBe("1,000 likes");
  expect(stat([a, b], "views")).toBeUndefined();
  expect(stat([ad], "days")).toBe("38 days");
  expect(marked('It got <Stat of="tiktok-1" is="views" /> and <Factor opening="joke" />.')).toEqual(
    [
      "It got ",
      { is: "stat", of: ["tiktok-1"], by: "views" },
      " and ",
      { is: "factor", name: "opening", value: "joke" },
      ".",
    ],
  );
  const text = `<Stat of="tiktok-1" is="views" /> in a day.

<Reference of="tiktok-1" side="right">
## A room
<Comments of="tiktok-1">
- mine did this
</Comments>
</Reference>

## Two of them
<Columns>
One
---
<Posts of="instagram-2" look="wall" />
</Columns>

<Chart is="days" title="Up" of="ads-3" />`;
  const [first, beside, , columns] = report(text);
  expect(first.is).toBe("text");
  expect(beside.flip).toBe(true);
  expect(beside.in.map((x) => x.is)).toEqual(["head", "comments"]);
  expect(columns.in.map((l) => l.map((x) => x.is))).toEqual([["text"], ["posts"]]);
  expect(amiss(text, known)).toEqual([]);
  for (const [wrong, says] of [
    ['So <Stat of="instagram-2" is="views" />.', "isn't known"],
    ['So <Stat of="tiktok-1" is="sales" />.', "there's views"],
    ['So <Factor opening="price" />.', "no such factor"],
    ['So <Stat of="tiktok-1">.', "end in />"],
    ['<Comments of="tiktok-1">\n- Best ad ever\n</Comments>', "nobody said"],
    ['<Comments of="ads-3" />', "none were read"],
    ['<Chart of="instagram-2" />', "isn't known"],
    ['<More title="How">\n<Posts of="tiktok-9" />\n</More>', "wasn't looked up|isn't a post"],
  ])
    expect(amiss(wrong, known).join()).toMatch(new RegExp(says));
});

test("a report is a deck: a finding to a slide, and one thing on each that shows it", () => {
  const is = (text) =>
    slides(text).map((s) => [s.shows?.is, s.part, s.title, s.says.map((b) => b.text).join(" ")]);
  expect(
    is(`# The barista

People came to correct him.

<Reference of="a">
## He never says its name
A minute of it.
</Reference>

They stayed.

## What they said

<Comments of="a" />

So make it worse.

<Idea title="Our worst cup" of="a">
Say nothing.
</Idea>

## What it's like

A last word.

<More title="How sure is this?">
Not very.
</More>`),
  ).toEqual([
    [undefined, "", "The barista", "People came to correct him."],
    ["reference", "", "He never says its name", "They stayed."],
    ["comments", "", "What they said", ""],
    ["idea", "What they said", "Our worst cup", "So make it worse."],
    [undefined, "", "What it's like", "A last word."],
    ["more", "", "How sure is this?", ""],
  ]);
  // one that was written to be read down the page still has a title on every slide
  expect(
    is(
      `# Week\n\n<Reference of="a">\n**It got everything.** And more.\n</Reference>\n\nThey loved it. Truly.\n\n<Comments of="a" />\n\n<Chart title="Up" of="a" />`,
    ),
  ).toEqual([
    [undefined, "", "Week", ""],
    ["reference", "", "It got everything", ""],
    ["comments", "", "They loved it", "Truly."],
    ["chart", "", "Up", ""],
  ]);
  // what came of a test keeps its videos on the cover
  expect(is("# Dog won\n\nBy far.\n\n<Videos>\n- a/b.mp4: Dog\n</Videos>")).toEqual([
    ["videos", "", "Dog won", "By far."],
  ]);
  expect(amiss(`# Long\n\n${"word ".repeat(81)}`, knows())).toEqual([
    "slide 1, “Long”, has 81 words, and 80 is the most: make it two, or leave out what its picture says",
  ]);
  expect(amiss(`# Fine\n\n<More title="All">\n${"word ".repeat(300)}\n</More>`, knows())).toEqual(
    [],
  );
});
