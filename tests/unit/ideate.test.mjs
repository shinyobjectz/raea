// Ideate's side of the talk, with a stand-in for the model and for Cartesia: what the model is told, what comes of its
// tools, what it's told back, what is counted, and that the brief it leaves starts a project as a form does.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { clear, folder, lend } from "./clear.mjs";

const { root, put } = folder("ideate");
put("workspace.md", "---\nname: Oak\nlimit: 1\n---\n");
put("cedar/space.md", "---\nname: Cedar\nidentity: acme\n---\nSells garden sheds.\n");
put("cedar/may/brief.md", "---\nname: May\n---\nA shed that costs $& less.\n");
put("identities/acme/identity.md", "---\nname: Acme\n---\nPlain words only.\n");
put(
  "workflow/products/cut.md",
  "---\nname: Cut\nmakes: A cut of footage\n---\n\n## Form\n- What is it? (long, needed)\n- Footage (files, needed)\n- Size (9:16 | 1:1, usually 9:16)\n",
);
const asked = [],
  /** what the model says next: words, and tools with what they're given */
  next = [],
  others = Bun.serve({
    port: 0,
    async fetch(req) {
      const { pathname: at } = new URL(req.url),
        body = req.method === "POST" ? await req.json() : {},
        { authorization: key, "cartesia-version": version } = req.headers.toJSON();
      asked.push({ at, body, key, version });
      if (at === "/voice/access-token") return Response.json({ token: "for a minute" });
      if (at === "/apps/toolkits")
        return Response.json({
          items: ["dropbox", "slack"].map((slug) => ({
            slug,
            name: slug === "slack" ? "Slack" : "Dropbox",
            composio_managed_auth_schemes: ["OAUTH2"],
          })),
        });
      if (at === "/apps/auth_configs") return Response.json({ items: [] });
      if (at === "/apps/connected_accounts")
        return Response.json({
          items: [{ id: "s", user_id: "mine", status: "ACTIVE", toolkit: { slug: "slack" } }],
        });
      const { says, does = [] } = next.shift(),
        delta = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
      // the words in two halves and each tool's input too, as they really come
      return new Response(
        [
          ": OPENROUTER PROCESSING\n\n",
          ...(says ? [says.slice(0, 3), says.slice(3)].map((content) => delta({ content })) : []),
          ...does.flatMap(([name, input], index) => {
            const s = JSON.stringify(input);
            return [
              { index, id: `c${index}`, function: { name, arguments: s.slice(0, 5) } },
              { index, function: { arguments: s.slice(5) } },
            ].map((t) => delta({ tool_calls: [t] }));
          }),
          `data: ${JSON.stringify({ choices: [], usage: { cost: 0.01 } })}\n\ndata: [DONE]\n\n`,
        ].join(""),
      );
    },
  }),
  back = lend({
    RAEA_OUTSIDE: `${others.url}`.replace(/\/$/, ""),
    OPENROUTER_API_KEY: "brain-key",
    CARTESIA_API_KEY: "voice-key",
    COMPOSIO_API_KEY: "apps-key",
  });
const { serve } = await import("../../sdk/serve.ts");
const { filled } = await import("../../sdk/edit/form.ts");
const s = serve(root, { port: 0, person: "ann" });
after(() => {
  s.stop();
  others.stop(true);
  back();
  clear(root);
});
const post = (path, body) =>
    fetch(new URL(`api/cedar/${path}`, s.url), { method: "POST", body: JSON.stringify(body) }),
  EMPTY = { title: "", parts: [], said: {}, files: [], links: [] },
  say = async (said, more = {}) => {
    const r = await post("ideate", { said, turns: [], brief: EMPTY, ...more });
    assert.equal(r.status, 200);
    return (await r.text())
      .split("\n\n")
      .filter(Boolean)
      .map((x) => JSON.parse(x.slice(6)));
  },
  model = () => asked.filter((a) => a.at === "/brain/chat/completions"),
  counted = () =>
    readFileSync(join(root, "spent.csv"), "utf8")
      .trim()
      .split("\n")
      .map((l) => l.split(","));

test("it's told what the space knows, speaks as it thinks, and writes the brief", async () => {
  const parts = [{ name: "The idea", text: "A shed that opens like a door." }];
  next.push({
    says: "Open the door first.",
    does: [
      ["write", { title: "The door", parts, ready: false }],
      ["pick", { product: "cut", answers: [{ question: "Size", answer: "1:1" }] }],
    ],
  });
  const l = await say("sheds", { aloud: true, heard: 10 }),
    [{ body, key }] = model(),
    [system, last] = body.messages;
  assert.equal(key, "Bearer brain-key");
  for (const w of [
    "Sells garden sheds.",
    "Plain words only.",
    "costs $& less",
    '"Size", 9:16 | 1:1',
  ])
    assert.ok(system.content.includes(w), w);
  assert.ok(!/\{\w+\}/.test(system.content), "nothing is left to fill in");
  assert.ok(last.content.endsWith("sheds"));
  assert.deepEqual(l.slice(0, 2), [{ say: "Ope" }, { say: "n the door first." }]);
  assert.deepEqual(l[2].pick, { product: "cut", said: { Size: "1:1" } });
  assert.deepEqual(l[3], { write: { title: "The door", parts }, ready: false });
  assert.deepEqual(
    l[4].turns.map((t) => t.role),
    ["user", "assistant", "tool", "tool"],
  );
  assert.equal(l[4].turns[0].content, "sheds", "the brief isn't kept again with every turn");
  assert.equal(model().length, 1, "it has said its piece, so it isn't asked again");
  // ten seconds heard, then the model's cent and twenty letters spoken
  assert.deepEqual(
    counted().map((l) => l.slice(1)),
    [
      ["cedar", "ideate", "0.00195"],
      ["cedar", "ideate", "0.0113"],
    ],
  );
});

