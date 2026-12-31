// A link to one project: what whoever it's for sees, what they can do, and what goes out by itself. Everybody else's
// servers are one small made-up one.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { clear, folder, lend, until } from "./clear.mjs";

const { root, put } = folder("shared");
put("oak/workspace.md", "---\nname: Oak\n---\n");
put("oak/people/ann.md", "---\nname: Ann\nemail: ann@oak.example\nrole: admin\n---\n");
put(
  "oak/cedar/space.md",
  "---\nname: Cedar\nclients: [kim@cedar.example]\nfolder: https://drive.google.com/drive/folders/folder12345\nads: [instagram/insta-p]\n---\n",
);
put("oak/cedar/may/brief.md", "---\nname: May\nproduct: still\nby: ann\n---\nA secret plan.\n");
put("oak/cedar/other/brief.md", "Nobody's business.\n");
put(
  "oak/workflow/products/still.md",
  "---\nname: Still\npath: [check, link, them, deliver]\n---\n",
);
put("oak/workflow/steps/check.md", "---\nname: Check\nby: ann\n---\n");
put(
  "oak/workflow/steps/link.md",
  "---\nname: Send the link\nby: send\nto: [email the client, slack #cedar]\n---\n",
);
put("oak/workflow/steps/them.md", "---\nname: With them\nby: client\n---\n");
put(
  "oak/workflow/steps/deliver.md",
  "---\nname: Deliver\nby: send\nto: [drive Finished, instagram]\n---\n",
);
const PIC = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
for (const n of ["one", "two", "three"]) put(`oak/cedar/may/${n}.png`, PIC);

const film = Buffer.alloc(150_000, "footage "),
  signed = (id, user_id, created_at, slug = id) => ({
    id,
    user_id,
    status: "ACTIVE",
    created_at,
    toolkit: { slug },
  }),
  asked = [],
  others = Bun.serve({
    port: 0,
    async fetch(req) {
      const { pathname: at, searchParams: q } = new URL(req.url),
        body = req.method === "POST" ? await req.json() : {};
      asked.push({
        at,
        body,
        key: req.headers.get("x-api-key") ?? req.headers.get("authorization"),
      });
      if (at.startsWith("/zernio/") && req.method !== "GET" && !req.headers.get("idempotency-key"))
        return Response.json({ error: { message: "it needs a key" } }, { status: 400 });
      if (at === "/zernio/posts") return Response.json({ id: "z-post" }, { status: 201 });
      if (at === "/zernio/profiles") return Response.json({ data: [{ id: "p" }] });
      if (at === "/zernio/accounts")
        return Response.json({
          data: ["p", "q"].map((profileId) => ({
            id: `insta-${profileId}`,
            platform: "instagram",
            profileId,
            isActive: true,
          })),
        });
      if (at === "/mail/emails") return Response.json({ id: "1" });
      if (at === "/apps/connected_accounts")
        return Response.json({
          items: [
            signed("ours", "oak", "2", "googledrive"),
            signed("slack", "oak", "1"),
            signed("elms", "elm", "3", "dropbox"),
          ].filter((a) => q.get("user_ids")),
        });
      if (at.endsWith("GET_FILE_METADATA"))
        return Response.json({
          data: { id: "f", name: "Day two", mimeType: "application/vnd.google-apps.folder" },
        });
      if (at.endsWith("FIND_FILE"))
        return Response.json({
          data: {
            files: body.arguments.q.includes("name =")
              ? []
              : [
                  { id: "a", name: "notes.txt", size: "4", mimeType: "text/plain" },
                  { id: "b", name: "pic.png", size: `${film.length}`, mimeType: "image/png" },
                ],
          },
        });
      if (at.endsWith("CREATE_FOLDER"))
        return Response.json({ data: { id: `new ${body.arguments.folder_name}` } });
      if (at.endsWith("/proxy")) {
        const [, from, to] = /(\d+)-(\d+)/.exec(body.parameters[0].value);
        return Response.json({
          status: 206,
          binary_data: { url: `${others.url}part?${from}-${to}` },
        });
      }
      if (at === "/part") {
        const [from, to] = new URL(req.url).search.slice(1).split("-").map(Number);
        return new Response(film.subarray(from, to + 1));
      }
      return Response.json({ data: {} });
    },
  });
