import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { choices, due, matcher, postsTo, ran, read, say } from "../../sdk/ads.ts";
import { goalOf, judge, known, trial, verdict } from "../../sdk/edit/learned.ts";
import { clear, folder, lend } from "./clear.mjs";

const { root: space, put: write } = folder("ads"),
  put = (ads) => write("space.md", `---\nads: [${ads}]\n---\n`);
let wrong = "";
const asked = [],
  row = (id, name, spend, more = {}) => ({
    id: `z${id}`,
    platformAdId: id,
    platform: "facebook",
    name,
    metrics: { spend, impressions: 0, actions: {}, actionValues: {}, ...more },
  }),
  tiktok = {
    ...row("9", "acorn_lunch_host_v1", 40, {
      impressions: 800,
      actions: { complete_payment: 2 },
      video2SecWatchedActions: 300,
    }),
    platform: "tiktokads",
  },
  ads = {
    m1: [
      row("1", "acorn_lunch_host_v1 | broad", 100, {
        impressions: 1000,
        inlineLinkClicks: 20,
        actions: { purchase: 3, omni_purchase: 3, lead: 2, video_view: 400 },
        actionValues: { omni_purchase: 90.5 },
      }),
      row("2", "Acorn-Lunch-Host-V1.mp4 - Copy", 50),
    ],
    next: [row("3", "Spring sale", 70), row("4", "Autumn", 9)],
    t7: [tiktok],
    g1: [
      {
        ...row("5", "acorn_trail_sign_v1", 30, { conversions: 2, purchaseValue: 80 }),
        platform: "googleads",
      },
    ],
  },
  // the usual is 100 views; the first was posted by raea, and the last by hand under the file's name
  posted = [900, 100, 90, 110, 100, 30].map((views, i) => ({
    postId: i ? null : "z-1",
    platform: "tiktok",
    platformPostId: `${i}`,
    platformPostUrl: `https://tiktok.example/${i}`,
    publishedAt: new Date(Date.now() - (20 + i) * 864e5).toISOString(),
    metrics: { views, likes: views / 10, comments: 0, shares: null },
    post: { content: i === 5 ? "acorn_trail_sign_v1" : "Lunch!" },
  })),
  others = Bun.serve({
    port: 0,
    fetch(req) {
      const { pathname, searchParams: q } = new URL(req.url),
        [, , ...at] = pathname.split("/"),
        page = (data, nextCursor = null) =>
          Response.json({ data, pagination: { nextCursor }, meta: { backfillPending: false } });
      if (at[0] === "profiles") {
        expect(q.get("externalId")).toBe("mine");
        return page([{ id: "p1" }]);
      }
      // nothing's ever asked that isn't held to this workspace, and nothing's changed
      expect([req.method, q.get("profileId")]).toEqual(["GET", "p1"]);
      asked.push([at.join("/"), q.get("cursor")]);
      if (wrong) return Response.json({ error: { message: wrong } }, { status: 400 });
      if (at[0] === "accounts")
        return page([
          { id: "k1", profileId: "p1", platform: "tiktok", username: "acorn", isActive: true },
          { id: "k2", profileId: "p1", platform: "tiktok", username: "acorn uk", isActive: true },
        ]);
      if (at[0] === "metrics") {
        expect(q.get("accountId")).toBe("k1");
        return page(posted);
      }
      if (at[2] === "ads")
        return q.get("cursor")
          ? page(ads.next)
          : page(ads[at[1]] ?? [], at[1] === "m1" ? "n" : null);
      return page([
        { id: "m1", platform: "facebook", name: "Acorn", currency: "USD" },
        { id: "m2", platform: "facebook", name: "Somebody else", currency: "EUR" },
        { id: "t7", platform: "tiktokads", name: "Acorn TikTok", currency: "USD" },
        { id: "g1", platform: "googleads", name: "Acorn Search", currency: "USD" },
      ]);
    },
  });
let back;
beforeAll(() => {
  back = lend({
    RAEA_OUTSIDE: `http://localhost:${others.port}`,
    COMPOSIO_API_KEY: "test",
    ZERNIO_API_KEY: "test",
  });
});
afterAll(() => {
  back();
  others.stop(true);
  clear(space);
});
const made = new Map([
  ["lunch/1-acorn_lunch_host_v1_9x16.mp4", { opening: "host", size: "9:16" }],
  ["lunch/2-acorn_lunch_host_v1_1x1.mp4", { opening: "host", size: "1:1" }],
  ["lunch/3-acorn_lunch_sign_v1.mp4", { opening: "sign" }],
  ["trail/acorn_trail_sign_v1.mp4", { opening: "sign" }],
  ["trail/Sign.mp4", { opening: "sign", who: "nobody" }],
  ["lunch/Sign.mp4", { opening: "sign", who: "host" }],
]);

