// Where an effect might land, even in a silent film. Look for a patch that changes velocity
// abruptly. A turn in the picture says nothing by itself about what made the sound.
import { once } from "node:events";
import { ffmpegPipe, frameTimes, probe, samples } from "../ffmpeg.ts";
import { RATE } from "./cut.ts";

type Picture = { pixels: Buffer; time: number };
type Velocity = [x: number, y: number];
type Change = {
  kind: "turn" | "stop" | "start";
  x: number;
  y: number;
  before: Velocity;
  after: Velocity;
};
type PictureCue = { at: number; frame: number } & (Change | { kind: "cut" });
type Attack = { kind: "attack"; at: number };
export type Cue = PictureCue | Attack;

const SIZE = 192, // pixels on the long side
  STEP = 5, // spacing between patches
  REACH = 12; // how far a patch can move in either direction

/** Follow a small patch of the middle picture into a neighbour. Try a coarse grid, then
 *  the pixels around the best match. Prefer staying still on a tie. */
function follow(
  a: Buffer,
  b: Buffer,
  w: number,
  x: number,
  y: number,
  texture: number,
): Velocity | undefined {
  const i = y * w + x;
  let best = Infinity,
    dx = 0,
    dy = 0;
  function tryAt(u: number, v: number) {
    if (x + u < 4 || x + u >= w - 4 || y + v < 4 || (y + v + 4) * w >= a.length) return;
    const offset = v * w + u;
    let cost = (u * u + v * v) * 0.5;
    for (let row = -4; row <= 4; row += 2) {
      const l = i + row * w;
      for (let k = l - 4; k <= l + 4; k += 2) cost += Math.abs(a[k] - b[k + offset]);
      if (cost >= best) return;
    }
    best = cost;
    dx = u;
    dy = v;
  }
  tryAt(0, 0);
  if (best < 25 * 3) return [0, 0];
  const still = best;
  for (let v = -REACH; v <= REACH; v += 2) for (let u = -REACH; u <= REACH; u += 2) tryAt(u, v);
  const bx = dx,
    by = dy;
  for (let v = by - 1; v <= by + 1; v++) for (let u = bx - 1; u <= bx + 1; u++) tryAt(u, v);
  if (best <= Math.min(still * 0.55, 25 * 15, texture * 0.35 + 25 * 3)) return [dx, dy];
}