const back = lend({
  RAEA_OUTSIDE: `${others.url}`.replace(/\/$/, ""),
  RESEND_API_KEY: "mail-key",
  COMPOSIO_API_KEY: "apps-key",
  ZERNIO_API_KEY: "posts-key",
  RAEA_MODELS: process.env.RAEA_MODELS ?? join(process.env.HOME, ".cache/raea/models"),
});
const { serve } = await import("../../sdk/serve.ts");
const { command } = await import("../../sdk/edit/commands.ts");
const { open } = await import("../../sdk/edit/project.ts");
const may = join(root, "oak/cedar/may");
process.chdir(may);
const s = serve(root, { port: 0, person: "ann" });
after(() => {
  s.stop();
  others.stop(true);
  process.chdir(tmpdir());
  back();
  clear(root);
});
const ask = async (path, body, who) => {
  const r = await fetch(new URL(`@oak/${path}`, s.url), {
    ...(body && { method: "POST", body: JSON.stringify(body) }),
    headers: who ? { "x-raea-guest": encodeURIComponent(who) } : {},
  });
  return {
    status: r.status,
    is: r.headers.get("content-type")?.includes("json") ? await r.json() : undefined,
  };
};
let link;

test("a link shows one project as it was sent, and only what's theirs", async () => {
  await command("made", ["one.png"], {}, may);
  await command("note", ["0:00", "Kim will hate this"], { person: "ann" }, may);
  link = (await ask("api/cedar/share", { project: "may" })).is.link.replace(/.*@oak\//, "");
  await command("made", ["two.png"], {}, may);
  const all = (await ask(`${link}api`)).is;
  assert.ok(all.guest && !JSON.stringify(all).includes("secret"), "the brief stays in");
  const { is: videos } = await ask(`${link}api/cedar/videos`, {});
  assert.deepEqual(
    videos[0].versions.map((v) => v.file),
    ["one.png"],
    "not what's been made since",
  );
  assert.deepEqual(
    (await ask(`${link}api/cedar/note`, {})).is.notes,
    [],
    "nor what's said among those who made it",
  );
  for (const [path, status] of [
    ["files/cedar/may/one.png", 200],
    ["files/cedar/may/two.png", 404],
    ["files/cedar/may/brief.md", 404],
    ["files/cedar/may/..%2Fother%2Fbrief.md", 404],
    ["files/people/ann.md", 404],
    ["api/cedar/brief", 404],
  ])
    assert.equal(
      (await ask(`${link}${path}`, path.startsWith("api") ? {} : undefined)).status,
      status,
      path,
    );
  assert.equal((await ask("for/made-up/api")).status, 404);
  // no link at all isn't the link of a project that was never shared
  for (const path of ["for", "for/", "for//api"]) assert.equal((await ask(path)).status, 404, path);
});

test("they comment and take it back by the name they gave, and are never anybody here", async () => {
  const [video] = (await ask(`${link}api/cedar/videos`, {})).is,
    on = `r${video.versions[0].id}`,
    note = (who, text, more = {}) =>
      ask(`${link}api/cedar/note`, { args: ["0:00", text], on, ...more }, who);
  assert.equal((await note(undefined, "hello")).status, 400);
  const flood = await note("ann", "x".repeat(6e6));
  assert.deepEqual([flood.status, flood.is.error], [400, "that's too long"], "it isn't even read");
  const { is } = await note("ann", "Bluer", { person: "ann" });
  const { notes } = await command("note", [], {}, may);
  assert.equal(notes.find((n) => n.id === is.id).who, "client:ann");
  const mine = notes.find((n) => n.who === "ann");
  assert.equal(
    (await ask(`${link}api/cedar/undo`, { args: [`${mine.id}`] }, "ann")).status,
    400,
    "what the real Ann said stays",
  );
  assert.equal((await ask(`${link}api/cedar/videos`, {})).is[0].standing, "changes");
  assert.equal((await ask(`${link}api/cedar/undo`, { args: [`${is.id}`] }, "ann")).status, 200);
  assert.equal((await ask(`${link}api/cedar/videos`, {})).is[0].standing, "review");
  assert.equal((await ask(`${link}api/cedar/keep`, { args: ["1-2"] }, "ann")).status, 404);
  assert.equal((await ask(`${link}api/cedar/step`, {}, "ann")).status, 404);
  await command("answer", [`${mine.id}`, "ok"], { person: "ann" }, may);
});

test("a step that sends says why it can't on a computer nobody can reach", async () => {
  assert.deepEqual(
    await ask("api/cedar/step", { project: "may" }).then((r) => r.is.error),
    undefined,
  );
  const job = await until(async () =>
    (await ask("api")).is.jobs.find((j) => j.args[0] === "send" && j.state === "failed"),
  );
  assert.match(job.said, /others can't open a link to this computer/);
  assert.equal(asked.filter((a) => a.at === "/mail/emails").length, 0);
});

test("what a step names is sent once each, the client's yes moves it on, and the files go to their folder", async () => {
  const { send } = await import("../../sdk/send.ts");
  Object.assign(process.env, { RAEA_AT: "https://raea.example/@oak/", RAEA_WORKSPACE: "oak" });
  await send(may, () => {});
  const mail = asked.filter((a) => a.at === "/mail/emails");
  assert.equal(mail.length, 1);
  assert.deepEqual(
    [mail[0].body.to, mail[0].body.reply_to, mail[0].key],
    [["kim@cedar.example"], "ann@oak.example", "Bearer mail-key"],
  );
  assert.match(mail[0].body.text, /https:\/\/raea\.example\/@oak\/for\/[\w-]{24}\//);
  const said = asked.find((a) => a.at.endsWith("SLACK_SEND_MESSAGE")).body;
  assert.deepEqual(
    [said.user_id, said.connected_account_id, said.arguments.channel],
    ["oak", "slack", "#cedar"],
  );
  assert.equal((await command("stage", [], {}, may)).at, "them");
  delete process.env.RAEA_AT;
  const [video] = (await ask(`${link}api/cedar/videos`, {})).is;
  assert.equal(
    video.versions.at(-1).file,
    "two.png",
    "the same link shows what was sent this time",
  );
  await ask(`${link}api/cedar/approve`, { args: [`r${video.versions.at(-1).id}`] }, "Kim");
  assert.equal((await command("stage", [], {}, may)).at, "deliver");
  // anybody can see what's posted: a person looks at it first, and only their word starts it
  const sends = async () => (await ask("api")).is.jobs.filter((j) => j.args[0] === "send");
  const { posting } = (await ask("api/cedar/stage", { project: "may" })).is;
  assert.deepEqual(posting, {
    places: [{ app: "instagram", to: "" }],
    files: ["two.png"],
    text: "May",
  });
  assert.equal((await sends()).length, 1, "a yes from the client posts nothing");
  await ask("api/cedar/work", { project: "may" });
  await until(async () => (await sends()).filter((j) => j.state === "failed").length === 2);
  process.env.RAEA_AT = "https://raea.example/@oak/";
  await send(may, () => {});
  const up = asked.filter((a) => a.at.endsWith("UPLOAD_FROM_URL"));
  assert.equal(up.length, 1);
  assert.equal(up[0].body.arguments.parent_folder_id, "new May");
  assert.match(
    up[0].body.arguments.source_url,
    /^https:\/\/raea\.example\/@oak\/for\/.*\/files\/cedar\/may\/two\.png$/,
  );
  const [post, ...more] = asked.filter((a) => a.at === "/zernio/posts");
  assert.deepEqual(
    [more.length, post.body.platforms, post.body.mediaItems[0].url],
    [0, [{ platform: "instagram", accountId: "insta-p" }], up[0].body.arguments.source_url],
  );
  assert.equal((await command("stage", [], {}, may)).at, undefined);
  delete process.env.RAEA_AT;
  // which post it became is kept, so how it does can be read
  const p = open(join(root, "oak/cedar/raea.db"), may);
  assert.deepEqual(p.log().findLast((e) => e.op === "share" && e.posts).posts, {
    "two.png": "z-post",
  });
  p.close();
});

test("somebody's told once, of all that waits, when it has waited a little", async () => {
  const { news, tell } = await import("../../sdk/send.ts"),
    oak = join(root, "oak"),
    l = news(oak);
  assert.ok(
    l.some((n) => n.who === "ann" && /Kim approved it/.test(n.line.says)) || l.length === 0,
  );
  const before = asked.filter((a) => a.at === "/mail/emails").length,
    ago = (m) => new Date(Date.now() - m * 60e3).toISOString(),
    one = (key, when) => ({
      key,
      who: "ann",
      when,
      by: ["email"],
      line: { title: key, says: "<b>", link: "x" },
    });
  const went = await tell(
    oak,
    [
      one("a", ago(10)),
      one("b", ago(20)),
      one("just now", ago(1)),
      one("last week", ago(9999)),
      one("told", ago(10)),
    ],
    (k) => k === "told",
  );
  assert.deepEqual(went, ["a", "b"]);
  const mail = asked.filter((a) => a.at === "/mail/emails").slice(before);
  assert.equal(mail.length, 1);
  assert.match(mail[0].body.subject, /2 things/);
  assert.ok(
    !mail[0].body.html.includes("<b>a</b><p") && !mail[0].body.html.includes("><b></p>"),
    "what's said is words, not a page",
  );
});

test("disconnecting takes this workspace's account, and nobody else's", async () => {
  const { app } = await import("../../sdk/outside.ts");
  await app("forget", { app: "instagram" });
  const gone = asked.filter((a) => a.at.startsWith("/zernio/accounts/")).map((a) => a.at);
  assert.deepEqual(gone, ["/zernio/accounts/insta-p"]);
});

test("files come from an app in parts, whole, and only by this workspace's account", async () => {
  const { bring, look } = await import("../../sdk/apps.ts"),
    LINK = "https://drive.google.com/drive/folders/abcdefghij123?usp=sharing";
  const is = await look(LINK);
  assert.deepEqual([is.name, is.files.map((f) => f.name)], ["Day two", ["pic.png"]]);
  assert.deepEqual(
    await bring(join(root, "oak/cedar"), LINK, () => {}),
    [],
    "a picture isn't footage",
  );
  assert.ok(readFileSync(join(root, "oak/cedar/files/pic.png")).equals(film));
  await assert.rejects(look("https://www.dropbox.com/home/clips"), /Dropbox isn't connected/);
  await assert.rejects(look("https://evil.example/x"), /isn't a link raea can open/);
});

test("a report that's sent shows the posts it names, and nothing else that's known", async () => {
  const at = "oak/birch",
    site = "https://www.tiktok.com/@elm",
    post = (n) => ({
      id: `tiktok-${n}`,
      on: "tiktok",
      url: `${site}/video/${n}`,
      text: `post ${n}`,
      at: 1.7e12,
      views: 100 * n,
      picture: `posts/tiktok-${n}.png`,
    });
  put(`${at}/space.md`, `---\nname: Birch\nwatch: [${site}]\n---\n`);
  put(`${at}/research/elm/identity.md`, `---\nname: Elm\nlink: ${site}\nlogo: logo.png\n---\n`);
  put(`${at}/research/elm/logo.png`, PIC);
  put(
    `${at}/research/elm/found.json`,
    JSON.stringify({ when: "", pages: [], posts: [1, 2, 3].map(post), comments: [] }),
  );
  for (const n of [1, 2, 3]) put(`${at}/research/elm/posts/tiktok-${n}.png`, PIC);
  put(`${at}/research.csv`, "id,opening\ntiktok-1,joke\ntiktok-2,joke\ntiktok-3,price\n");
  put(`${at}/factors/opening.csv`, "value,means,also\njoke,a joke,\nprice,a price,\n");
  put(`${at}/week/brief.md`, "---\nname: Week\nby: ann\n---\n");
  put(
    `${at}/week/report.md`,
    `# Jokes\n\nLook at [this one](${site}/video/1).\n\n## By opening\n\n<Compare by="opening" />\n`,
  );
  const week = join(root, at, "week");
  await command("made", ["report.md"], {}, week);

  const { news } = await import("../../sdk/send.ts"),
    told = () => news(join(root, "oak")).filter((n) => n.key.startsWith("birch/week read"));
  assert.deepEqual(
    told().map((n) => n.who),
    ["ann"],
    "a new report is for everybody here",
  );
  await command("read", ["r1"], { person: "ann" }, week);
  assert.deepEqual(told(), [], "until they've read it");

  // what raea did for ann is news to her, and what she did herself isn't
  put(`${at}/lane/brief.md`, "---\nname: Lane\nproduct: still\nby: ann\n---\n");
  const { open } = await import("../../sdk/edit/project.ts"),
    lane = open(join(root, at, "raea.db"), join(root, at, "lane")),
    steps = () => news(join(root, "oak")).filter((n) => n.key.startsWith("birch/lane step")).length;
  for (const [by, n] of [
    ["agent", 1],
    ["person", 0],
  ]) {
    await lane.edit({ by, who: "ann" }, () => [{ op: "step", to: "check" }]);
    assert.equal(steps(), n, by);
  }
  lane.close();

  const to = (await ask("api/birch/share", { project: "week" })).is.link.replace(/.*@oak\//, ""),
    { is: page } = await ask(`${to}api`),
    { is: known } = await ask(`${to}api/birch/learn`, {});
  assert.deepEqual(
    page.spaces[0].watching.map((w) => [w.name, w.posts]),
    [["elm", []]],
  );
  assert.deepEqual(
    known.research.map((r) => [r.id, r.text, r.factors.opening]),
    [
      ["tiktok-1", "post 1", "joke"],
      ["tiktok-2", "", "joke"],
      ["tiktok-3", "", "price"],
    ],
    "what's only counted is only a count",
  );
  for (const [file, status] of [
    ["elm/posts/tiktok-1.png", 200],
    ["elm/logo.png", 200],
    ["elm/posts/tiktok-2.png", 404],
    ["elm/found.json", 404],
  ])
    assert.equal((await ask(`${to}files/birch/research/${file}`)).status, status, file);
  assert.equal(
    (await ask(`${link}api/cedar/learn`, {})).status,
    404,
    "one with no report has none",
  );
});
