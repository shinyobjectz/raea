// What's kept in a bucket: everything as it changes, back as it was at any time, and big old files only there.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { keeper, restore } from "../../sdk/keep.ts";
import { clear } from "./clear.mjs";

// as much of S3 as is asked for
const objects = new Map(),
  parts = new Map(),
  s3 = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url),
        key = decodeURIComponent(url.pathname.split("/").slice(2).join("/")),
        q = url.searchParams;
      if (q.has("uploads"))
        return new Response(
          `<InitiateMultipartUploadResult><UploadId>${key}</UploadId></InitiateMultipartUploadResult>`,
        );
      if (req.method === "PUT") {
        const is = Buffer.from(await req.arrayBuffer());
        if (q.has("partNumber")) parts.set(`${key} ${q.get("partNumber")}`, is);
        else objects.set(key, is);
        return new Response("", { headers: { etag: '"x"' } });
      }
      if (req.method === "POST") {
        const mine = [...parts]
          .filter(([k]) => k.startsWith(`${key} `))
          .sort((a, b) => +a[0].split(" ").at(-1) - +b[0].split(" ").at(-1));
        objects.set(key, Buffer.concat(mine.map(([, b]) => b)));
        return new Response(
          "<CompleteMultipartUploadResult><ETag>x</ETag></CompleteMultipartUploadResult>",
        );
      }
      if (req.method === "DELETE")
        return (objects.delete(key), new Response(null, { status: 204 }));
      if (!key) {
        const all = [...objects.keys()].filter((k) => k.startsWith(q.get("prefix") ?? "")).sort(),
          from = +(q.get("continuation-token") ?? 0),
          more = from + 2 < all.length;
        return new Response(
          `<?xml version="1.0"?><ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ""}${all
            .slice(from, from + 2)
            .map((k) => `<Contents><Key>${k}</Key><Size>${objects.get(k).length}</Size></Contents>`)
            .join("")}</ListBucketResult>`,
        );
      }
      return objects.has(key) ? new Response(objects.get(key)) : new Response("", { status: 404 });
    },
  }),
  to = new Bun.S3Client({
    endpoint: `http://localhost:${s3.port}`,
    bucket: "b",
    accessKeyId: "a",
    secretAccessKey: "s",
  }),
  root = mkdtempSync(join(tmpdir(), "raea-kept-")),
  other = mkdtempSync(join(tmpdir(), "raea-back-")),
  put = (file, text, ago = 60) => {
    const at = join(root, file);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, text);
    utimesSync(at, Date.now() / 1000 - ago, Date.now() / 1000 - ago);
  };
after(() => {
  s3.stop(true);
  clear(root, other);
});

test("everything is kept as it changes, and is back as it was at a time", async () => {
  put("oak/workspace.md", "---\nname: Oak\n---\n");
  put("oak/cedar/brief.md", "one");
  put("oak/cedar/.secret", "x");
  put(".homes/oak/login", "x");
  const db = new DatabaseSync(join(root, "oak/cedar/raea.db"));
  db.exec("CREATE TABLE t (n); INSERT INTO t VALUES (7)");
  utimesSync(join(root, "oak/cedar/raea.db"), 1e9, 1e9);
  const k = keeper(root, to);
  assert.equal(await k.round(), 3);
  assert.equal(await k.round(), 0, "nothing is sent twice");
  assert.ok(
    ![...objects.keys()].some((x) => /login|secret/.test(x)),
    "no sign-in leaves the server",
  );
  const then = new Date();
  await new Promise((r) => setTimeout(r, 5));
  put("oak/cedar/brief.md", "two", 50);
  await k.round();
  rmSync(join(root, "oak/cedar/brief.md"));
  await k.round();
  assert.equal(await restore(join(other, "now"), to), 2, "what was taken away stays away");
  assert.equal(await restore(join(other, "then"), to, { at: then, only: "oak" }), 3);
  assert.equal(readFileSync(join(other, "then/oak/cedar/brief.md"), "utf8"), "one");
  const back = new DatabaseSync(join(other, "then/oak/cedar/raea.db"));
  assert.equal(back.prepare("SELECT n FROM t").get().n, 7);
  back.close();
  db.close();
  // after a month, what it was isn't kept any more
  const before = objects.size;
  await keeper(root, to, { long: -1 }).round();
  assert.equal(before - objects.size, 3);
});

test("one that can't be kept doesn't hold up the rest, whatever its date", async () => {
  put("oak/ash/broken.db", "this isn't a database");
  put("oak/ash/tomorrow.md", "dated ahead", -86400);
  await assert.rejects(keeper(root, to).round(), /^Error: oak\/ash\/broken\.db: /);
  assert.ok([...objects.keys()].some((k) => k.startsWith("oak/ash/tomorrow.md/")));
  clear(join(root, "oak/ash"));
});

test("a big old file can be only in the bucket, and is back whole when it's asked for", {
  skip: process.platform === "win32",
}, async () => {
  const clip = Buffer.alloc(9e6, "footage ");
  put("oak/cedar/clip.mp4", clip, 86400);
  const k = keeper(root, to, { big: 1e6, old: 1000 }),
    file = join(root, "oak/cedar/clip.mp4");
  await k.round();
  const was = statSync(file);
  assert.equal(k.clear(2), 1);
  const now = statSync(file);
  assert.deepEqual([now.size, Math.floor(now.mtimeMs)], [was.size, Math.floor(was.mtimeMs)]);
  assert.ok(now.blocks < was.blocks / 4, "it takes no room");
  assert.equal(await k.round(), 0, "what's left of it isn't kept in its place");
  assert.ok(k.away("oak/cedar/clip.mp4"));
  await Promise.all([k.back("oak/cedar"), k.back("oak/cedar/clip.mp4")]);
  assert.ok(readFileSync(file).equals(clip));
  assert.equal(await k.round(), 0);
  assert.ok(existsSync(file) && !k.away("oak/cedar/clip.mp4"));
});

test("a workspace's applications are kept, and come back with it", async () => {
  const from = mkdtempSync(join(tmpdir(), "raea-screens-")),
    put = (f, text) => {
      mkdirSync(dirname(join(from, f)), { recursive: true });
      writeFileSync(join(from, f), text);
      utimesSync(join(from, f), 1e9, 1e9);
    };
  for (const w of ["ash", "yew"]) {
    put(`${w}/workspace.md`, "---\nname: W\n---\n");
    put(`.door/screens/${w}/shots/screen.json`, `{"live":1,"of":"${w}"}`);
    put(`.door/screens/${w}/shots/1.html`, "<body>1");
  }
  put(".door/key", "SECRET");
  const k = keeper(from, to);
  await k.round();
  k.stop();
  assert.ok(![...objects.keys()].some((o) => /\.door\/(key|kept)/.test(o)), "never the door's own");
  const back = mkdtempSync(join(tmpdir(), "raea-screens-"));
  await restore(back, to, { only: "ash" });
  assert.match(readFileSync(join(back, ".door/screens/ash/shots/screen.json"), "utf8"), /"live":1/);
  assert.ok(existsSync(join(back, ".door/screens/ash/shots/1.html")));
  assert.ok(!existsSync(join(back, ".door/screens/yew")), "and only its own");
  clear(from, back);
});
