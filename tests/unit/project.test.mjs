// A project's file and its automations, against crashes, crowds, damage and nonsense. All the media is made here.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  copyFileSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  readdirSync,
  rmSync,
  writeFileSync,
  writeSync,
  closeSync,
  chmodSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { runAutomation } from "../../sdk/edit/automate.ts";
import { beatsOf } from "../../sdk/edit/beats.ts";
import { end, plays, RATE, spans } from "../../sdk/edit/cut.ts";
import { group } from "../../sdk/edit/listen.ts";
import { between } from "../../sdk/edit/look.ts";
import { open, eyes } from "../../sdk/edit/project.ts";
import { transcript } from "../../sdk/edit/read.ts";
import { ffmpegNow } from "../../sdk/ffmpeg.ts";
import { clear, folder, forget } from "./clear.mjs";

const { root } = folder("project"),
  cli = resolve(import.meta.dirname, "../../sdk/cli.mjs");
process.env.RAEA_HOME = root; // its own turns, whatever else this computer is doing
after(() => clear(root));
const said = (list) => list.map(([text, from, to]) => ({ text, from, to })),
  words = (list) => JSON.stringify(said(list));
const SAID = [
  ["This", 0.5, 0.8],
  ["is", 0.8, 1],
  ["um", 1.1, 1.4],
  ["Cedar", 1.5, 2],
  ["and", 4, 4.2],
  ["this", 4.3, 4.6],
  ["is-", 4.6, 4.9],
  ["this", 5, 5.3],
  ["is", 5.3, 5.6],
  ["good", 5.7, 6.2],
  ["very", 6.3, 6.6],
  ["very", 6.7, 7],
  ["good", 7.1, 7.6],
];
// a tone wherever there's a word, quiet noise elsewhere
const clip = join(root, "clip.mp4"),
  on = SAID.map(([, a, b]) => `between(t,${a},${b})`).join("+");
ffmpegNow([
  ..."-f lavfi -i testsrc2=s=160x90:r=30:d=10 -f lavfi -i".split(" "),
  `aevalsrc='(${on})*0.3*sin(2*PI*220*t)+0.0005*random(0)':s=48000:d=10`,
  ..."-c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -shortest".split(" "),
  clip,
]);
writeFileSync(join(root, "clip.words.json"), words(SAID));
// read once: looking through a clip takes a while
const first = open(join(root, "raea.db"));
await first.add(clip);
first.close();
/** The clip and what's known of it, in another folder. */
const copied = (dir) => {
  mkdirSync(dir);
  for (const f of ["clip.mp4", "clip.words.json", "raea.db"])
    cpSync(join(root, f), join(dir, f), { preserveTimestamps: true });
};
let n = 0;
const fresh = async () => {
  const dir = join(root, `p${n++}`);
  copied(dir);
  return { p: open(join(dir, "raea.db")), dir, db: join(dir, "raea.db") };
};
const me = { by: "person", who: "sam" },
  agent = { by: "agent", who: "agent" },
  heard = (p) =>
    p
      .cut()
      .words.filter(plays)
      .map((w) => w.text)
      .join(" "),
  all = [{ op: "keep", source: 1, from: 0, to: 9 * RATE }];
const again = async (p, name, options) => {
  const was = p.head();
  await p.edit(agent, () => use(name, options));
  return p.head() - was - 1;
};
const use = (name, options = {}) => [{ op: "use", name, options }],
  /** The edits of one kind that these words, or these seconds, come to. */
  edits = (p, op, ids) => p.ranges(ids).map(({ words: _, ...r }) => ({ op, ...r })),
  raea = (dir, ...args) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, cli, ...args], {
      cwd: dir,
      env: process.env,
    });
    return { code: exitCode, out: `${stdout}${exitCode ? stderr : ""}` };
  },
  /** The same, of commands that have to work, for what they say. */
  sure =
    (dir) =>
    (...args) => {
      const { code, out } = raea(dir, ...args);
      assert.equal(code, 0, `${args.join(" ")}: ${out}`);
      return out;
    },
  automation = (dir, name, how) => {
    mkdirSync(join(dir, "automations"), { recursive: true });
    writeFileSync(
      join(dir, "automations", `${name}.ts`),
      `import { automation, remark, remove } from "raea/automation";\nexport default automation(${how});`,
    );
  },
  /** A film's file: what it takes from raea, and what it is. */
  scene = (dir, takes, is, file = "s.tsx") =>
    writeFileSync(
      join(dir, file),
      `import { ${takes}, film } from "raea"; export default film({ ${is} });`,
    ),
  /** A finished video's first picture, as its dots' colors. */
  dots = (file) =>
    ffmpegNow(["-i", file, ..."-frames:v 1 -pix_fmt rgb24 -f rawvideo -".split(" ")]);

test("a shot every video shares can lose words, or go, in only some of them", async () => {
  const { p, dir } = await fresh();
  const ok = sure(dir),
    has = (f) =>
      p
        .cut(f)
        .words.filter(plays)
        .map((w) => w.id);
  ok("keep", "1-5");
  ok("keep", "6-13", "--in", "opening=a");
  ok("keep", "10-13", "--in", "opening=b");
  ok("remove", "2", "--in", "opening=a");
  assert.deepEqual([has({ opening: "a" })[1], has({ opening: "b" })[1]], [3, 2]);
  ok("remove", "p1", "--in", "opening=b");
  assert.equal(has({ opening: "b" })[0], 10);
  assert.equal(has({ opening: "a" })[0], 1, "it's still in the other");
  assert.match(raea(dir, "remove", "p1", "--in", "opening=b").out, /changes nothing/);
  // a shot for one size leaves the film its other sizes, when it's made and afterwards
  ok("keep", "7", "--in", "opening=a,size=64x64");
  scene(
    dir,
    "Cut",
    'width: 64, height: 96, frames: 2, sizes: ["64x96", "64x64"], view: () => <div />',
  );
  ok("render", "s.tsx", "o.mp4", "--all");
  const made = ok("videos");
  for (const o of ["a", "b"])
    for (const size of ["64x64", "64x96"])
      assert.match(made, new RegExp(`looked at  opening=${o},size=${size}  r`));
  p.close();
});

