// Random projects and random edits against what must never break. SEED=n runs one of them again; RUNS=n does more.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  around,
  fits,
  RATE,
  resolve,
  sourceAt,
  spoken,
  standing,
  videos,
  without,
} from "../../sdk/edit/cut.ts";
import { EVERY, follow, subject, turns } from "../../sdk/edit/look.ts";
import { quiet } from "../../sdk/edit/read.ts";

/** Everywhere a moment of a source is in the finished video. */
const finishedAt = (cut, source, at) =>
  cut.parts
    .filter((p) => p.source === source && at >= p.from && at < p.to)
    .map((p) => p.start + at - p.from);
const dice = (seed) => {
  let n = (seed * 2654435761) >>> 0;
  const r = () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    r,
    i: (a, b) => a + Math.floor(r() * (b - a + 1)),
    of: (l) => l[Math.floor(r() * l.length)],
  };
};
/** Sources of words and pauses, some running into each other, some a single sample long. */
function sources(d) {
  const all = new Map();
  let id = 1;
  for (let s = 1; s <= d.i(1, 4); s++) {
    const words = [];
    let at = d.r() < 0.3 ? 0 : d.i(0, RATE);
    for (let i = d.i(0, 30); i > 0; i--) {
      const to = at + (d.r() < 0.05 ? 1 : d.i(500, RATE));
      words.push({
        id: id++,
        source: s,
        from: at,
        to,
        text: d.of(["um", "so", "cedar", "this", "is-"]),
      });
      at = to + (d.r() < 0.4 ? 0 : d.i(1, RATE));
    }
    const length = at + d.i(1, RATE);
    all.set(s, {
      id: s,
      length,
      level: Int8Array.from({ length: Math.ceil(length / 240) }, () => -d.i(10, 90)),
      words,
    });
  }
  return all;
}
const span = (d, s) => {
  if (s.words.length && d.r() < 0.7) {
    const a = d.i(0, s.words.length - 1),
      b = Math.min(s.words.length - 1, a + d.i(0, 5));
    return d.r() < 0.5 ? around(s, a, b) : without(s, a, b);
  }
  const from = d.i(0, s.length - 1);
  return { source: s.id, from, to: d.i(from + 1, s.length) };
};
const sayOf = (d, s) => {
  const w = s.words.length && d.of(s.words),
    at = d.i(0, s.length - 2);
  return {
    op: "say",
    word: w ? w.id : 0,
    ...(d.r() < 0.5 && { text: "x" }),
    ...(d.r() < 0.7 && { from: at, to: d.i(at + 1, s.length) }),
  };
};
function step(d, all, log) {
  const picks = resolve(all, log).picks,
    id = log.length + 1,
    by = d.of(["person", "agent", "automation"]),
    s = d.of([...all.values()]),
    base = { id, by, who: by === "automation" ? d.of(["a", "b"]) : by };
  const pick = picks.length ? d.of(picks) : undefined,
    kind = d.of([
      "keep",
      "keep",
      "split",
      "move",
      "drop",
      "remove",
      "remove",
      "remove",
      "restore",
      "undo",
      "undo",
      "back",
      "use",
      "say",
      "picture",
      "picture",
      "replace",
    ]),
    only = () =>
      d.r() < 0.3
        ? {
            for: d.of([
              { opening: "a" },
              { opening: "b" },
              { body: "x" },
              { body: "y" },
              { opening: "a", body: "y" },
            ]),
          }
        : {};
  if (kind === "keep" || !pick)
    return {
      ...base,
      by: "person",
      who: "p",
      op: "keep",
      ...span(d, s),
      ...only(),
      ...(d.r() < 0.2 && { over: span(d, d.of([...all.values()])) }),
      ...(d.r() < 0.4 && { after: d.of([0, ...picks.map((p) => p.id)]) }),
    };
  if (by === "automation" && !["remove", "undo"].includes(kind)) base.by = base.who = "agent";
  return {
    ...base,
    ...{
      split: { op: kind, pick: pick.id, at: d.i(pick.from, pick.to) },
      move: { op: kind, pick: pick.id, after: d.of([0, ...picks.map((p) => p.id)]) },
      drop: { op: kind, pick: pick.id },
      remove: {
        op: kind,
        ...span(d, all.get(pick.source)),
        ...(d.r() < 0.4 && { pick: pick.id }),
        ...only(),
      },
      restore: { op: kind, ...span(d, all.get(pick.source)) },
      undo: { op: kind, edit: d.i(1, id - 1) },
      back: { op: kind, to: d.i(0, id - 1) },
      use: { op: kind, name: d.of(["a", "b"]), options: {} },
      picture: { op: kind, pick: pick.id, late: d.i(-RATE, RATE) },
      replace: { op: kind, pick: pick.id, ...span(d, s) },
      say: sayOf(d, s),
    }[kind],
  };
}
const plan = (cut) => JSON.stringify([cut.parts, cut.pictures, cut.words]);