/** Work in pixels per 1/30 s so the same motion counts at different frame rates. */
function changes(
  w: number,
  h: number,
  from: Picture,
  now: Picture,
  to: Picture,
  earlier?: Picture,
) {
  const a = from.pixels,
    b = now.pixels,
    c = to.pixels,
    left = now.time - from.time,
    right = to.time - now.time,
    back = earlier ? now.time - earlier.time : 0,
    votes: Change[] = [];
  if (left <= 0 || right <= 0 || Math.max(left, right) >= 0.15) return [];
  // At low frame rates there may be only one picture of the turn.
  const threshold = Math.min(1, 1 / (30 * Math.max(left, right)));
  // Widespread movement makes local changes unreliable, particularly along
  // the edges of a pan. Skip those windows before searching for matches.
  let moving = 0,
    total = 0;
  for (let y = 0; y + 12 <= h; y += 12)
    for (let x = 0; x + 12 <= w; x += 12) {
      let changed = 0;
      for (let row = y; row < y + 12; row += 2)
        for (let i = row * w + x; i < row * w + x + 12; i += 2)
          if (Math.abs(a[i] - b[i]) + Math.abs(b[i] - c[i]) > 8) changed++;
      if (changed >= 5) moving++;
      total++;
    }
  if (moving * 3 > total) return [];
  for (let y = 5; y < h - 5; y += STEP)
    for (let x = 5; x < w - 5; x += STEP) {
      // Flat regions and straight edges are ambiguous. Look for detail in both directions.
      let xx = 0,
        yy = 0,
        xy = 0,
        horizontal = 0,
        vertical = 0,
        motion = 0;
      for (let row = y - 4; row <= y + 4; row += 2)
        for (let k = row * w + x - 4; k <= row * w + x + 4; k += 2) {
          const dx = b[k + 1] - b[k - 1],
            dy = b[k + w] - b[k - w];
          horizontal += Math.abs(dx);
          vertical += Math.abs(dy);
          xx += dx * dx;
          yy += dy * dy;
          xy += dx * dy;
          motion += Math.abs(a[k] - b[k]) + Math.abs(c[k] - b[k]);
        }
      if (motion < 25 * 9 || Math.min(horizontal, vertical) < 25 * 5) continue;
      // A single diagonal edge also has gradients on both axes. Its position
      // along the edge is unknown, so only follow patches with some curvature.
      if (xx * yy - xy * xy < 0.025 * (xx + yy) ** 2) continue;
      const past = follow(b, a, w, x, y, horizontal + vertical);
      if (!past) continue;
      const future = follow(b, c, w, x, y, horizontal + vertical);
      if (!future) continue;
      // A contact between exposures can leave the patch almost where it
      // was. Look one frame farther back for the approach in that case.
      let before: Velocity = [-past[0] / (30 * left), -past[1] / (30 * left)];
      const after: Velocity = [future[0] / (30 * right), future[1] / (30 * right)],
        outgoing = Math.hypot(...after);
      if (earlier && back > left && back < 0.15 && outgoing > 2 * Math.hypot(...before)) {
        const prior = follow(b, earlier.pixels, w, x, y, horizontal + vertical);
        if (prior && prior[0] * after[0] + prior[1] * after[1] > 0)
          before = [-prior[0] / (30 * back), -prior[1] / (30 * back)];
      }
      const incoming = Math.hypot(...before);
      // A reversal changes velocity by roughly twice the speed of a stop.
      const jump = Math.hypot(before[0] - after[0], before[1] - after[1]);
      if (jump < (incoming && outgoing ? 3.5 : 1.8) * threshold) continue;
      if (
        incoming &&
        outgoing &&
        (Math.min(incoming, outgoing) < 1.5 * threshold ||
          before[0] * after[0] + before[1] * after[1] > -0.25 * incoming * outgoing)
      )
        continue;
      if (!incoming || !outgoing) {
        // A stationary patch on the trailing edge of a passing object looks
        // like a stop. Check that the area around it also came to rest.
        const still = incoming ? c : a;
        let changed = 0;
        for (let r = Math.max(0, y - 12); r <= Math.min(y + 12, h - 1); r += 2)
          for (let col = Math.max(0, x - 12); col <= Math.min(x + 12, w - 1); col += 2)
            if (Math.abs(b[r * w + col] - still[r * w + col]) > 15) changed++;
        if (changed > 6) continue;
      }
      // Check the return trip. Repeated details can swap places in a match
      // and make a steadily moving object appear to reverse direction.
      const consistent = (picture: Buffer, [dx, dy]: Velocity) => {
        if (!dx && !dy) return true;
        const reverse = follow(picture, b, w, x + dx, y + dy, horizontal + vertical);
        return reverse && Math.hypot(reverse[0] + dx, reverse[1] + dy) <= 1.5;
      };
      if (!consistent(a, past) || !consistent(c, future)) continue;
      votes.push({ kind: !incoming ? "start" : !outgoing ? "stop" : "turn", x, y, before, after });
    }
  // Neighbouring patches have to agree on both motions. A camera move spread
  // across the picture isn't a local event.
  const out: (Change & { support: number })[] = [];
  for (const v of votes) {
    const like = votes.filter(
      (p) =>
        p.kind === v.kind &&
        Math.hypot(p.before[0] - v.before[0], p.before[1] - v.before[1]) <= 1.5 &&
        Math.hypot(p.after[0] - v.after[0], p.after[1] - v.after[1]) <= 1.5,
    );
    const near = like.filter((p) => Math.hypot(p.x - v.x, p.y - v.y) <= 20);
    if (near.length < 3 || near.length * 3 < like.length) continue;
    const mean = (f: (p: Change) => number) => near.reduce((s, p) => s + f(p), 0) / near.length;
    out.push({
      kind: v.kind,
      x: mean((p) => p.x),
      y: mean((p) => p.y),
      before: [mean((p) => p.before[0]), mean((p) => p.before[1])],
      after: [mean((p) => p.after[0]), mean((p) => p.after[1])],
      support: near.length,
    });
  }
  return out;
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** For an isolated effect, mark the leading edge of each distinct hit. A peak
 *  is often quite late. Search back from it through the preceding 20 ms. */
export function attacks(x: Float32Array): Attack[] {
  // Sum energy across stereo channels so opposite phases cannot cancel a hit.
  const hop = 2 * (RATE / 200),
    energy = new Float32Array(Math.ceil(x.length / hop)),
    out: Attack[] = [];
  let loudest = 0;
  for (let i = 0; i < energy.length; i++) {
    let sum = 0;
    for (let j = i * hop; j < Math.min((i + 1) * hop, x.length); j++) sum += x[j] * x[j];
    energy[i] = sum / hop;
    loudest = Math.max(loudest, energy[i]);
  }
  for (let i = 0; i < energy.length; i++) {
    const peak = energy[i];
    if (peak < Math.max(1e-8, loudest * 0.01)) continue;
    // A hard leading edge can open into a swell whose peak is much later.
    const jump = peak >= loudest * 0.08 && (energy[i - 1] ?? 0) < peak * 0.04;
    if (!jump && energy[i + 1] > peak) continue;
    // Require a rise out of relative quiet. A ringing tail is still the same hit.
    const from = Math.max(0, i - 4);
    if (energy.subarray(Math.max(0, i - 12), from).some((e) => e > peak * 0.04)) continue;
    let at = from * hop;
    while (at < (i + 1) * hop && x[at] * x[at] < peak * 0.01) at++;
    out.push({ kind: "attack", at: Math.floor(at / 2) });
    i += 15;
  }
  return out;
}

/** Video uses only the picture, timed from its first frame. A separate effect
 *  file has its own clock, including any silence before the first attack. */
export async function cuesOf(file: string): Promise<Cue[]> {
  const { video, hears } = await probe(file);
  if (!video) {
    if (!hears) throw new Error(`${file} has no picture or sound`);
    return attacks(await samples(file, { channels: 2 }));
  }
  const times = await frameTimes(file),
    scale = SIZE / Math.max(video.width, video.height),
    w = Math.max(1, Math.round(video.width * scale)),
    h = Math.max(1, Math.round(video.height * scale)),
    speed = ([x, y]: Velocity): Velocity => [round((x * 30) / w), round((y * 30) / h)],
    clock = (frame: number) => ({ frame, at: Math.round(times[frame] * RATE) }),
    out: PictureCue[] = [],
    held: Picture[] = [],
    // A little context on either side, including at high frame rates.
    step = Math.max(1, Math.min(6, Math.round(video.fps / 30)));
  let lastDifference = 0,
    cut = false,
    earlier: Picture | undefined;
  const pending: (Change & { support: number; frame: number })[] = [];
  function flush(time = Infinity) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const { frame, kind, x, y, before, after } = pending[i];
      if (time - times[frame] <= 0.09) continue;
      pending.splice(i, 1);
      out.push({
        ...clock(frame),
        kind,
        x: round(x / w),
        y: round(y / h),
        before: speed(before),
        after: speed(after),
      });
    }
  }
  function see(picture: Buffer, index: number) {
    if (index >= times.length) return;
    const previous = held.at(-1)?.pixels;
    if (previous) {
      let difference = 0;
      for (let i = 0; i < picture.length; i++) difference += Math.abs(previous[i] - picture[i]);
      difference /= picture.length;
      // A cut is a spike. Don't report the beginning of sustained camera motion.
      if (cut && lastDifference > difference + 30) out.push({ ...clock(index - 1), kind: "cut" });
      cut = difference > 40 && difference > lastDifference + 30;
      if (cut) {
        flush();
        held.length = 0;
        earlier = undefined;
      }
      lastDifference = difference;
    }
    const latest = { pixels: picture, time: times[index] };
    held.push(latest);
    if (held.length < 2 * step + 1) return;
    const frame = index - step;
    flush(times[frame]);
    for (const v of changes(w, h, held[0], held[step], latest, earlier)) {
      // Prefer a full reversal to either half of one at the same location.
      const other = pending.find((p) => Math.hypot(v.x - p.x, v.y - p.y) < 26);
      if (!other) pending.push({ ...v, frame });
      else if (
        (v.kind === "turn") !== (other.kind === "turn")
          ? v.kind === "turn"
          : v.support > other.support
      )
        Object.assign(other, v, { frame });
    }
    earlier = held.shift();
  }

  const child = ffmpegPipe(
      [
        "-v",
        "error",
        "-i",
        file,
        "-map",
        "0:v:0",
        "-vf",
        `scale=${w}:${h}:flags=area,format=gray`,
        "-fps_mode",
        "passthrough",
        "-f",
        "rawvideo",
        "-",
      ],
      ["ignore", "pipe", "pipe"],
    ),
    ended = once(child, "close");
  let error = "",
    count = 0,
    rest: Buffer = Buffer.alloc(0);
  child.stderr!.on("data", (d) => {
    error += d;
  });
  for await (const data of child.stdout!) {
    rest = rest.length ? Buffer.concat([rest, data]) : data;
    while (rest.length >= w * h) {
      see(rest.subarray(0, w * h), count++);
      rest = rest.subarray(w * h);
    }
  }
  const [code] = await ended;
  if (code !== 0 || rest.length || count !== times.length || !count)
    throw new Error(error.trim() || `couldn't match the pictures in ${file} to their times`);
  if (cut) out.push({ ...clock(count - 1), kind: "cut" });
  flush();
  return out.sort((a, b) => a.at - b.at);
}