test("one scene makes a video for each line of a table, and an automation can be for some of them", async () => {
  const { p, dir } = await fresh();
  const ok = sure(dir),
    offers = join(dir, "factors/offer.csv");
  ok("keep", "1-13");
  mkdirSync(join(dir, "factors"));
  writeFileSync(offers, 'offer,color,says\nsummer,#ff0000,"Now, ""half"" off"\n');
  scene(
    dir,
    "useFactor",
    `width: 64, height: 64, frames: 2, view: () => { const o = useFactor("offer"); if (o.value === "summer" && o.says !== 'Now, "half" off') throw new Error(o.says); return <div style={{ width: 64, height: 64, background: o.color }} />; }`,
  );
  assert.equal(p.videos().length, 1);
  appendFileSync(offers, "winter,#0000ff,Later\n");
  assert.deepEqual(p.videos(), [{ offer: "summer" }, { offer: "winter" }], "a line is a video");
  ok("render", "s.tsx", "o.mp4", "--all");
  const color = (f) => {
    const px = dots(join(dir, f));
    return px[0] > 200 ? "red" : px[2] > 200 ? "blue" : "neither";
  };
  assert.deepEqual([color("o-summer.mp4"), color("o-winter.mp4")], ["red", "blue"]);

  const length = (offer) => p.cut({ offer }).length,
    whole = length("winter");
  ok("use", "pauses", "--set", "leave=0.1", "--in", "offer=summer");
  assert.ok(length("summer") < whole, "it's on for one");
  assert.equal(length("winter"), whole, "and not for the other");
  ok("use", "pauses", "--set", "leave=0.4", "--in", "offer=winter");
  assert.ok(length("summer") < length("winter") && length("winter") < whole, "each with its own");
  ok("undo", "pauses in offer=summer");
  assert.equal(length("summer"), whole);
  assert.ok(length("winter") < whole);
  p.close();
});