/** Which edits are in force, asked one by one: is it undone by something that is in force itself? */
function obvious(log) {
  const known = new Map(),
    live = (e) =>
      known.get(e.id) ??
      known
        .set(
          e.id,
          !log.some(
            (u) =>
              u.id > e.id &&
              ((u.op === "undo" && u.edit === e.id) || (u.op === "back" && u.to < e.id)) &&
              live(u),
          ),
        )
        .get(e.id);
  return new Set(log.filter(live).map((e) => e.id));
}

function holds(all, log, cut, video) {
  let seen = 0;
  for (const p of cut.pictures) {
    assert.equal(p.start, seen, "there's always one picture, and only one");
    assert.ok(
      p.to > p.from && p.from >= 0 && p.to <= all.get(p.source).length,
      "from footage there is",
    );
    seen += p.to - p.from;
  }
  assert.equal(seen, cut.length, "to the end of what's heard");
  // seen and heard are the same moment, but where someone said otherwise
  if (!cut.picks.some((p) => p.late || p.over)) assert.deepEqual(cut.pictures, cut.parts);
  if (video)
    for (const p of cut.picks)
      assert.ok(p.gone || fits(p.for, video), "nothing meant for another video is in it");
  let at = 0;
  const fixed = spoken(all, log);
  for (const { words, length } of fixed.values())
    words.forEach((w, i) =>
      assert.ok(
        w.to > w.from && w.to <= length && (!i || w.from >= words[i - 1].to),
        "words follow one another",
      ),
    );
  for (const p of cut.parts) {
    assert.equal(p.start, at, "parts follow one another exactly");
    assert.ok(p.to > p.from, "no part is empty");
    assert.ok([p.start, p.from, p.to].every(Number.isInteger), "whole samples");
    const pick = cut.picks.find((q) => q.id === p.pick);
    assert.ok(
      !pick.gone && p.source === pick.source && p.from >= pick.from && p.to <= pick.to,
      "a part is inside its pick",
    );
    assert.ok(p.from >= 0 && p.to <= all.get(p.source).length, "and inside its source");
    at += p.to - p.from;
  }
  assert.equal(cut.length, at);
  for (const [i, p] of cut.parts.entries())
    if (cut.parts[i - 1]?.pick === p.pick)
      assert.ok(p.from > cut.parts[i - 1].to, "a pick never plays the same moment twice");
  // there and back: finished to source to finished, across every edge
  for (const p of cut.parts)
    for (const t of [p.start, p.start + 1, p.start + p.to - p.from - 1]) {
      const s = sourceAt(cut, t);
      if (t >= cut.length || !s) continue;
      assert.ok(finishedAt(cut, s.part.source, s.at).includes(t), "a moment traces back to itself");
    }
  assert.equal(sourceAt(cut, cut.length), undefined);
  assert.equal(sourceAt(cut, -1), undefined);
  for (const w of cut.words) {
    const f = fixed.get(w.source).words.find((x) => x.id === w.id),
      here = sourceAt(cut, w.from);
    assert.ok(
      here && here.at >= f.from && here.at < f.to && here.part.pick === w.pick,
      "a word starts where its sound does",
    );
    assert.ok(
      w.to > w.from && w.heard > 0 && w.heard <= 1 + 1e-9,
      "and is heard for as long as it plays",
    );
  }
  // any moment, asked of each edit in turn: automations in the order they were turned on, then everyone else
  const force = log.filter((e) => standing(log).has(e.id)),
    turned = new Set(force.filter((e) => e.op === "use").map((e) => e.name));
  const trims = force.filter((e) => e.op === "remove" || e.op === "restore"),
    line = [
      ...[...turned].flatMap((n) => trims.filter((e) => e.by === "automation" && e.who === n)),
      ...trims.filter((e) => e.by !== "automation"),
    ];
  if (!trims.some((e) => e.pick || e.for))
    for (const p of cut.picks.filter((q) => !q.gone && !q.over))
      for (let k = 1; k < 8; k++) {
        const m = Math.floor(p.from + ((p.to - p.from) * k) / 8);
        const said = (x) =>
          line.findLast((e) => e.source === p.source && x >= e.from && x < e.to)?.op !== "remove";
        const plays = said(m),
          does = cut.parts.some((q) => q.pick === p.id && m >= q.from && m < q.to);
        if (does) assert.ok(plays, `s${p.source}@${m} plays though it was taken out`);
        else if (plays) {
          let a = m,
            b = m;
          const out = (x) => !said(x) || x < p.from || x >= p.to;
          while (!out(a - 1) && m - a < 1700) a--;
          while (!out(b) && b - m < 1700) b++;
          assert.ok(b - a < RATE / 30, `s${p.source}@${m} is missing though nothing took it out`);
        }
      }
  // every kept moment of every pick is one no edit in force took out, and the other way round
  const on = standing(log);
  for (const p of cut.picks.filter((q) => !q.gone && !q.over))
    for (const e of log)
      if (
        on.has(e.id) &&
        e.op === "restore" &&
        e.source === p.source &&
        !log.some((x) => x.op === "remove" && x.by !== "automation" && x.id > e.id && on.has(x.id))
      ) {
        const a = Math.max(e.from, p.from),
          b = Math.min(e.to, p.to);
        if (b - a < RATE / 30) continue;
        assert.ok(
          cut.parts.some((q) => q.pick === p.id && q.from <= a && q.to >= b),
          "what a person put back last stays, whatever an automation says",
        );
      }
}