test("what can't be is told back to it: a form that's still lacking, and an app that isn't there", async () => {
  next.push(
    {
      does: [
        ["suggest", { what: "app", app: "Dropbox", why: "Your footage is there" }],
        ["suggest", { what: "app", app: "slack", why: "" }],
        ["suggest", { what: "app", app: "Nowhere", why: "" }],
        ["write", { title: "", parts: [{ name: "a", text: "b" }], ready: true }],
      ],
    },
    { says: "Where's the footage?" },
  );
  const l = await say("make it", {
      brief: { ...EMPTY, product: "cut", parts: [{ name: "a", text: "a" }] },
    }),
    { messages } = model().at(-1).body,
    back = messages.filter((m) => m.role === "tool").map((m) => m.content);
  assert.ok(messages.some((m) => m.role === "user" && m.content.includes('answer to "Footage"')));
  assert.equal(l[0].suggest.app.id, "dropbox");
  assert.equal(l[1].ready, false);
  assert.match(back.join("\n"), /Done\.\nslack is connected already\.\nNowhere isn't .*\nIt isn't/);
});

test("when it says it will write and doesn't, it's asked to", async () => {
  next.push(
    { says: "I'll write it.", does: [["pick", { product: "cut", answers: [] }]] },
    { does: [["write", { title: "", parts: [{ name: "a", text: "b" }], ready: false }]] },
  );
  const l = await say("a shed");
  assert.match(model().at(-1).body.messages.at(-1).content, /nothing on the brief yet/);
  assert.equal(l.filter((m) => m.write).length, 1);
});

test("the brief starts a project, and a part that's written again stays in its place", async () => {
  const { rewritten } = await import("../../sdk/edit/form.ts"),
    parts = ["One", "Two"].map((name) => ({ name, text: name })),
    d = rewritten(
      {
        ...EMPTY,
        title: "Doors",
        product: "cut",
        files: [
          { name: "a.mp4", folder: "Clips", use: "a.mp4" },
          { name: "Sheds", folder: "Briefs", use: "../sheds/brief.md", brief: "sheds" },
        ],
        parts,
      },
      {
        parts: [
          { name: "one", text: "First" },
          { name: "Two", text: "" },
          { name: "Three", text: "3" },
        ],
      },
    );
  assert.deepEqual(
    d.parts.map((x) => x.text),
    ["First", "3"],
  );
  const form = (await (await fetch(new URL("api", s.url))).json()).products[0].form;
  writeFileSync(join(root, "workspace.md"), "---\nname: Oak\nlimit: 1\npaused: yes\n---\n");
  const { project } = await (await post("new", filled(form, d))).json(),
    text = readFileSync(join(root, "cedar", project, "brief.md"), "utf8");
  assert.equal(project, "doors");
  assert.match(
    text,
    /size: 1080x1920[^]*## one\nFirst\n\n## Three\n3\n\nGo by these briefs too: \.\.\/sheds\/brief\.md\.\n\nUse this: a\.mp4\./,
  );
});

test("the page gets a pass for a minute and never a key, and what's listened to is counted", async () => {
  const r = await (await post("ideate/voice", {})).json(),
    { key, version, body } = asked.at(-1);
  assert.deepEqual([r.token, key, body.expires_in], ["for a minute", "Bearer voice-key", 60]);
  assert.equal(version, r.version);
  assert.ok(!JSON.stringify(r).includes("voice-key"));
  assert.equal(await (await post("ideate/voice", { heard: 100 })).json(), null);
  assert.equal(counted().at(-1)[3], "0.0195");
  await post("ideate/voice", { heard: -100 });
  assert.equal(counted().at(-1)[3], "0.0195", "nobody gets money back");
});

test("it ends where the workspace's money does, and goes on by typing without a voice", async () => {
  delete process.env.CARTESIA_API_KEY;
  const none = await post("ideate/voice", {});
  assert.match((await none.json()).error, /isn’t set up/);
  next.push({ says: "Still here." });
  assert.equal((await say("hello"))[1].say, "ll here.");
  writeFileSync(join(root, "spent.csv"), `${new Date().toISOString()},cedar,ideate,1\n`);
  const r = await post("ideate", { said: "more", turns: [], brief: EMPTY, heard: 100 });
  assert.deepEqual([r.status, (await r.json()).error], [400, "This month’s limit, $1, is spent."]);
  assert.equal(counted().at(-1)[3], "0.0195", "what was heard is counted all the same");
});

test("its own voice, come back through the room, isn't taken for somebody talking", async () => {
  const { theirs } = await import("../../ui/voice.ts"),
    own = "Open on the door and let it swing. Is it their first shed?";
  assert.equal(theirs("open on the door and let it swing", own).text, "", "all of it is its own");
  assert.equal(theirs("is it their first shed no a better one", own).text, "no a better one");
  assert.deepEqual(theirs("yes", own), { text: "yes", fresh: 1 });
});