/** A program of its own, with the project at `db` open as p. */
const writer = (db, code, args, stdio) =>
  spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { open } from ${JSON.stringify(resolve(import.meta.dirname, "../../sdk/edit/project.ts"))}; const p = open(${JSON.stringify(db)}); ${code}`,
      ...args,
    ],
    { stdio },
  );
test("eight writers at once lose nothing", async () => {
  const { p, db } = await fresh();
  await p.edit(me, () => all);
  const code = `for (let i = 0; i < 25; i++) await p.edit({ by: "agent", who: "w" + process.argv[1] }, (cut) => [{ op: "keep", source: 1, from: i * 4800, to: i * 4800 + 4800, after: cut.picks.at(-1).id }]);`;
  await Promise.all(
    Array.from(
      { length: 8 },
      (_, k) =>
        new Promise((ok, no) =>
          writer(db, code, [`${k}`], ["ignore", "ignore", "pipe"])
            .on("exit", (c) => (c ? no(new Error(`writer ${k} failed`)) : ok()))
            .stderr.on(
              "data",
              (d) => /Experimental|trace-warnings/.test(d) || console.error(`${d}`),
            ),
        ),
    ),
  );
  const log = p.log();
  assert.equal(log.length, 201);
  assert.deepEqual(
    log.map((e) => e.id),
    log.map((_, i) => i + 1),
  );
  for (let k = 0; k < 8; k++) assert.equal(log.filter((e) => e.who === `w${k}`).length, 25);
  const order = p.cut().picks.map((k) => k.id);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    "each went after what was last when it was written",
  );
  p.close();
});

test("killed in the middle of writing, it opens whole", async () => {
  const { p, db } = await fresh();
  await p.edit(me, () => all);
  p.close();
  const code = `process.stdout.write("go"); for (;;) await p.edit({ by: "agent", who: "w" }, () => [0, 1, 2].map((i) => ({ op: "keep", source: 1, from: i * 100, to: i * 100 + 100 })));`;
  for (let k = 0; k < 12; k++)
    await new Promise((done) => {
      const c = writer(db, code, [], ["ignore", "pipe", "ignore"]);
      c.stdout.once("data", () => setTimeout(() => c.kill("SIGKILL"), 5 + k * 7));
      c.on("exit", done);
    });
  const q = open(db),
    log = q.log();
  assert.equal(q.db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.ok(log.length > 1);
  assert.equal((log.length - 1) % 3, 0, "never part of an edit");
  q.close();
});

test("damage is said, never guessed at", async () => {
  const { p, dir, db } = await fresh();
  await p.edit(me, () => all);
  assert.throws(() => p.db.exec("UPDATE log SET who = 'x'"), /only added to/);
  assert.throws(() => p.db.exec("DELETE FROM log"), /only added to/);
  assert.throws(
    () =>
      p.db.exec(`INSERT INTO log ("when", "by", who, op) VALUES ('', 'person', 'x', 'nonsense')`),
    /CHECK/,
  );
  p.close();
  const bad = join(dir, "bad.db");
  writeFileSync(bad, "not a database at all, just some words in a file ".repeat(100));
  assert.throws(() => open(bad), /damaged/);
  const other = join(dir, "other.db"),
    o = new DatabaseSync(other);
  o.exec("CREATE TABLE x (y)");
  o.close();
  assert.throws(() => open(other), /isn't raea's/);
  const newer = join(dir, "newer.db");
  copyFileSync(db, newer);
  const w = new DatabaseSync(newer);
  w.exec("PRAGMA user_version = 99");
  w.close();
  assert.throws(() => open(newer), /newer raea/);
  const short = join(dir, "short.db");
  writeFileSync(short, readFileSync(db).subarray(0, 9000));
  assert.throws(() => {
    const q = open(short);
    q.log();
    q.cut();
  }, /damaged|malformed/);
  const locked = join(dir, "ro.db");
  copyFileSync(db, locked);
  chmodSync(locked, 0o444);
  const r = open(locked);
  assert.equal(r.cut().length, 9 * RATE);
  if (process.getuid?.())
    await assert.rejects(
      r.edit(me, () => [{ op: "drop", pick: 1 }]),
      /nothing was written: .*readonly/,
    ); /* root writes what it likes */
  r.close();
  const tight = join(dir, "full.db");
  copyFileSync(db, tight);
  const t = open(tight);
  t.db.exec(`PRAGMA max_page_count = ${t.db.prepare("PRAGMA page_count").get().page_count}`);
  await assert.rejects(
    t.edit(me, () => [{ op: "note", shown: 0, text: "x".repeat(9000), for: {} }]),
    /nothing was written: .*full/,
  );
  assert.equal(t.log().length, 1);
  assert.equal(t.cut().length, 9 * RATE);
  t.close();
  // every page of it spoiled in turn: either that's said, or nothing anyone sees has changed
  const whole = readFileSync(db),
    good = open(db),
    was = JSON.stringify([good.log(), good.cut()]);
  good.close();
  let told = 0;
  const holed = join(dir, "holed.db");
  for (let at = 0; at < whole.length; at += 4096) {
    const spoiled = Buffer.from(whole);
    spoiled.fill(7, at + 60, at + 4090);
    writeFileSync(holed, spoiled);
    let q;
    try {
      q = open(holed);
      const now = JSON.stringify([q.log(), q.cut()]),
        found = (await q.check()).some((f) => /damaged/.test(f.what));
      if (found) told++;
      else assert.equal(now, was, `page ${at / 4096} changed something and nobody said`);
    } catch (e) {
      if (e.code === "ERR_ASSERTION") throw e;
      told++;
    } finally {
      try {
        q?.close();
      } catch {}
    }
  }
  assert.ok(told > 3, `${told} noticed`);
});

test("a file that moves is found, one that changes is refused, one read again keeps its words' numbers", async () => {
  const { p, dir } = await fresh();
  await p.edit(me, () => all);
  const was = p
    .sources()
    .get(1)
    .words.map((w) => w.id);
  renameSync(join(dir, "clip.mp4"), join(dir, "moved.mp4"));
  assert.match((await p.check())[0].what, /gone/);
  renameSync(join(dir, "clip.words.json"), join(dir, "moved.words.json"));
  assert.match((await p.add(join(dir, "moved.mp4"))).how, /moved from clip.mp4/);
  assert.deepEqual(await p.check(), []);
  writeFileSync(
    join(dir, "moved.words.json"),
    words(
      SAID.filter(([t]) => t !== "um").map(([t, a, b]) => [
        t === "Cedar" ? "cedar." : t,
        a + 0.03,
        b + 0.02,
      ]),
    ),
  );
  await p.add(join(dir, "moved.mp4"));
  assert.deepEqual(
    p
      .sources()
      .get(1)
      .words.map((w) => w.id),
    was.filter((_, i) => i !== 2),
  );
  assert.throws(() => p.ranges(`${was[2]}`), /"um"\) went/);
  const f = openSync(join(dir, "moved.mp4"), "r+");
  writeSync(f, Buffer.from("changed"), 0, 7, statSync(join(dir, "moved.mp4")).size - 40);
  closeSync(f);
  assert.match((await p.check())[0].what, /another file/);
  p.close();
});

test("a transcript that can't be true is put right, and says how much", () => {
  const level = new Int8Array(2000).fill(-20),
    out = transcript(
      [
        { text: "b", from: 2.5, to: 3 },
        { text: "a", from: 1.2, to: 2.6 },
        { text: "", from: 3, to: 4 },
        { text: "c", from: 4, to: 4 },
        { text: "d", from: NaN, to: 5 },
        { text: "e", from: 9.9, to: 14 },
        { text: "f", from: 50, to: 51 },
        { text: "g", from: -1, to: 0.2 },
        null,
        { text: "h", from: 6, to: 5 },
      ],
      10 * RATE,
      level,
    );
  assert.deepEqual(
    out.words.map((w) => w.text),
    ["g", "a", "b", "c", "h", "e"],
  );
  assert.equal(out.fixed.length, 12);
  out.words.forEach((w, i) => {
    assert.ok(w.to > w.from && w.from >= 0 && w.to <= 10 * RATE);
    if (i) assert.ok(w.from >= out.words[i - 1].to);
  });
  const both = transcript(
    said([
      ["Easy", 1, 1.3],
      ["platform.", 1.3, 2],
      ["Easy,", 1.2, 1.8],
      ["right?", 1.8, 2.1],
    ]),
    10 * RATE,
    level,
  ).words;
  assert.equal(
    both.map((w) => w.text).join(" "),
    "Easy platform. Easy, right?",
    "two people at once still read in order",
  );
  both.forEach((w, i) => assert.ok(!i || w.from >= both[i - 1].to));
  assert.throws(() => transcript({ nope: 1 }, RATE, level), /a transcript is/);
});

test("automations do what they say, and only once", async () => {
  const { p } = await fresh();
  await p.edit(me, () => all);
  await p.edit(agent, () => use("fillers"));
  assert.equal(heard(p), "This is Cedar and this is- this is good very very good");
  await p.edit(agent, () => use("repeats"));
  assert.equal(heard(p), "This is Cedar and this is good very very good");
  const long = p.cut().length;
  await p.edit(agent, () => use("pauses", { longest: 0.5, leave: 0.25 }));
  assert.ok(long - p.cut().length > 1.5 * RATE);
  for (const g of p.view(p.cut()).gaps)
    assert.ok(g.to - g.from <= 0.5 + 1e-3, `a pause of ${g.to - g.from}`);
  const head = p.head();
  await again(p, "pauses", { longest: 0.5, leave: 0.25 });
  assert.equal(p.head(), head + 1, "again changes nothing");
  assert.deepEqual(
    (await p.check()).filter((f) => /cut off|failed|damaged|gone/.test(f.what)),
    [],
  );
  // a person puts the "um" back: no automation may take it out again, whatever else is edited
  const um = p.sources().get(1).words[2].id;
  await p.edit(me, () => edits(p, "restore", `${um}`));
  assert.match(heard(p), /is um Cedar/);
  await p.edit(agent, () => [{ op: "keep", source: 1, from: 9 * RATE, to: 9.5 * RATE }]);
  assert.match(heard(p), /is um Cedar/);
  // turned off, all it did is gone
  for (const name of ["fillers", "repeats", "pauses"])
    await p.edit(agent, (_, log) => p.undoing(log, name));
  assert.equal(heard(p), SAID.map(([t]) => t).join(" "));
  assert.equal(p.cut().length, 9.5 * RATE);
  p.close();
});

test("what's heard in a pause stays in it", async () => {
  const { p, db } = await fresh();
  // nobody wrote the "um" down, but it can be heard
  p.db.exec("DELETE FROM fact WHERE kind = 'word' AND text = 'um'");
  p.close();
  const q = open(db);
  await q.edit(me, () => all);
  const [, a, b] = SAID.find(([t]) => t === "um");
  await q.edit(agent, () => use("pauses", { longest: 0.1, leave: 0 }));
  assert.ok(q.cut().length < 8 * RATE, "the quiet went");
  const kept = spans(q.cut().parts, { source: 1, from: a * RATE, to: b * RATE });
  assert.ok(kept.reduce((n, [x, y]) => n + y - x, 0) > (b - a - 0.03) * RATE, "the sound didn't");
  q.close();
});
test("of a line said again, the last go stays", async () => {
  const say = (...lines) => {
    let at = 0,
      id = 0;
    const words = lines.flatMap(([text, voice = "A", source = 1], n) => {
      at += 1;
      return text.split(" ").map((t) => ({
        id: ++id,
        text: t,
        voice,
        source,
        pick: n + 1,
        from: at,
        to: (at += 0.2),
      }));
    });
    return {
      words,
      gaps: [],
      shots: [],
      people: [],
      things: [],
      writing: [],
      places: [],
      sounds: [],
    };
  };
  const left = async (...lines) => {
    const view = say(...lines),
      { rows, error } = await runAutomation(root, { name: "retakes", options: {} }, view),
      gone = new Set(
        rows.flatMap((r) =>
          r.shot ? view.words.filter((w) => w.pick === r.shot).map((w) => w.id) : r.words,
        ),
      );
    assert.equal(error, undefined);
    return view.words
      .filter((w) => !gone.has(w.id))
      .map((w) => w.text)
      .join(" ");
  };
  // nearly the same, with a word to the crew in between, and from one file to the next
  assert.equal(
    await left(
      ["Did you know you can get a vet on call today?"],
      ["Sorry, once more."],
      ["Did you know you can get a vet on video today?"],
      ["Did you know that you can get a vet on video today?", "A", 2],
      ["It costs less than lunch."],
    ),
    "Did you know that you can get a vet on video today? It costs less than lunch.",
  );
  const kept = [
    [["How much was your last bill?"], ["How much was my last bill?", "B"]],
    [["No waiting rooms."], ["No running to the shop."]],
    [["You can get a vet today."], ["You can get a"]],
    [["Very good."], ["Very good."]],
  ];
  for (const lines of kept) assert.equal(await left(...lines), lines.map(([t]) => t).join(" "));
  // a take that's replaced goes whole, and comes back whole
  const { p } = await fresh(),
    take = () => edits(p, "keep", "1-5");
  await p.edit(me, take);
  const one = p.cut();
  await p.edit(me, take);
  const two = p.cut().length;
  await p.edit(agent, () => use("retakes"));
  assert.equal(p.cut().length, one.length);
  assert.equal(new Set(p.cut().parts.map((q) => q.pick)).size, 1);
  assert.equal(await again(p, "retakes"), 0);
  await p.edit(agent, (_, log) => p.undoing(log, "retakes"));
  assert.equal(p.cut().length, two);
  p.close();
});

const BAD = {
  throws: ["throw new Error('oh no')", /oh no/],
  loops: ["for (;;);", /still going/],
  waits: ["return new Promise(() => {})", /still going|without an answer/],
  nothing: ["return 7", /didn't return a list/],
  rubbish: ["return [{ a: 1 }]", /not what remove/],
  unknown: ["return [remove({ id: 9999 })]", /isn't in the cut/],
  everything: [
    "return [remove(cut.words), remove({ after: 1, before: 2, from: 0, to: 0.4 }), ...cut.gaps.map((g) => remove(g))]",
    /nothing of pick|words in it/,
  ],
  overwords: ["return [remove({ after: 1, before: 2, from: 0, to: 5 })]", /words in it/],
  leaves: ["process.exit(0)", /without an answer|process/],
  eats: ["const a = []; for (;;) a.push(new Array(1e7).fill(1))", /memory/],
  unwritten: ["return [", /Unexpected|Expected/],
};
test("an automation that breaks keeps its last answer and stops nobody", async () => {
  await Promise.all(
    Object.entries(BAD).map(async ([name, [body, says]]) => {
      const { p, dir } = await fresh();
      const write = (body) => automation(dir, "mine", `(cut) => { ${body} }`);
      write(`return cut.words.filter((w) => w.text === "um").map((w) => remove(w))`);
      await p.edit(me, () => all);
      await p.edit(agent, () => use("mine"));
      const good = heard(p);
      assert.ok(!good.includes("um"));
      write(body);
      const { failed } = await p.edit(me, () => [
        { op: "remove", source: 1, from: 0, to: RATE / 10 },
      ]);
      assert.match(failed[0]?.error ?? "it worked", says, name);
      assert.equal(heard(p), good, name);
      assert.ok(
        (await p.check()).some((f) => f.level === "look" && f.what.includes("mine failed")),
        `${name} is reported`,
      );
      rmSync(join(dir, "automations/mine.ts"));
      await assert.rejects(
        p.edit(agent, () => use("mine")),
        /there's no automations/,
      );
      assert.equal(heard(p), good);
      write("return []");
      await again(p, "mine");
      assert.match(heard(p), /um/, `${name}: mended, its answer is the new one`);
      p.close();
    }),
  );
});
test("one that uses chance or the time answers the same every time", async () => {
  const { p, dir } = await fresh();
  automation(
    dir,
    "dice",
    `({ words }) => words.filter(() => Math.random() + (Date.now() % 7) / 100 > 0.6).map((w) => remove(w))`,
  );
  await p.edit(me, () => all);
  await p.edit(agent, () => use("dice"));
  assert.ok(p.cut().parts.length > 1);
  for (let i = 0; i < 3; i++) assert.equal(await again(p, "dice"), 0);
  p.close();
});
test("two that want opposite things settle", async () => {
  const { p } = await fresh();
  await p.edit(me, () => all);
  for (const [name, o] of [
    ["pauses", { longest: 0.05, leave: 0 }],
    ["fillers", { also: "and,good" }],
    ["repeats", {}],
  ])
    await p.edit(agent, () => use(name, o));
  const was = JSON.stringify(p.cut().parts);
  for (let i = 0; i < 4; i++) assert.equal(await again(p, "repeats"), 0);
  assert.equal(JSON.stringify(p.cut().parts), was);
  p.close();
});

test("a project's own check says what to look at, and changes nothing", async () => {
  const { p, dir } = await fresh();
  automation(
    dir,
    "long-shots",
    `({ shots }, { longest = 4 }) => shots.filter((s) => s.to - s.from > longest).map((s) => remark(s, \`p\${s.pick} holds for \${(s.to - s.from).toFixed(1)} s\`))`,
  );
  await p.edit(me, () => [
    { op: "keep", source: 1, from: 0, to: 2 * RATE },
    { op: "keep", source: 1, from: 3 * RATE, to: 9 * RATE },
  ]);
  const was = JSON.stringify(p.cut().parts);
  await p.edit(agent, () => use("long-shots"));
  assert.equal(JSON.stringify(p.cut().parts), was);
  const said = async () => (await p.check()).filter((f) => f.what.includes("long-shots"));
  assert.deepEqual(await said(), [
    { level: "look", what: "p2 holds for 6.0 s (long-shots)", at: 2 * RATE },
  ]);
  await p.edit(agent, () => use("long-shots", { longest: 7 }));
  assert.deepEqual(await said(), []);
  p.close();
});
test("a check can ask for who and what is seen, when the cut shows it", async () => {
  const { p, dir } = await fresh();
  assert.ok(p.seen(1).places, "it was looked at");
  const box = { x: 0.5, y: 0.5, w: 0.2, h: 0.4 };
  const seen = {
    people: [0, 1, 2, 3, 4, 5, 6, 7].map((at) => ({
      ...box,
      at: at * RATE,
      id: 1,
      joints: { nose: [0.5, 0.3] },
      ...(at > 4 && { face: { ...box, x: 0.97 } }),
    })),
    things: [{ ...box, from: 4 * RATE, to: 8 * RATE, name: "dog", like: "black" }],
    writing: [{ ...box, from: 0, to: 4 * RATE, name: "FREE" }],
    places: [{ from: 0, to: 10 * RATE, name: "park" }],
  };
  p.told(1, "blind", undefined, eyes([], seen));
  p.close();
  const q = open(join(dir, "raea.db"));
  await q.edit(me, () => [
    { op: "keep", source: 1, from: 5 * RATE, to: 9 * RATE },
    { op: "keep", source: 1, from: 0, to: 2 * RATE },
  ]);
  const v = q.view(q.cut());
  assert.deepEqual(
    v.people.map((x) => [x.from, x.pick]),
    [
      [0, 1],
      [1, 1],
      [2, 1],
      [4, 2],
      [5, 2],
    ],
  );
  assert.deepEqual(
    v.things.map((t) => [t.name, t.from, t.to]),
    [["dog", 0, 3]],
  );
  assert.deepEqual(
    v.writing.map((t) => [t.name, t.from, t.to]),
    [["FREE", 4, 6]],
  );
  assert.equal(v.places.length, 2);
  automation(
    dir,
    "edges",
    `({ people, things }) => [...people.filter((p) => p.face && p.face.x > 0.9).slice(0, 1).map((p) => remark(p, "a face is at the edge")), ...(things.some((t) => t.name === "dog" && t.from < 3) ? [] : [remark(0, "no dog in the first 3 seconds")])]`,
  );
  await q.edit(agent, () => use("edges"));
  assert.deepEqual(
    (await q.check()).filter((f) => f.what.includes("edges")),
    [{ level: "look", what: "a face is at the edge (edges)", at: 0 }],
  );
  q.close();
  assert.match(raea(dir, "find", "dog", "--seen").out, /s1:4\.0-8\.0 +dog \(black\)/);
  assert.match(raea(dir, "find", "cat").out, /nothing like "cat"/);
});
test("a cut through a sound is said", async () => {
  const { p } = await fresh();
  await p.edit(me, () => edits(p, "keep", "1-13"));
  const loud = async () =>
    (await p.check()).filter((f) => f.what.includes("middle of a sound")).length;
  assert.equal(await loud(), 0);
  await p.edit(me, () => edits(p, "remove", "s1:1.7-4.5"));
  assert.equal(await loud(), 2);
  p.close();
});

