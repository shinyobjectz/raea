// Work that starts by itself: a day that comes round, another app's task, a form somebody outside fills in. And where what
// agents use comes to an end. The apps are one small made-up one.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { budget, meter, used } from "../../sdk/budget.ts";
import { open } from "../../sdk/edit/project.ts";
import { serve } from "../../sdk/serve.ts";
import { filled, last, sent, starts, wrong } from "../../sdk/starts.ts";
import { cost } from "../../zoo/prices.ts";
import { clear, folder, lend } from "./clear.mjs";

const { root, put } = folder("starts"),
  has = (project) => readFileSync(join(root, "cedar", project, "brief.md"), "utf8");
put("workspace.md", "---\nname: Oak\nagent: nobody\nagents: 5\n---\n");
put("cedar/space.md", "---\nname: Cedar\n---\n");
put("workflow/steps/make.md", "---\nname: Make it\n---\n");
put(
  "workflow/products/ad.md",
  "---\nname: Ad\npath: [make]\nbudget: 2\n---\nBe kind.\n\n## Form\n- Brief (long, needed)\n- Footage (files, needed)\n- First size (9:16 | 1:1, usually 9:16)\n- Who to look at (accounts)\n- Due (date)\n",
);
const start = (name, how) =>
  put(
    `workflow/starts/${name}.md`,
    `---\nname: ${name}\n${how}\nproduct: ad\nspace: cedar\nby: ann\n---\nKeep it short.\n`,
  );
start("list", "from: [clickup https://app.clickup.com/9/v/li/123, Ready]");
start("form", "link: abcdefghijklmnop");
let tasks = [{ id: "t0", name: "Old", status: { status: "ready" } }];
const asked = [],
  others = Bun.serve({
    port: 0,
    async fetch(req) {
      const at = new URL(req.url).pathname;
      if (at === "/apps/connected_accounts")
        return Response.json({
          items: [
            {
              id: "c",
              user_id: "mine",
              status: "ACTIVE",
              created_at: "1",
              toolkit: { slug: "clickup" },
            },
          ],
        });
      if (req.method === "GET") return Response.json({ items: [] });
      const { arguments: args } = await req.json();
      asked.push([at, args]);
      return Response.json({ successful: true, data: { tasks } });
    },
  });
let s, back;
before(() => {
  back = lend({
    RAEA_OUTSIDE: `http://localhost:${others.port}`,
    COMPOSIO_API_KEY: "test",
    RAEA_MINUTE: "40",
  });
  s = serve(root, { port: 0, person: "ann" });
});
after(() => {
  back();
  s.stop();
  others.stop(true);
  clear(root);
});
const until = async (what) => {
    for (let i = 0; !what(); i++) {
      assert.ok(i < 200, "it never came");
      await new Promise((r) => setTimeout(r, 50));
    }
  },
  post = (at, body) => fetch(`${s.url}${at}`, { method: "POST", body: JSON.stringify(body) });

