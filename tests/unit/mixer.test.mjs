import { test } from "node:test";
import assert from "node:assert/strict";
import { OfflineAudioContext } from "node-web-audio-api";
import { mixAmount, mixRack } from "../../sdk/mixer.ts";

const rate = 48000;
const close = (got, want, delta = 0.00005) =>
  assert(Math.abs(got - want) < delta, `${got}, expected ${want} ± ${delta}`);
async function render(lanes, write, clock = {}, options = {}) {
  const ctx = new OfflineAudioContext(2, Math.round(rate * (options.duration ?? 1)), rate);
  const rack = mixRack(
    ctx,
    ctx.destination,
    lanes,
    { bpm: 120, seconds: 1, ...clock },
    options.effects,
  );
  const feed = (bus, id, left, right = left) => {
    const src = ctx.createBufferSource(),
      buf = ctx.createBuffer(2, ctx.length, rate);
    [left, right].forEach((source, c) => {
      const data = buf.getChannelData(c);
      if (typeof source === "number") data.fill(source);
      else for (let j = 0; j < data.length; j++) data[j] = source(j, j / rate);
    });
    src.buffer = buf;
    src.connect(rack.input(bus, id));
    src.start();
  };
  write(feed, rack);
  const result = await ctx.startRendering();
  rack.dispose();
  return [result.getChannelData(0), result.getChannelData(1)];
}

test("mix lanes evaluate in score beats or picture seconds with independent depth", () => {
  const lane = {
    effect: "dip",
    target: "master",
    amount: 0.5,
    points: [
      [2, 1],
      [0, 0],
      [1, 0.3],
      [1, 0.4],
    ],
  };
  const initial = structuredClone(lane);
  close(mixAmount(lane, 0.25, 120), 0.1);
  close(mixAmount({ ...lane, clock: "seconds" }, 0.25, 120), 0.05);
  close(mixAmount({ ...lane, shape: "hold" }, 0.75, 120), 0.2);
  close(mixAmount({ ...lane, shape: "smooth" }, 0.125, 120), 0.03125);
  close(mixAmount({ ...lane, enabled: false }, 1, 120), 0);
  close(mixAmount({ ...lane, points: [] }, 1, 120), 0.5);
  assert.deepEqual(lane, initial);
});
test("local inserts feed a single shared bus before the master, with a dry fallback", async () => {
  const lanes = ["snare", "kit", "master"].map((target) => ({
    target,
    effect: "dip",
    amount: 0.5,
  }));
  lanes.push({ target: "keys", effect: "some custom effect" });
  const [l, r] = await render(lanes, (feed) => {
    feed("kit", "snare", 0.25, 0);
    feed("kit", "kick", 0.1, 0);
    feed("music", "keys", 0, 0.28);
  });
  const gain = 0.5 ** 1.65;
  close(l[12000], (0.25 * gain + 0.1) * gain * gain);
  close(r[12000], 0.28 * gain);
});
test("a seek and subsequent loop keep the envelope on the transport clock", async () => {
  const lane = {
    target: "drums",
    effect: "dip",
    points: [
      [0, 0.1],
      [0.6, 0.83],
      [2, 0.1],
    ],
    shape: "smooth",
  };
  const [l] = await render([lane], (feed) => feed("drums", "kick", 0.51), {
    offset: 0.4,
    start: 0.1,
    repeats: 1,
  });
  for (const t of [0.2, 0.37, 0.65, 0.8, 0.93]) {
    close(l[Math.round(t * rate)], 0.51 * (1 - mixAmount(lane, (t + 0.3) % 1, 120)) ** 1.65, 0.002);
  }
});
test("closing the echo send still lets the first captured impulse return on the dotted eighth", async () => {
  const lane = {
    target: "lead",
    effect: "echo",
    clock: "seconds",
    points: [
      [0, 1],
      [0.01, 1],
      [0.02, 0],
    ],
  };
  const [l, r] = await render([lane], (feed) =>
    feed("lead", "note", (j) => (j === 0 || j === 4800 ? 0.32 : 0)),
  );
  const abs = (a, t) =>
    Math.max(...a.slice(Math.round(t * rate), Math.round(t * rate) + 90).map(Math.abs));
  assert(abs(l, 0.375) > 0.06 && abs(r, 0.375) > 0.02);
  assert(abs(l, 0.75) > 0.02 && abs(r, 0.75) > 0.03);
  close(abs(l, 0.475), 0);
});
test("true bypass silences wet tails and zero depth preserves the stereo input", async () => {
  const effects = ["highpass", "lowpass", "gate", "drive", "reverb", "echo", "width", "dip"];
  const dry = (j) => 0.06 * Math.sin(j * 0.031);
  for (const bypass of [true, false]) {
    const [l, r] = await render(
      effects.map((effect) => ({ target: "master", effect, amount: bypass ? 0.91 : 0 })),
      (feed, rack) => {
        feed("bed", "line", dry, 0.14);
        if (bypass) rack.bypass(true, 0, 0);
      },
    );
    for (let i = 0; i < rate; i += 23) {
      close(l[i], dry(i));
      close(r[i], 0.14);
    }
  }
});
test("a user insert can schedule its own audio parameter without effect names in the core", async () => {
  const lane = { target: "lead", effect: "reverse fader", amount: 0.2 };
  const [l] = await render(
    [lane],
    (feed) => feed("lead", "line", 0.1),
    {},
    {
      effects: {
        "reverse fader": (input, output, control) => {
          const node = input.context.createGain();
          input.connect(node).connect(output);
          control(node.gain, (x) => 1 - x);
        },
      },
    },
  );
  close(l[5000], 0.08);
});