test("an agent can't quietly undo a person, and can for a note", async () => {
  const { p } = await fresh(),
    cedar = `${p.sources().get(1).words[3].id}`,
    back = () => edits(p, "restore", cedar);
  await p.edit(me, () => all);
  const {
    ids: [gone],
  } = await p.edit({ ...me, why: "too long" }, () => edits(p, "remove", cedar));
  await assert.rejects(p.edit(agent, back), /sam decided that in edit \d+ \("too long"\)/);
  await assert.rejects(
    p.edit(agent, () => [{ op: "undo", edit: gone }]),
    /decided/,
  );
  await assert.rejects(
    p.edit(agent, () => [{ op: "drop", pick: 1 }]),
    /decided/,
  );
  await assert.rejects(p.edit({ ...agent, note: 1 }, back), /no note 1/);
  const {
    ids: [note],
  } = await p.edit(me, () => [{ op: "note", text: "bring Cedar back", shown: 0, for: {} }]);
  await p.edit({ ...agent, note }, back);
  assert.match(heard(p), /Cedar/);
  assert.ok(
    !(await p.check()).some((f) => f.what.includes("isn't answered")),
    "an edit made for a note answers it",
  );
  p.close();
});

test("the commands: every mistake is said in words, and changes nothing", async () => {
  const { p, dir } = await fresh();
  p.close();
  const ok = sure(dir);
  ok("keep", "1-4", "--why", "the open");
  ok("keep", "10-13", "--after", "start");
  assert.match(ok("cut"), /p2 .*good very very good\np1 .*This is um Cedar/);
  ok("keep", "s1:8-9");
  const was = ok("log"),
    cut = ok("cut");
  for (const [args, says] of [
    [["keep", "99"], /no word 99/],
    [["keep", "4-1"], /backwards/],
    [["keep", "s1:3-2"], /ends before/],
    [["keep", "s9:1-2"], /no source s9/],
    [["keep", "s1:1-99"], /runs past/],
    [["keep"], /raea keep IDS/],
    [["keep", "hello"], /isn't words/],
    [["remove", "5"], /changes nothing/],
    [["remove", "p77"], /isn't a pick/],
    [["move", "p1"], /where to/],
    [["split", "p1", "--at", "12"], /isn't inside/],
    [["undo", "55"], /no edit 55/],
    [["why", "9:99"], /nothing of it plays/],
    [["why", "x"], /isn't a time/],
    [["note", "0:01"], /raea note/],
    [["approve", "r1"], /only a person/],
    [["keep", "1", "--in", "opening"], /isn't a factor/],
    [["answer", "1", "ok"], /no note 1/],
    [["back", "nope"], /isn't a number/],
    [["back", "r1"], /no video r1/],
    [["use", "nothing"], /no automations/],
    [["undo", "pauses"], /isn't on/],
    [["nonsense"], /no command/],
    [["keep", "1", "--bogus", "2"], /bogus/],
    [["remove", "1", "--note", "x"], /isn't a number/],
    [["add", "missing.mp4"], /no file/],
    [["add", "clip.words.json"], /isn't a video or a sound/],
  ]) {
    const r = raea(dir, ...args);
    assert.equal(r.code, 1, `${args.join(" ")} should fail: ${r.out}`);
    assert.match(r.out, says, args.join(" "));
    assert.ok(!/\n\s+at /.test(r.out), `no stack for ${args.join(" ")}: ${r.out}`);
  }
  assert.equal(ok("log"), was);
  assert.equal(ok("cut"), cut);
  ok("remove", "1,2");
  ok("undo");
  assert.equal(ok("cut"), cut, "one command is undone as one");
  scene(dir, "Cut", "width: 160, height: 90, view: () => <Cut />");
  renameSync(join(dir, "clip.mp4"), join(dir, "away.mp4"));
  const none = raea(dir, "render", "s.tsx", "o.mp4");
  assert.equal(none.code, 1);
  assert.match(none.out, /not rendered:\n.*gone/);
  renameSync(join(dir, "away.mp4"), join(dir, "clip.mp4"));
  const late = raea(dir, "fix", "12", "--at", "6.7-7.6");
  assert.equal(late.code, 1);
  assert.match(late.out, /past "good" \(13\)/);
  ok("fix", "12-13", "--at", "6.7-7.2,7.2-7.6");
  assert.match(ok("find", "12-13"), /12 +s1:6\.70-7\.20 +very\n +13 +s1:7\.20-7\.60 +good/);
  assert.match(ok("find", "this", "is"), /1-2 .*said\n6-7 /);
  ok("fix", "good", "great");
  assert.match(ok("find"), /very very great/);
});

const SCENE = (size) =>
  `import { Cut, During, film, useFactors } from "raea"; export default film({ width: 160, height: 90, sizes: ["160x90", "96x96"], view: () => <><Cut /><div style={{ position: "absolute", top: 0, left: 0, width: 20, height: 20, background: useFactors().opening === "b" ? "#f00" : "#00f" }} /><div style={{ fontSize: ${size} }} /></> });`;
test("five things people do: openings, a late note, another take, going back, and what was learned", async () => {
  const { p, dir: made } = await fresh();
  p.close();
  const space = join(root, "space"),
    dir = join(space, "may"),
    ok = sure(dir),
    again = sure(join(space, "june")),
    sam = ["--person", "sam"];
  forget();
  renameSync(made, space);
  mkdirSync(dir);
  writeFileSync(join(space, "space.md"), "Sells cedar.");
  writeFileSync(join(dir, "brief.md"), "---\ntype: interview\n---\nTwo openings.");
  writeFileSync(join(dir, "s.tsx"), SCENE(1));
  ok("keep", "1-4", "--in", "opening=a");
  ok("keep", "10-13");
  ok("keep", "5-6", "--in", "opening=b");
  assert.match(
    ok("cut"),
    /opening=a\n.*opening=b\n\np1 .*\np3 .*\np2 +every one/,
    "an opening goes with the openings",
  );
  ok("render", "s.tsx", "o.mp4", "--all");
  for (const f of ["o-a-160x90", "o-a-96x96", "o-b-160x90", "o-b-96x96"])
    assert.ok(statSync(join(dir, `${f}.mp4`)).size > 1000);
  const px = dots(join(dir, "o-b-96x96.mp4"));
  assert.equal(px.length, 96 * 96 * 3);
  assert.ok(px[8 * 96 * 3 + 24] > 200 && px[8 * 96 * 3 + 26] < 60, "the scene knows which it is");
  const which = raea(dir, "note", "0:01", "too slow", ...sam);
  assert.equal(which.code, 1);
  assert.match(which.out, /which video did they watch/);
  const rs = [...ok("log").matchAll(/made (r\d+) o-(\w)-(\w+)/g)].map((m) => [m[1], m[2] + m[3]]),
    r = Object.fromEntries(rs.map(([id, k]) => [k, id]));
  // the opening is shortened after they watched it: the note stays on what they saw
  const cut = ok("cut");
  ok("remove", "1-2");
  assert.match(
    ok(
      "note",
      "0:02.5",
      "lose this",
      "--on",
      r.a160x90,
      "--ink",
      "0.1,0.1 0.5,0.5; 0.9,0.9",
      ...sam,
    ),
    /notes\/\d+-before\.jpg/,
  );
  assert.match(
    ok("note"),
    /at 0:02\.50 of r\d+ \(opening=a,size=160x90\), now 0:0[12]\.\d+: "lose this"/,
  );
  const [, n] = ok("note").match(/(\d+) sam/);
  assert.match(
    ok("brief"),
    /Sells cedar\.[^]*type=interview\nTwo openings\.[^]*Notes to answer[^]*lose this/,
  );
  ok("answer", n, "made it shorter");
  ok("render", "s.tsx", "o2.mp4", "--in", "opening=a,size=160x90");
  assert.ok(statSync(join(dir, `notes/${n}-after.jpg`)).size > 500);
  const newest = ok("log").match(/made (r\d+) o2/)[1];
  ok("approve", newest, ...sam);
  // back to what they saw, scene and all, and back again
  writeFileSync(join(dir, "s.tsx"), SCENE(2));
  const there = ok("back", r.a160x90);
  assert.equal(ok("cut"), cut);
  assert.equal(readFileSync(join(dir, "s.tsx"), "utf8"), SCENE(1));
  ok(...there.match(/raea (back \d+)/)[1].split(" "));
  assert.notEqual(ok("cut"), cut);
  assert.equal(readFileSync(join(dir, "s.tsx"), "utf8"), SCENE(2));
  assert.match(ok("note"), /lose this/);
  ok("replace", "p2", "s1:8-9");
  assert.match(ok("cut"), /p2 .* 1\.00 s/);
  ok("keep", "s1:0-1", "--over", "4");
  ok("picture", "p2", "--early", "0.2");
  assert.match(ok("why", "0:00.6"), /and the picture is s1/);
  // the next job in the same space has its own cut of the same library, and is told; another space isn't
  const [june, other] = [join(space, "june"), join(root, "elsewhere")];
  mkdirSync(june);
  copied(other);
  writeFileSync(join(june, "brief.md"), "---\ntype: interview\n---");
  assert.match(raea(june, "cut").out, /0:00\.00 in all/);
  assert.match(
    raea(june, "brief").out,
    /"lose this" \(sam, note \d+ in may; type=interview,opening=a,size=160x90; then approved\)\n  made it shorter\n  .*before\.jpg  .*after\.jpg/,
  );
  assert.doesNotMatch(raea(other, "brief").out, /lose this/);
  // said again of another opening: it isn't about the opening
  again("keep", "1-4", "--in", "opening=c");
  const id = again("note", "0:01", "lose this too", ...sam).match(/^\d+/)[0];
  again("answer", id, "shorter", "--like", n);
  assert.match(
    again("brief"),
    /"lose this" \(sam, note \d+ in may; type=interview; said 2 times; then approved\)/,
  );
  // a factor is any name with any value: listed in the brief, or there because it was used
  writeFileSync(join(june, "brief.md"), "---\ntype: interview\ntake: [1, 2]\n---");
  assert.match(again("cut"), /opening=c,take=1|take=1,opening=c/);
  assert.match(again("cut", "--in", "take=2,mood=dry"), /in all/);
  const wrong = raea(june, "cut", "--in", "take=3");
  assert.match(wrong.out, /there's no take=3: there's 1, 2/);
  // asked for as the film is read, before anything is drawn
  writeFileSync(
    join(june, "g.tsx"),
    `import { film, useFactors } from "raea"; const f = useFactors(); if (f.size !== "96x96" || f.mood !== "dry" || f.take !== "2") throw new Error(JSON.stringify(f)); export default film({ width: 160, height: 90, frames: 2, view: () => <div /> });`,
  );
  again("render", "g.tsx", "g.png", "--in", "take=2,mood=dry,size=96x96");
  // the same things as data, for whatever isn't a person reading a terminal
  const data = (...a) => JSON.parse(again(...a, "--json"));
  assert.deepEqual(data("cut").videos[0].factors, { take: "1", opening: "c" });
  assert.equal(data("brief").examples[0].text, "lose this");
  assert.equal(data("note").notes[0].answers[0].op, "answer");
  assert.equal(data("find").sources[0].words[0].id, 1);
  // a word put right is right for both, and so is taking that back; what one cuts is only its own
  const both = (says, not) => {
      for (const d of [dir, june]) {
        assert.match(raea(d, "find", "1-3").out, says);
        assert.doesNotMatch(raea(d, "find", "1-3").out, not);
      }
    },
    was = ok("cut");
  again("fix", "2", "Cedarly");
  both(/Cedarly/, /\bis\b/);
  again("undo");
  both(/\bis\b/, /Cedarly/);
  again("remove", "3");
  assert.equal(ok("cut"), was);
  // the words of the next clip go on from the last one's
  ffmpegNow(["-i", join(space, "clip.mp4"), ..."-t 5 -c copy".split(" "), join(space, "two.mp4")]);
  writeFileSync(join(space, "two.words.json"), '[{"text":"next","from":1,"to":1.5}]');
  const last = data("find").sources[0].words.at(-1).id;
  again("add", "../two.mp4");
  assert.equal(data("find").sources[1].words[0].id, last + 1);
  // a folder that's renamed is still that project
  const july = join(space, "july"),
    junes = again("cut");
  renameSync(june, july);
  assert.match(raea(july, "log").out, /remove .*\n/);
  assert.equal(raea(july, "cut").out, junes);
});
test("words off the picture, over a face, or wrapped unlike the rest are said", async () => {
  const { p, dir } = await fresh();
  await p.edit(me, () => all);
  const face = { x: 0.5, y: 0.3, w: 0.2, h: 0.3 };
  p.told(
    1,
    "blind",
    undefined,
    eyes([], {
      people: Array.from({ length: 20 }, (_, i) => ({
        at: (i * RATE) / 2,
        id: 1,
        x: 0.5,
        y: 0.5,
        w: 0.3,
        h: 0.9,
        face,
        joints: { leftEye: [0.55, 0.3], rightEye: [0.45, 0.3] },
      })),
      things: [],
      writing: [],
      places: [],
    }),
  );
  p.close();
  const captions = (
    top,
    words,
    more = "",
    at = "left: 60, width: 200",
    size = "320, height: 180",
  ) => {
    scene(
      dir,
      "Captions, Cut",
      `width: ${size}, view: () => <><Cut /><Captions words={${words}}>{(l) => <div style={{ position: "absolute", top: ${top}, ${at}, textAlign: "center", fontSize: ${words === 1 ? 12 : 20} }}>{l.text}</div>}</Captions>${more}</>`,
    );
    return raea(dir, "check", "s.tsx").out;
  };
  assert.match(captions(150, 3), /^0 broken, 0 to look at/m);
  assert.match(captions(40, 3), /over a face/);
  // on an upright video, words down where the apps have their buttons are said once, not for every caption
  const upright = (top) => captions(top, 1, "", "left: 20, width: 140", "180, height: 320");
  assert.equal(upright(260).match(/keep words between 40 and 209 down/g)?.length, 1);
  assert.doesNotMatch(upright(180), /keep words between/);
  const wide = captions(
    120,
    3,
    '<div style={{ position: "absolute", left: 280, top: 0, fontSize: 30, whiteSpace: "nowrap" }}>New today</div>',
  );
  assert.match(wide, /0:00\.00 "New today" runs off the picture/);
  raea(dir, "fix", "13", "extraordinarily-goodness-gracious-me");
  assert.match(captions(110, 3), /takes \d lines, and most take 1/);
});
test("a word put right takes the picks that begin and end on it along", async () => {
  const { p, dir } = await fresh();
  p.close();
  const ok = sure(dir),
    pick = () => {
      const q = open(join(dir, "raea.db")),
        k = q.cut().picks[0];
      q.close();
      return [k.from / RATE, k.to / RATE];
    };
  ok("keep", "5-10");
  const [from, to] = pick();
  assert.match(ok("fix", "5", "--at", "3.7-4.2"), /replace p1 with "and this/);
  const [f2, t2] = pick();
  assert.ok(f2 < 3.7 && f2 > 3.5 && from > 3.8, `from ${from} to ${f2}`);
  assert.equal(t2, to);
  ok("fix", "10", "--at", "5.7-6.25");
  assert.ok(pick()[1] >= 6.25);
  ok("fix", "8", "--at", "5.02-5.28");
  assert.equal(pick()[0], f2, "a word inside moves nothing");
  // a cut through a word says where it's quiet, and how to put it there
  ok("replace", "p1", "s1:3.6-6");
  const said = ok("check"),
    fix = said.match(/quiet is at 6\.2\d \(raea (replace p1 s1:3\.60-6\.2\d)\)/);
  assert.ok(fix, said);
  ok(...fix[1].split(" "));
  assert.doesNotMatch(ok("check"), /middle of a sound/);
  scene(
    dir,
    "Cut",
    'width: 160, height: 96, frames: 3, view: () => <div style={{ fontFamily: "Nowhere Sans, serif" }}>Hi</div>',
    "f.tsx",
  );
  assert.match(ok("check", "f.tsx"), /no font "Nowhere Sans"/);
});
/** A made-up song: kick, snare and hats at a tempo, a chord that changes each bar, after `lead` seconds of nothing. */
function song(file, bpm, lead, long) {
  const x = new Float32Array(long * 44100),
    hit = (at, len, f) => {
      const a = Math.round(at * 44100);
      for (let i = 0; i < len * 44100 && a + i < x.length; i++) x[a + i] += f(i / 44100);
    };
  let n = 1;
  const noise = () => ((n = (n * 16807) % 2147483647) / 2147483647) * 2 - 1,
    beat = 60 / bpm;
  for (let k = 0; lead + k * beat < long; k++) {
    const t = lead + k * beat,
      root = [110, 87.3, 130.8, 98][(k >> 2) % 4];
    if (k % 2 === 0)
      hit(
        t,
        0.25,
        (s) =>
          0.6 * Math.sin(2 * Math.PI * (45 * s + 6 * (1 - Math.exp(-s * 30)))) * Math.exp(-s * 12),
      );
    else hit(t, 0.18, (s) => 0.35 * noise() * Math.exp(-s * 22));
    for (const h of [0, 0.5]) hit(t + h * beat, 0.04, (s) => 0.12 * noise() * Math.exp(-s * 90));
    if (k % 4 === 0) {
      hit(
        t,
        beat * 3.9,
        (s) =>
          0.12 *
          [1, 1.5, 2, 2.5].reduce((v, r) => v + Math.sin(2 * Math.PI * root * r * s), 0) *
          Math.exp(-s),
      );
      hit(t, 0.8, (s) => 0.2 * noise() * Math.exp(-s * 5));
    }
  }
  ffmpegNow([..."-f f32le -ar 44100 -ac 1 -i -".split(" "), file], Buffer.from(x.buffer));
}
test("a song's energy is known at every beat, and shots are quicker where it's full", async () => {
  const { p, dir } = await fresh();
  song(join(dir, "even.wav"), 120, 0.2, 32);
  ffmpegNow([
    ...["-i", join(dir, "even.wav"), "-af"],
    "volume=0.05:enable='lt(t,16)',lowpass=300:enable='lt(t,16)'",
    join(dir, "lifts.wav"),
  ]);
  const s = await beatsOf(join(dir, "lifts.wav"));
  assert.equal(s.energy.length, s.at.length);
  assert.ok(s.energy.every((e) => e >= 0 && e <= 1));
  assert.equal(s.parts.length, 2, JSON.stringify(s.parts));
  const [calm, full] = s.parts;
  assert.ok(Math.abs(calm.to + s.start - 16) < 2.1, `it lifts at ${calm.to + s.start}`);
  assert.ok(calm.energy < 0.3 && full.energy > 0.6, JSON.stringify(s.parts));
  assert.equal((await beatsOf(join(dir, "even.wav"))).parts.length, 1, "one that never changes");
  // all in the calm part, where only a bar will do
  const keep = (from, to) => ({ op: "keep", source: 1, from: from * RATE, to: to * RATE });
  await p.edit(me, () => [keep(8, 9.9), keep(2.2, 9.9)]);
  await p.edit(agent, () => use("beats", { song: "lifts.wav", every: "energy" }));
  const e = p.cut().parts.find((q) => q.pick === 2).start / RATE;
  assert.ok(s.bars.some((b) => Math.abs(b - e) < 0.002) || Math.abs(e - 1.9) < 0.002, `${e}`);
  p.close();
});
test("shots end on a song's beats, and no word is cut for it", async () => {
  const { p, dir } = await fresh();
  song(join(dir, "song.wav"), 126, 0.37, 24);
  const s = await beatsOf(join(dir, "song.wav")),
    beat = 60 / 126;
  assert.ok(
    Math.abs(((s.start - 0.37 + beat / 2) % beat) - beat / 2) < 0.03,
    `it starts at ${s.start}`,
  );
  assert.ok(s.at.length > 40);
  s.at.forEach((t, i) =>
    assert.ok(Math.abs(t - i * beat) < 0.035, `beat ${i} is at ${t}, not ${(i * beat).toFixed(3)}`),
  );
  assert.ok(s.bars.length > 8);
  s.bars.forEach((t, i) => assert.ok(Math.abs(t - i * 4 * beat) < 0.035, `bar ${i} at ${t}`));
  // two with no words in them, one that's all talk, and one more
  const keep = (from, to) => ({ op: "keep", source: 1, from: from * RATE, to: to * RATE });
  await p.edit(me, () => [keep(2.2, 3.9), keep(8, 9.3), keep(3.9, 7.7), keep(7.8, 9.9)]);
  const said = heard(p);
  const r = await p.edit(agent, () => use("beats", { song: "song.wav" }));
  assert.deepEqual(r.failed, []);
  assert.equal(heard(p), said);
  const { picks, parts } = p.cut(),
    ends = picks.map((k) => end(parts.findLast((q) => q.pick === k.id)) / RATE);
  for (const i of [0, 1, 3])
    assert.ok(
      s.at.some((b) => Math.abs(b - ends[i]) < 0.002),
      `shot ${i} ends at ${ends[i]}`,
    );
  assert.ok(ends[0] > 1.7 - beat - 0.02 && ends[2] >= ends[1] + 3.7);
  await p.edit(agent, () => use("beats", { song: "song.wav", every: "bar" }));
  const e = p.cut().parts.find((q) => q.pick === 2).start / RATE;
  assert.ok(s.bars.some((b) => Math.abs(b - e) < 0.002) || Math.abs(e - 1.7) < 0.002, `${e}`);
  await assert.rejects(
    p.edit(agent, () => use("beats")),
    /which song/,
  );
  await assert.rejects(
    p.edit(agent, () => use("beats", { song: "no.mp3" })),
    /there's no song/,
  );
  p.close();
  writeFileSync(
    join(dir, "b.tsx"),
    `import { beats, film, useFrame } from "raea"; import tune from "./song.wav"; const song = await beats(tune);
export default film({ width: 160, height: 96, frames: 60, view: () => { const f = useFrame(); return <><music src={tune} start={song.start} /><div style={{ position: "absolute", inset: 0, background: song.at.some((b) => Math.round(b * 30) === f()) ? "#ffffff" : "#000000" }} /></>; } });`,
  );
  // as the first to hear it, where the models can only be read
  for (const f of readdirSync(dir)) if (f.startsWith(".beats")) rmSync(join(dir, f));
  sure(dir)("render", "b.tsx", "b.mp4");
  assert(readdirSync(dir).some((f) => f.startsWith(".beats")));
  const light = ffmpegNow([
    ...["-i", join(dir, "b.mp4")],
    ..."-vf scale=1:1,format=gray -f rawvideo -".split(" "),
  ]);
  assert.deepEqual(
    [...light].flatMap((l, i) => (l > 128 ? [i] : [])),
    s.at.map((b) => Math.round(b * 30)).filter((f) => f < 60),
  );
});
test("a file is listened to: music is heard, and whose voice is whose", async () => {
  const dir = join(root, "ears");
  mkdirSync(dir);
  song(join(dir, "song.wav"), 126, 0, 8);
  writeFileSync(join(dir, "song.words.json"), "[]");
  const p = open(join(dir, "raea.db")),
    r = await p.add(join(dir, "song.wav"));
  assert.equal(r.deaf, undefined);
  assert.ok(
    p.seen(1).sounds.some((s) => /music|drum|techno|electronic/i.test(s.name)),
    JSON.stringify(p.seen(1).sounds),
  );
  p.close();
  assert.match(raea(dir, "find", "--seen").out, /s1:\S+\s+hears /);
  const voice = (a, long, off = 0.1) => {
    const v = [Math.cos(a), Math.sin(a), off],
      l = Math.hypot(...v);
    return { v: v.map((x) => x / l), long };
  };
  assert.deepEqual(
    group([voice(0, 2), voice(1.5, 6), voice(0.1, 3), voice(1.4, 5), voice(0.05, 0.4)]),
    [1, 0, 1, 0, 1],
    "whoever talks most comes first, and a short word goes to who it's most like",
  );
  assert.deepEqual(group([voice(0, 0.3)]), [0]);
  // someone still is filled in between two looks; someone who moved is looked at again
  const body = (x) => ({ x, y: 0.5, w: 0.3, h: 0.8, joints: { nose: [x, 0.2] } });
  assert.deepEqual(between([body(0.5)], [body(0.52)], 0.5)[0].joints.nose, [0.51, 0.2]);
  assert.equal(between([body(0.2)], [body(0.7)], 0.5), undefined);
  assert.equal(between([body(0.2)], [], 0.5), undefined);
});
