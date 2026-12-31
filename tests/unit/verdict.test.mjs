// A test from end to end: two videos that differ in one thing are posted, how they did is read back, and a report says
// which was better, once.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { command } from "../../sdk/edit/commands.ts";
import { serve } from "../../sdk/serve.ts";
import { clear, folder, lend } from "./clear.mjs";

const { root, put } = folder("verdict"),
  page = (data) => Response.json({ data, pagination: { nextCursor: null } }),
  // five of each, and the account's other posts, which are its usual
  seen = (i) => (i < 5 ? 5000 : i < 10 ? 400 : 1000),
  posted = [...Array(20)].map((_, i) => ({
    postId: null,
    platform: "tiktok",
    platformPostId: `${i}`,
    platformPostUrl: `https://tiktok.example/${i}`,
    publishedAt: new Date(Date.now() - (10 + i) * 864e5).toISOString(),
    metrics: { views: seen(i), likes: seen(i) / 20 },
    post: { content: i < 5 ? "oak_lunch_dog" : i < 10 ? "oak_lunch_price" : "Hello" },
  })),
  others = Bun.serve({
    port: 0,
    fetch(req) {
      const { pathname: at } = new URL(req.url);
      if (at.endsWith("/profiles")) return page([{ id: "p" }]);
      if (at === "/zernio/accounts")
        return page([
          { id: "k", platform: "tiktok", profileId: "p", isActive: true, username: "oak" },
        ]);
      if (at.endsWith("/metrics/posts")) return page(posted);
      return Response.json({ items: [], data: [], pagination: {} });
    },
  });
let s, back;
beforeAll(() => {
  back = lend({
    RAEA_OUTSIDE: `http://localhost:${others.port}`,
    COMPOSIO_API_KEY: "test",
    ZERNIO_API_KEY: "test",
    RAEA_MINUTE: "50",
  });
});
afterAll(() => {
  s?.stop();
  others.stop(true);
  back();
  clear(root);
});

test("which side of a test won is said in a report, once, and there's nothing in it to approve", async () => {
  const may = join(root, "pond/may");
  put("workspace.md", "---\nname: Oak\n---\n");
  put("people/ann.md", "---\nname: Ann\n---\n");
  put("pond/space.md", "---\nname: Pond\nads: [tiktok/k]\n---\n");
  put("pond/may/brief.md", "---\nname: May\nopening: [dog, price]\n---\nLunch.\n");
  for (const n of ["dog", "price"]) {
    put(`pond/may/oak_lunch_${n}.png`, n);
    await command("made", [`oak_lunch_${n}.png`], { in: `opening=${n}` }, may);
  }
  s = serve(root, { port: 0, person: "ann" });
  const to = join(root, "pond/may-result"),
    videos = () => (existsSync(to) ? command("videos", [], {}, to) : []);
  let is = [];
  for (let i = 0; i < 100 && is[0]?.standing !== "approved"; i++) {
    await new Promise((r) => setTimeout(r, 50));
    is = await videos();
  }
  expect(is.map((v) => [v.versions.length, v.standing])).toEqual([[1, "approved"]]);
  expect(readFileSync(join(to, "report.md"), "utf8")).toStartWith("# Dog won\n");
  expect((await command("videos", [], {}, may)).map((v) => v.posted.length)).toEqual([5, 5]);
  // read again, nothing's new
  rmSync(join(root, "pond/ads.json"));
  for (let i = 0; i < 100 && !existsSync(join(root, "pond/ads.json")); i++)
    await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 200));
  expect((await videos())[0].versions).toHaveLength(1);
});