test("a day comes round by its own clock, and one that's missed is found the next time", () => {
  for (const [when, where, now, was] of [
    ["Monday 09:00", "America/New_York", "2026-12-28T13:59Z", "2026-12-21 09:00"],
    ["Monday 09:00", "America/New_York", "2026-12-28T14:00Z", "2026-12-28 09:00"],
    ["weekday 9:00", "UTC", "2026-12-27T12:00Z", "2026-12-25 09:00"],
    ["month 00:00", "UTC", "2026-12-27T12:00Z", "2026-12-01 00:00"],
  ])
    assert.equal(last(when, where, Date.parse(now)), was);
  assert.throws(() => last("sometimes"), /isn't a time/);
  assert.throws(() => last("day 09:00", "Mars"), /time zone/);
});
test("a task that gets to its status starts a project, once, and what was there before doesn't", async () => {
  await until(() => asked.length);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!existsSync(join(root, "cedar/old")));
  tasks = [
    ...tasks,
    {
      id: "t1",
      name: "Spring: the [big] one",
      status: { status: "READY" },
      text_content: "Say it plainly.",
      url: "https://app.clickup.com/t/t1",
      due_date: "1798761600000",
    },
    { id: "t2", name: "Not yet", status: { status: "open" } },
  ];
  await until(() => existsSync(join(root, "cedar/spring-the-big-one/brief.md")));
  const is = has("spring-the-big-one");
  for (const line of [
    "name: Spring: the big one",
    "product: ad",
    "due: 2027-01-01",
    "task: t1",
    "by: ann",
    "size: 1080x1920",
    "Say it plainly.",
    "Keep it short.",
  ])
    assert.ok(is.includes(line), line);
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(
    !existsSync(join(root, "cedar/spring-the-big-one-2")) &&
      !existsSync(join(root, "cedar/not-yet")),
  );
});
test("somebody outside fills in one form, and gets nothing else", async () => {
  const at = "for/abcdefghijklmnop/",
    is = await (await fetch(`${s.url}${at}api`)).json();
  assert.equal(is.guest, true);
  assert.equal(is.form.product, "ad");
  assert.equal(is.products[0].text, "");
  assert.ok(!JSON.stringify(is).includes("Be kind") && !JSON.stringify(is).includes("spring"));
  assert.equal((await fetch(`${s.url}${at}files/cedar/space.md`)).status, 404);
  assert.equal((await fetch(`${s.url}for/abcdefghijklmnoq/api`)).status, 404);
  assert.equal((await post(`${at}api/cedar/note`, { args: ["x"] })).status, 400);
  const no = await post(`${at}api/cedar/new`, { said: { Brief: "Hello" } });
  assert.match((await no.json()).error, /Footage/);
  // nothing they write can pass for the brief's own first lines
  const ok = await post(`${at}api/cedar/new`, {
    name: "May\nby: boss",
    said: {
      Brief: "Hello",
      Footage: "https://example.com/f",
      "First size": "1:1\nrole: admin",
      "Who to look at": "a.example",
    },
  });
  assert.equal(ok.status, 200, await ok.clone().text());
  const got = has((await ok.json()).project),
    head = got.split("---")[1];
  assert.match(head, /^name: May by: boss$/m);
  assert.match(head, /^by: ann$/m);
  assert.ok(!/^role:/m.test(head));
  assert.match(got, /https:\/\/example\.com\/f couldn't be had/);
  assert.match(
    readFileSync(join(root, "cedar/space.md"), "utf8"),
    /watch: \[https:\/\/a\.example\]/,
  );
});
test("another app sends what it has, by whatever names", async () => {
  const r = await post("for/abcdefghijklmnop/", {
      title: "From a zap",
      text: "Three hooks",
      Colour: "red",
    }),
    { project } = await r.json();
  assert.equal(project, "from-a-zap");
  assert.match(has(project), /Three hooks\n\nColour: red\n\nKeep it short\./);
  assert.equal((await post("for/abcdefghijklmnop/", [])).status, 400);
});
test("what agents use is counted by the token, and stops at a project's budget, then goes on when somebody says so", async () => {
  const usage = { inputTokens: 1e6, outputTokens: 1e5, cachedReadTokens: 5e5 };
  assert.equal(cost("claude-opus-5-6", usage).toFixed(2), "4.10");
  // one that's new costs what the dearest does
  assert.equal(cost("somebody-else-9", { inputTokens: 1e6, outputTokens: 0 }), 8);
  const dir = join(root, "cedar/from-a-zap"),
    p = open(join(root, "cedar/raea.db"), dir);
  assert.equal(budget(p), 2);
  const m = meter(dir, budget(p));
  m.add(1.5);
  let said;
  assert.throws(
    () => m.add(0.6),
    (e) => ((said = e), e.ask && /\$2/.test(e.message)),
  );
  m.end();
  assert.equal(used(root).by["cedar/from-a-zap"].toFixed(1), "2.1");
  assert.throws(() => meter(dir, 2).check(), /\$2/);
  await p.edit({ by: "agent", who: "raea" }, () => [{ op: "ask", text: said.message }]);
  assert.equal(budget(p), 2);
  const { id } = p.log().at(-1);
  await p.edit({ by: "person", who: "ann", note: id }, () => [{ op: "answer", text: "Go on" }]);
  assert.equal(budget(p), 4);
  p.close();
  meter(dir, 4).check();
  // the whole workspace's, over all of them
  const other = meter(join(root, "cedar/may-by-boss"), 100);
  assert.throws(
    () => other.add(3),
    (e) => !e.ask && /this month's \$5/.test(e.message),
  );
});
test("a way in that can't work says why", () => {
  const [form] = starts(root).filter((x) => x.name === "form");
  assert.equal(wrong(root, form), undefined);
  assert.match(wrong(root, { ...form, space: "nowhere" }), /space/);
  assert.match(wrong(root, { ...form, link: undefined }), /what starts it/);
  assert.deepEqual(
    filled(root, form, {
      name: "",
      text: "See https://drive.google.com/drive/folders/abcdef123456 and https://x.example/a",
    }).links,
    ["https://drive.google.com/drive/folders/abcdef123456"],
  );
  assert.equal(sent(root, form, { due: "2027-02-01" }).said.Due, "2027-02-01");
});
