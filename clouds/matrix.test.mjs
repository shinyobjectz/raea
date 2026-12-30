// A client's space with a part of their own in it, on this computer: `bun matrix.test.mjs`, with nobody's account. Several people use
// it, and raea's own server talks to it as it would to a client's.
import { ConvexClient } from "convex/browser";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { up } from "./up.mjs";

const at = mkdtempSync(join(tmpdir(), "clouds-")),
  open = [];
cpSync(join(import.meta.dir, "matrix/example"), at, { recursive: true });
cpSync(join(import.meta.dir, "app/package.json"), join(at, "package.json"));
symlinkSync(join(import.meta.dir, "node_modules"), join(at, "node_modules"));
let db;
try {
  db = await up(at, { quiet: true });
  const { convex, raea } = db,
    person = async (email) => {
      const c = new ConvexClient(db.url);
      if (email) c.setAuth(async () => db.as(email));
      open.push(c);
      return c;
    },
    project = "autumn",
    refused = (p, why) => assert.rejects(p, (e) => why.test(String(e.data ?? e.message)));
  for (const [email, name, approves] of [
    ["ana@harbour.test", "Ana", true],
    ["ben@harbour.test", "Ben", false],
  ])
    convex("run", "people:add", JSON.stringify({ email, name, approves }));
  const [ana, ben, nobody, stranger] = [
    await person("ana@harbour.test"),
    await person("ben@harbour.test"),
    await person(),
    await person("eve@elsewhere.test"),
  ];

  // raea says what there's to be, and then what it made
  const videos = ["price", "smell"].flatMap((opening) =>
    ["1080x1920", "1080x1080"].map((size) => ({ opening, size })),
  );
  assert.deepEqual(await raea("plan", { project, title: "Autumn" }, "wrong"), { status: 401 });
  await raea("plan", { project, title: "Autumn", videos });
  const make = (f, from) =>
      raea("made", { project, who: "raea", for: f, from, file: `https://files.test/${from}.mp4` }),
    seen = [],
    waits = [];
  ben.onUpdate("ads:matrix", { project }, (m) => {
    seen.push(m);
    for (const w of waits.splice(0)) w.is(m) ? w.go(performance.now()) : waits.push(w);
  });
  const until = (is) => new Promise((go) => waits.push({ is, go })),
    on = (m, f) => m.videos.find((x) => Object.entries(f).every(([k, y]) => x.factors[k] === y));
  const ns = await Promise.all(videos.map((f, i) => make(f, `r${i}`)));
  assert.equal(await make(videos[0], "r0"), ns[0], "sent twice, there once");
  let m = await ana.query("ads:matrix", { project });
  assert.deepEqual(
    m.videos.map((x) => [x.standing, x.versions]),
    videos.map(() => ["review", 1]),
  );

  // one note to a whole row, by somebody who may say but not approve
  await refused(nobody.query("ads:matrix", { project }), /sign in first/);
  await refused(stranger.query("ads:matrix", { project }), /sign in first/);
  await ben.mutation("ads:say", {
    project,
    text: "The price is too small",
    for: { opening: "price" },
  });
  m = await ana.query("ads:matrix", { project });
  assert.deepEqual(
    m.videos.map((x) => x.standing),
    ["changes", "changes", "review", "review"],
  );
  assert.equal(m.notes[0].who, "Ben");
  await refused(ben.mutation("ads:approve", { project, on: ns[2] }), /Ben can't approve/);
  await refused(
    ben.mutation("ads:say", { project, text: "x", for: { opening: "no" } }),
    /no video/,
  );

  // raea reads it, answers, and makes them again
  const [heard] = (await raea("since", { project, n: ns.at(-1) })).filter((e) => e.op === "note");
  assert.deepEqual(heard.for, { opening: "price" });
  await raea("answer", { project, who: "raea", on: heard.n, text: "Twice the size" });
  assert.equal(on(await ana.query("ads:matrix", { project }), videos[0]).standing, "changing");
  const again = await make(videos[0], "r4");
  assert.equal(on(await ana.query("ads:matrix", { project }), videos[0]).standing, "review");

  // a yes is to the version that was watched, and the client's own calendar goes by it
  await refused(ana.mutation("ads:approve", { project, on: ns[0] }), /newer version/);
  const book = { cafe: "Quay", day: "2027-01-04", project, video: on(m, videos[0]).id };
  await refused(ana.mutation("slots:book", book), /nobody approved/);

  // how long until somebody else sees it
  const took = [];
  for (let i = 0; i < 20; i++) {
    const sees = until((x) => x.notes.some((n) => n.text === `said ${i}`)),
      t = performance.now();
    await ana.mutation("ads:say", { project, text: `said ${i}`, for: { opening: "smell" } });
    took.push((await sees) - t);
  }
  took.sort((a, b) => a - b);
  const sees = until((x) => on(x, videos[0]).standing === "approved");
  await ana.mutation("ads:approve", { project, on: again });
  await sees;
  await ana.mutation("slots:book", book);
  await raea("made", {
    project,
    who: "raea",
    for: videos[0],
    from: "r5",
    file: "https://files.test/r5.mp4",
  });
  assert.deepEqual(await ana.query("slots:calendar", { project }), [
    { cafe: "Quay", day: "2027-01-04", standing: "review" },
  ]);
  console.log(
    `all of it holds. Somebody else sees a note after ${took[10].toFixed(0)} ms, the middle of 20; the slowest ${took.at(-1).toFixed(0)} ms`,
  );
} finally {
  await Promise.all(open.map((c) => c.close()));
  db?.stop();
  rmSync(at, { recursive: true, force: true });
}
process.exit(process.exitCode ?? 0);