test("an ad is the one video its name says, and never a guess", () => {
  const find = matcher(
    [...made].map(([video, { size: _, ...f }]) => ({
      video,
      id: `${video.split("/")[0]}${JSON.stringify(f)}`,
    })),
  );
  expect(find("ACORN-lunch-sign-V1 | broad")).toBe("lunch/3-acorn_lunch_sign_v1.mp4");
  expect(find("acorn_lunch_host_v1_9x16")).toStartWith("lunch/1-");
  expect(find("acorn_lunch_host_v1.mp4 - Copy")).toStartWith("lunch/");
  for (const no of [
    "acorn_lunch_sign_v1 vs acorn_trail_sign_v1",
    "Sign", // two are called that
    "Our Sign ad",
    "acorn_lunch_sign_v12",
    "Spring sale",
    "",
  ])
    expect(find(no)).toBeUndefined();
});

test("only the account somebody picked is read, all of it, and its ads are added up by video", async () => {
  expect(due(space)).toBe(false);
  expect((await choices()).map((a) => a.id)).toEqual([
    "metaads/m1",
    "metaads/m2",
    "tiktokads/t7",
    "googleads/g1",
    "tiktok/k1",
    "tiktok/k2",
  ]);
  put("metaads/m1");
  expect(due(space)).toBe(true);
  asked.length = 0;
  await read(space);
  expect(asked.filter(([at]) => at.endsWith("/ads"))).toEqual([
    ["ad-accounts/m1/ads", null],
    ["ad-accounts/m1/ads", "n"],
  ]);
  expect(due(space)).toBe(false);
  const { ads, results } = ran(space, made);
  expect(ads).toMatchObject({ accounts: [{ name: "Acorn" }], error: undefined });
  expect(ads.others.map((o) => o.name)).toEqual(["Spring sale", "Autumn"]);
  // one purchase under two names is one, and an ad that sold nothing has 0, where the account counts sales at all
  expect(results).toHaveLength(1);
  expect(results[0]).toMatchObject({ runs: 2, spend: 150, sales: 3, value: 90.5, signups: 2 });
  expect(results[0].installs).toBeUndefined();
  expect(results[0].factors).toEqual({});
});

test("a person's word on which video an ad is stands, and stays when it's read again", async () => {
  say(space, "3", "lunch/3-acorn_lunch_sign_v1.mp4");
  say(space, "4");
  await read(space);
  const { ads, results } = ran(space, made);
  expect(ads.others).toEqual([]);
  expect(results.map((r) => [r.name, r.spend])).toContainEqual(["acorn_lunch_sign_v1", 70]);
  expect(() => say(space, "99", "x")).toThrow("no ad 99");
});

test("two networks are told apart, and two currencies aren't added up", async () => {
  put("metaads/m1, tiktokads/t7");
  await read(space);
  const tiktok = ran(space, made).results.find((r) => r.factors.network === "TikTok");
  expect(tiktok).toMatchObject({ spend: 40, sales: 2, held: 300, runs: 1 });
  expect(tiktok.installs).toBeUndefined();
  // where a network only says how many did what it was for, money says it was sales
  put("googleads/g1");
  await read(space);
  expect(ran(space, made).results[0]).toMatchObject({ sales: 2, value: 80, spend: 30 });
  put("metaads/m1, metaads/m2");
  await read(space);
  const { ads, results } = ran(space, made);
  expect(ads.error).toContain("USD and EUR");
  // what's left is never an account's that isn't picked any more
  expect(results).toEqual([]);
});

test("a read that fails keeps the last one, says why, and waits a day", async () => {
  put("metaads/m1");
  await read(space);
  const before = ran(space, made).results;
  wrong = "Error validating access token: session has expired";
  await read(space);
  wrong = "";
  const now = ran(space, made);
  expect(now.results).toEqual(before);
  expect(now.ads.error).toBe(
    "Meta Ads isn't connected: somebody who runs the workspace connects it in Settings",
  );
  expect(due(space)).toBe(false);
  expect(readFileSync(join(space, "ads.json"), "utf8")).not.toContain("token");
  put("");
  expect(due(space)).toBe(true);
  await read(space);
  expect(ran(space, made)).toMatchObject({ ads: { others: [] }, results: [] });
});