const RUNS = +(process.env.RUNS ?? 2000),
  FROM = +(process.env.FROM ?? 1),
  only = process.env.SEED && +process.env.SEED;
test(`${RUNS} random projects`, () => {
  for (let seed = only ?? FROM; seed < (only ? only + 1 : FROM + RUNS); seed++) {
    const d = dice(seed),
      all = sources(d),
      log = [],
      was = [plan(resolve(all, []))];
    try {
      for (let n = d.i(1, 40); n > 0; n--) {
        log.push(step(d, all, log));
        const cut = resolve(all, log);
        holds(all, log, cut);
        was.push(plan(cut));
      }
      for (const f of videos(log)) holds(all, log, resolve(all, log, f), f);
      assert.deepEqual(
        standing(log),
        obvious(log),
        "the same edits are in force as working it out one by one",
      );
      const id = log.length + 1,
        to = d.i(0, log.length),
        me = { id, by: "person", who: "p" };
      assert.equal(
        plan(resolve(all, [...log, { ...me, op: "back", to }])),
        was[to],
        "going back gives exactly what was there",
      );
      const last = log.at(-1),
        undone = [...log, { ...me, op: "undo", edit: last.id }];
      assert.equal(
        plan(resolve(all, undone)),
        was[log.length - 1],
        "undoing the last edit is as if it never was",
      );
      assert.equal(
        plan(resolve(all, [...undone, { ...me, id: id + 1, op: "undo", edit: id }])),
        was[log.length],
        "undoing the undo brings it back",
      );
      assert.equal(
        plan(resolve(all, structuredClone(log))),
        was.at(-1),
        "the same log is the same cut",
      );
    } catch (e) {
      throw new Error(`SEED=${seed}: ${e.message.split("\n")[0]}`);
    }
  }
});