test("a dollar spent proves nothing, and thousands with nothing sold do", () => {
  const goal = goalOf("cost per purchase 30"),
    at = (spend) =>
      judge(
        [1, 2, 3].map((n) => ({ name: `${n}`, factors: { opening: "x" }, spend, sales: 0 })),
        goal,
      )({ opening: "x" });
  expect(at(1).call).toBe("early");
  expect(at(1).at).toBeWithin(28, 32);
  expect(at(3000).call).toBe("not");
  expect(goalOf("cost per purchase 30", "EUR").say(30)).toBe("€30");
});

test("a post is read back as the video it is, against its own account's usual, and never as a sale", async () => {
  put("tiktok/k1, metaads/m1");
  await read(space);
  const { ads, results, posts } = ran(
    space,
    made,
    new Map([["z-1", "lunch/3-acorn_lunch_sign_v1.mp4"]]),
  );
  expect(ads.error).toBeUndefined();
  expect(ads.accounts[0].currency).toBe("USD");
  expect(posts.map((p) => [p.video, p.went])).toEqual([
    ["lunch/3-acorn_lunch_sign_v1.mp4", "well"],
    ...Array(4).fill([undefined, undefined]),
    ["trail/acorn_trail_sign_v1.mp4", "badly"],
  ]);
  expect(posts[0]).toMatchObject({ views: 900, did: 90, says: "9.0× its usual views" });
  expect(JSON.stringify(results)).not.toContain("900");
  say(space, "tiktok-2", "lunch/3-acorn_lunch_sign_v1.mp4");
  expect(ran(space, made).posts[2].video).toBe("lunch/3-acorn_lunch_sign_v1.mp4");
});

test("a space posts only to an account picked for it, and never picks between two itself", () => {
  put("metaads/m1");
  expect(() => postsTo(space, "tiktok")).toThrow("no TikTok account is picked");
  put("tiktok/k1");
  expect(postsTo(space, "tiktok")).toBe("k1");
  put("tiktok/k1, tiktok/k2");
  expect(() => postsTo(space, "tiktok")).toThrow("has 2 TikTok accounts");
  expect(postsTo(space, "tiktok", "k2")).toBe("k2");
});

const DAY = 864e5,
  post = (opening, times, i, more = {}) => ({
    id: `t${i}`,
    on: "tiktok",
    account: "tiktok/k1",
    at: Date.now() - 20 * DAY,
    times,
    score: times,
    views: 100 * times,
    video: `may/${opening}.mp4`,
    factors: { opening },
    ...more,
  }),
  lots = (opening, times, n) => Array.from({ length: n }, (_, i) => post(opening, times, i));

test("a test has a winner only when luck can't explain it, however far ahead one is", () => {
  const of = (...l) => trial(["opening"], [], l.flat());
  const early = of(lots("dog", 4, 1), lots("price", 1, 1));
  expect(early.won).toBe(false);
  expect(early.sides.map((s) => [s.value, s.says])).toEqual([
    ["dog", "4.0× its usual"],
    ["price", "1.0× its usual"],
  ]);
  expect(early.more).toBeWithin(1, 4);
  expect(Math.round(early.days)).toBe(20);
  expect(verdict(early, "May")).toStartWith("# Too early to say which opening is better");
  const sure = of(lots("price", 0.6, 8), lots("dog", 4, 8));
  expect(sure).toMatchObject({ won: true, by: "opening", on: "posts" });
  expect(verdict(sure, "May")).toStartWith("# Dog won");
  // so close that no number of posts anybody would make settles it
  expect(verdict(of(lots("dog", 1.1, 5), lots("price", 1, 5)), "May")).toContain("dozens");
  // new ones, and ones that were paid for, have no score and aren't counted
  expect(of([post("dog", 9, 1, { score: undefined })], lots("price", 1, 5))).toBeUndefined();
});

test("ads are judged by the goal, and views never stand in for sales", () => {
  const ad = (opening, spend, sales) => ({
      name: opening,
      video: `may/${opening}.mp4`,
      factors: { opening },
      spend,
      sales,
    }),
    goal = goalOf("cost per purchase 30"),
    l = [1, 2, 3].flatMap(() => [ad("dog", 2000, 100), ad("price", 2000, 40)]),
    t = trial(["opening"], l, lots("price", 9, 9), goal, { "may/dog.mp4": Date.now() - 3 * DAY });
  expect(t).toMatchObject({ on: "ads", won: true });
  expect(t.sides.map((s) => [s.value, s.says])).toEqual([
    ["dog", "$20 a purchase"],
    ["price", "$50 a purchase"],
  ]);
  expect(known({ results: [], posts: [...lots("dog", 6, 9), ...lots("price", 1, 9)] })).toEqual([
    expect.stringMatching(/^opening dog works as a post: .* from 9 posts$/),
  ]);
});