// what the random ones can't tell from any other answer
const one = new Map([[1, { id: 1, length: 100 * RATE, level: new Int8Array(20000), words: [] }]]),
  sec = (n) => n * RATE;
const log = (...ops) => ops.map((o, i) => ({ id: i + 1, by: "person", who: "p", ...o })),
  keep = (a, b, after) => ({
    op: "keep",
    source: 1,
    from: sec(a),
    to: sec(b),
    ...(after !== undefined && { after }),
  });
const parts = (cut) => cut.parts.map((p) => `${p.from / RATE}-${p.to / RATE}`).join(" "),
  plays = (...ops) => parts(resolve(one, log(...ops)));
test("what came after a pick stays where it was when that pick is undone", () => {
  assert.equal(
    plays(keep(0, 10), keep(20, 30), keep(40, 50, 1), keep(60, 70, 3), { op: "undo", edit: 3 }),
    "0-10 60-70 20-30",
  );
  assert.equal(
    plays(keep(0, 10), keep(20, 30), keep(40, 50, 1), { op: "drop", pick: 1 }, keep(60, 70, 1)),
    "60-70 40-50 20-30",
  );
});
test("a removal in one use of a source holds when that use is split, and only there", () => {
  const twice = [
    keep(0, 10),
    keep(0, 10),
    { op: "remove", source: 1, from: sec(4), to: sec(8), pick: 1 },
  ];
  assert.equal(plays(...twice), "0-4 8-10 0-10");
  assert.equal(plays(...twice, { op: "split", pick: 1, at: sec(6) }), "0-4 8-10 0-10");
  assert.equal(
    plays(...twice, { op: "split", pick: 1, at: sec(6) }, keep(50, 51, 1)),
    "0-4 50-51 8-10 0-10",
  );
  assert.equal(
    plays(
      keep(0, 10),
      { op: "split", pick: 1, at: sec(5) },
      { op: "remove", source: 1, from: sec(4), to: sec(8), pick: 1 },
    ),
    "0-4 5-10",
    "one made after the split means the half it named",
  );
  assert.equal(
    plays(keep(0, 10), { op: "split", pick: 1, at: sec(5) }, keep(50, 51, 1), {
      op: "undo",
      edit: 2,
    }),
    "0-10 50-51",
    "undoing a split heals it",
  );
});
test("moving goes where it says", () => {
  const three = [keep(0, 1), keep(2, 3), keep(4, 5)];
  assert.equal(plays(...three, { op: "move", pick: 3, after: 0 }), "4-5 0-1 2-3");
  assert.equal(plays(...three, { op: "move", pick: 1, after: 3 }), "2-3 4-5 0-1");
  assert.equal(plays(...three, { op: "move", pick: 2, after: 2 }), "0-1 2-3 4-5");
});
test("each video is what's for all of them and what's for it", () => {
  const all = log(
      { ...keep(0, 2), for: { opening: "a" } },
      { ...keep(10, 12), for: { opening: "b" } },
      keep(20, 30),
      { op: "remove", source: 1, from: sec(22), to: sec(24), for: { opening: "b" } },
    ),
    of = (f) => parts(resolve(one, all, f));
  assert.deepEqual(videos(all), [{ opening: "a" }, { opening: "b" }]);
  assert.equal(of({ opening: "a" }), "0-2 20-30");
  assert.equal(of({ opening: "b" }), "10-12 20-22 24-30");
  assert.equal(
    videos(
      log(
        { ...keep(0, 1), for: { opening: "a" } },
        { ...keep(0, 1), for: { opening: "b" } },
        { ...keep(2, 3), for: { body: "x" } },
        { ...keep(2, 3), for: { body: "y" } },
        { ...keep(4, 5), for: { body: "z" } },
      ),
    ).length,
    6,
  );
});
test("a picture can come late, early, or from somewhere else, and the sound never moves", () => {
  const see = (...ops) => {
      const c = resolve(one, log(...ops));
      assert.equal(parts(c), "0-10 20-30");
      return c.pictures.map((p) => `${p.start / RATE}: ${p.from / RATE}-${p.to / RATE}`).join(", ");
    },
    two = [keep(0, 10), keep(20, 30)];
  assert.equal(see(...two, { op: "picture", pick: 2, late: sec(1) }), "0: 0-11, 11: 21-30");
  assert.equal(see(...two, { op: "picture", pick: 2, late: -sec(1) }), "0: 0-9, 9: 19-30");
  const away = (from, to, a, b) => ({
    op: "keep",
    source: 1,
    from: sec(from),
    to: sec(to),
    over: { source: 1, from: sec(a), to: sec(b) },
  });
  assert.equal(
    see(...two, away(50, 52, 4, 9)),
    "0: 0-4, 4: 50-52, 6: 6-10, 10: 20-30",
    "as long as it lasts",
  );
  assert.equal(
    see(...two, away(50, 80, 24, 26)),
    "0: 0-10, 10: 20-24, 14: 50-52, 16: 26-30",
    "and no longer than what it covers",
  );
  assert.equal(see(...two, away(50, 52, 60, 70)), "0: 0-10, 10: 20-30");
});
test("another take goes where the first was", () => {
  assert.equal(
    plays(keep(0, 1), keep(2, 3), keep(4, 5), {
      op: "replace",
      pick: 2,
      source: 1,
      from: sec(60),
      to: sec(62),
    }),
    "0-1 60-62 4-5",
  );
});
test("someone keeps their number through a shot, though someone crosses, and not after a cut", () => {
  const at = (i, x, who) => ({ at: i * EVERY, x, y: 0.5, w: 0.2, h: 0.8, who });
  const seen = follow(
      [0, 1, 2, 3, 4, 5].flatMap((i) => [
        at(i, 0.3 + i * 0.03, "a"),
        ...(i === 2 ? [] : [at(i, 0.8, "b")]),
      ]),
      [4 * EVERY],
    ),
    ids = (who) => seen.filter((p) => p.who === who).map((p) => p.id);
  assert.deepEqual(ids("a"), [1, 1, 1, 1, 3, 3]);
  assert.deepEqual(ids("b"), [2, 2, 2, 4, 4], "missed once, still the same person");
});
test("a shot is about the nearest person, not whoever passes behind", () => {
  const host = (i) => ({
      at: i * EVERY,
      id: 1,
      joints: {},
      face: { x: 0.6, y: 0.2, w: 0.07, h: 0.16 },
    }),
    passer = (i) => ({
      at: i * EVERY,
      id: 2,
      joints: {},
      face: { x: 0.1 * i, y: 0.3, w: 0.03, h: 0.07 },
    });
  const seen = Array.from({ length: 9 }, (_, i) => [host(i), passer(i)]).flat();
  assert.equal(subject(seen, 0, 3 * RATE).x, 0.6);
  assert.equal(
    subject(
      seen.filter((f) => f.face.h < 0.1),
      0,
      3 * RATE,
    ),
    undefined,
    "no one near enough is no one",
  );
  assert.equal(subject([], 0, RATE), undefined);
  const facing = (id, x, eyes) =>
    Array.from({ length: 6 }, (_, i) => ({
      at: i * EVERY,
      id,
      joints: { leftEye: [x + eyes, 0.2], rightEye: [x, 0.2] },
      face: { x, y: 0.2, w: 0.08, h: id === 1 ? 0.18 : 0.16 },
    }));
  assert.equal(
    subject([...facing(1, 0.4, 0.002), ...facing(2, 0.65, 0.025)], 0, 3 * RATE).x,
    0.65,
    "of two as near, the one facing the camera",
  );
});
/** Two people through a talk: whoever's voice is heard moves their mouth more. */
const TALK = () => {
  // who talks, second by second
  const said = [..."AAAAABBBBBAAAAAB"],
    voices = said.map((who, i) => ({ who, from: i * RATE, to: (i + 1) * RATE }));
  const person = (id, voice, x, h) =>
    said.flatMap((who, i) =>
      [0, 1].map((k) => ({
        at: (2 * i + k) * EVERY,
        id,
        joints: {},
        talks: (who === voice ? 1.1 : 0.7) + (k ? 0.05 : -0.05),
        face: { x: x + 0.004 * k, y: 0.3, w: 0.08, h },
      })),
    );
  return {
    voices,
    // the guest is nearer, so by nearness alone every shot would be theirs
    people: [...person(1, "A", 0.3, 0.15), ...person(2, "B", 0.7, 0.18)],
  };
};
test("the frame is on whoever is talking, and turns when someone else does", () => {
  const { people, voices } = TALK(),
    s = (n) => n * RATE,
    on = (l) => l.map((t) => [t.from / RATE, t.to / RATE, t.who && +t.who.x.toFixed(1)]);
  assert.equal(subject(people, 0, s(4), voices).id, 1);
  assert.equal(subject(people, s(6), s(9), voices).id, 2);
  assert.equal(subject(people, 0, s(4)).id, 2, "with no voices it's whoever is nearest");
  const [talk] = turns([{ source: 1, from: s(2), to: s(13) }], () => ({ people, voices }));
  assert.deepEqual(on(talk), [
    [2, 5, 0.3],
    [5, 10, 0.7],
    [10, 13, 0.3],
  ]);
  // a word from the other one isn't a turn
  const brief = turns([{ source: 1, from: s(11), to: s(15.5) }], () => ({ people, voices }));
  assert.deepEqual(on(brief[0]), [[11, 15.5, 0.3]]);
});
test("a small cut in a shot doesn't move the picture", () => {
  const { people, voices } = TALK(),
    s = (n) => Math.round(n * RATE),
    at = (parts) =>
      turns(
        parts.map(([from, to]) => ({ source: 1, from: s(from), to: s(to) })),
        () => ({ people, voices }),
      ).map((l) => l[0].who.x);
  const [a, b, c] = at([
    [0, 1.3],
    [1.6, 1.9],
    [2.2, 4.5],
  ]);
  assert.ok(a === b && b === c, "held alike through both");
  // the other one's half second in between doesn't pull it over and back
  const short = at([
    [2, 4.8],
    [5.1, 5.6],
  ]);
  assert.equal(short[0], short[1]);
  // someone who has moved is framed where they are now
  for (const p of people) if (p.id === 1 && p.at >= 2 * RATE) p.face.x = 0.5;
  const [then, now] = at([
    [0, 1.3],
    [2.6, 4.5],
  ]);
  assert.ok(now - then > 0.15);
});
test("only what's quiet in a pause is quiet", () => {
  const level = new Int8Array(2000).fill(-50),
    put = (from, to, db) => level.fill(db, from * 200, to * 200);
  put(0, 4, -12); // talk
  put(4, 4.2, -20); // its last sound
  put(5, 5.8, -18); // a laugh
  put(6.5, 6.53, -10); // a click
  put(8, 10, -12);
  const got = quiet(level, 4 * RATE, 8 * RATE).map((q) => q.map((n) => +(n / RATE).toFixed(2)));
  assert.deepEqual(got, [
    [4.2, 5],
    [5.8, 8],
  ]);
  assert.deepEqual(quiet(level, 5.1 * RATE, 5.6 * RATE), []);
});
