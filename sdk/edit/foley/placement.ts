// A listening point suggested from silent movement and editable words.
// Screen extent is a scale cue. It cannot recover metric depth from one view.
import type { Direction } from "../foley.ts";
import type { Motion } from "./motion.ts";
import type { Plan } from "./plan.ts";
import { RATE } from "../../sound.ts";
import { fps } from "./motion.ts";
import { perspective } from "../../foley.ts";
import { refine } from "./contact.ts";
import { positive } from "./choice.ts";

export type Placement = {
  weight: number;
  force: number;
  gainDb: number;
  width?: number;
  travel?: boolean;
  occlusion: number;
  room: number;
  path: { frame: number; pan: number; distance: number }[];
};
const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(x, high));
const round = (x: number) => Math.round(x * 1000) / 1000;
const samplesPerFrame = RATE / fps;
function number(s?: string) {
  if (s?.trim() && Number.isFinite(Number(s))) return Number(s);
}
function character(plan: Pick<Plan, "action" | "weight">, words: string) {
  if (
    /\b(tiny|delicate|pen|plug|keycard|necklace|mouse|small switch|sunscreen|droplets?)\b/i.test(
      words,
    )
  )
    return 0.2;
  if (/\b(heavy|massive|cargo|truck|car|solid|slam)\b/i.test(words)) return 0.92;
  if (/\b(lightweight|feather|thin|paper|rice|cards?|spray|leaves|pencil)\b/i.test(words))
    return 0.26;
  if (plan.weight !== undefined) return plan.weight;
  switch (plan.action) {
    case "shut":
      return 0.82;
    case "step":
    case "cycle":
      return 0.72;
    case "bounce":
    case "settle":
      return 0.59;
    case "press":
    case "insert":
    case "hit":
    case "return":
      return 0.31;
    case "flow":
    case "scatter":
      return 0.4;
    default:
      return 0.47;
  }
}

export function dynamics(plan: Pick<Plan, "name" | "action" | "weight">, direction: Direction) {
  const tags = direction.tags ?? {};
  const words = positive(direction) + " " + plan.name;
  const apparentSize = character(plan, words);
  const weight = clamp(
    number(tags.weight) ??
      (/light|small|tiny/i.test(tags.weight ?? "")
        ? 0.16
        : /heavy|solid/i.test(tags.weight ?? "")
          ? 0.94
          : apparentSize),
  );
  const flush = /\b(slam|forceful|hard hit|abrupt|firmly|stomp|pound)\b/i.test(words);
  const soft = /\b(soft|delicate|gentle|gently|lightly|quiet|faint)\b/i.test(words);
  const force = clamp(number(tags.force) ?? (soft ? 0.25 : flush ? 0.91 : 0.56));
  return { words, weight, force, apparentSize };
}

export function placement(plan: Plan, picture: Motion, direction: Direction): Placement {
  const tags = direction.tags ?? {};
  const { words, weight, force, apparentSize } = dynamics(plan, direction);
  const gainDb = clamp((number(tags.gainDb) ?? 0) + (plan.gainDb ?? 0), -160, 100);
  const occlusion = clamp(
    number(tags.occlusion) ??
      (/\b(muffled|occluded|behind glass|behind a wall)\b/i.test(words) ? 0.55 : 0),
  );
  const outdoors =
    /\b(outside|outdoors?|snow|gravel|grass|trail|leaves|forest|rain|ocean|surf)\b/i.test(words);
  const room = clamp(number(tags.room) ?? (outdoors ? 0.045 : (plan.layers[0]?.room ?? 0.19)));
  const diffuse = plan.action === "bed" || plan.action === "sweep";
  const distance =
    number(tags.distance) ??
    (/\b(distant|far away|background|wide shot)\b/i.test(words)
      ? 6
      : /\b(close[- ]?up|nearby|foreground|close to camera)\b/i.test(words)
        ? 0.7
        : diffuse
          ? 1
          : undefined);
  const pan =
    number(tags.pan) ??
    (tags.pan ? undefined : plan.operation?.pan) ??
    (/left/i.test(tags.pan ?? "")
      ? -0.55
      : /right/i.test(tags.pan ?? "")
        ? 0.55
        : diffuse
          ? 0
          : undefined);
  const endPan = number(tags.panEnd),
    endDistance = number(tags.distanceEnd);
  const pos = picture.locations ?? [];
  const path: Placement["path"] = [];
  const moving = [
    "step",
    "bounce",
    "strokes",
    "rub",
    "flow",
    "fold",
    "cycle",
    "scatter",
    "series",
    "shut",
    "motor",
    "friction",
    "roll",
  ].includes(plan.action);
  const center = Math.round((plan.layers[0]?.at ?? 0) / samplesPerFrame);
  const extent = pos.map((p) => p[1]).sort((a, b) => a - b);
  const broad = extent[Math.floor(0.9 * extent.length)] || 0.16;
  const scale = plan.action === "step" ? 0.49 : 0.18 + 0.77 * apparentSize;
  let x = 0,
    d = scale / Math.sqrt(broad);
  for (let frame = 0; frame < Math.max(1, plan.frames); frame += 4) {
    const focus = moving ? frame : center;
    let sum = 0,
      area = 0,
      horizontal = 0;
    for (let j = Math.max(0, focus - 7); j < Math.min(focus + 6, pos.length); j++) {
      const [where, size, support] = pos[j];
      const w = support * (8 - Math.abs(j - focus));
      horizontal += w * where;
      area += w * size;
      sum += w;
    }
    if (sum > 1) {
      const alpha = frame ? 0.49 : 1;
      x += alpha * (horizontal / sum - x);
      d += alpha * (scale / Math.sqrt(0.45 * broad + (0.55 * area) / sum) - d);
    }
    const blend = frame / Math.max(1, plan.frames - 1);
    const lateral = pan ?? 0.72 * x,
      depth = distance ?? clamp(d, 0.65, 6.5);
    path.push({
      frame,
      pan: round(
        clamp(endPan === undefined ? lateral : lateral + blend * (endPan - lateral), -1, 1),
      ),
      distance: round(
        clamp(endDistance === undefined ? depth : depth + blend * (endDistance - depth), 0.1, 100),
      ),
    });
    if (
      endPan === undefined &&
      endDistance === undefined &&
      (!moving || (distance !== undefined && pan !== undefined))
    )
      break;
  }
  const last = path.at(-1)!;
  if ((endPan !== undefined || endDistance !== undefined) && last.frame < plan.frames - 1)
    path.push({
      frame: plan.frames - 1,
      pan: round(clamp(endPan ?? last.pan, -1, 1)),
      distance: round(clamp(endDistance ?? last.distance, 0.1, 100)),
    });
  const width = clamp(number(tags.width) ?? plan.width ?? (plan.action === "bed" ? 0.38 : 0));
  const travel = /^(?:true|yes|on|1)$/i.test(tags.travel ?? "");
  return {
    weight,
    force,
    gainDb,
    room,
    occlusion,
    path,
    ...(width ? { width } : {}),
    ...(travel ? { travel } : {}),
  };
}

// Do the spatial pass *after* establishing the dry level. Otherwise a
// distant voice is turned back up and the distinction is lost.
export function place(dry: Float32Array, p: Placement) {
  const ears = perspective(),
    l = new Float32Array(dry.length),
    r = new Float32Array(dry.length);
  const gain = 10 ** ((p.gainDb + 8 * (p.weight - 0.5) + 6 * (p.force - 0.55)) / 20);
  let key = 0,
    peak = 0;
  for (let i = 0; i < dry.length; i += samplesPerFrame) {
    const frame = i / samplesPerFrame;
    while (key + 1 < p.path.length && p.path[key + 1].frame <= frame) key++;
    const a = p.path[key],
      b = p.path[key + 1] ?? a;
    const t = clamp((frame + 1 - a.frame) / Math.max(1, b.frame - a.frame));
    const distance = a.distance + t * (b.distance - a.distance);
    const pan = a.pan + t * (b.pan - a.pan);
    const emit = ears(
      {
        distance,
        pan,
        travel: p.travel,
        occlusion: p.occlusion,
        room: clamp(p.room + 0.055 * (distance - 1)),
      },
      samplesPerFrame,
    );
    const end = Math.min(i + samplesPerFrame, dry.length);
    for (let j = i; j < end; j++) {
      const v = dry[j] * gain;
      // A short, decorrelated side signal for diffuse beds. The low
      // frequencies stay centered and the side cancels in a mono fold.
      const side = p.width
        ? gain * p.width * 0.65 * ((dry[j - 413] ?? 0) - (dry[j - 787] ?? 0))
        : 0;
      const out = emit(v + side, v - side);
      l[j] = out[0];
      r[j] = out[1];
      peak = Math.max(peak, Math.abs(l[j]), Math.abs(r[j]));
    }
  }
  // A common peak ceiling preserves azimuth. Don't normalize each ear.
  if (peak > 0.94)
    for (const ch of [l, r]) for (let i = 0; i < ch.length; i++) ch[i] *= 0.94 / peak;
  return [l, r];
}

// Only interpolate where the nearby measurements support the event.
// A rounded video frame is an observation, not a sample-accurate timestamp.
function moment(
  rows: Motion["rows"],
  t: number,
  action: Plan["action"],
  weight: number,
  stop?: number,
) {
  const val = (k: number, column = 0) => rows[Math.max(0, Math.min(rows.length - 1, k))][column];
  if (action === "hit" && val(t) > 70 && val(t, 7) > 75) return t;
  if (action === "shut" || action === "settle") {
    // Distinguish a surface coming to rest from an arbitrary speed peak.
    // A substantial panel carries through the initial deceleration.
    if (stop !== undefined && weight > 0.68) return t + (stop - t) * clamp((weight - 0.58) * 4);
    const speed = (k: number) => 0.25 * val(k - 1) + 0.5 * val(k) + 0.25 * val(k + 1);
    const base = speed(t);
    const crossing = base * (0.8 - 0.32 * weight);
    if (base > 1 && speed(t + 1) < base && speed(t + 3) < base * 0.55) {
      for (let j = t + 1; j <= t + 3; j++) {
        if (speed(j) < crossing)
          return j - 1 + clamp((speed(j - 1) - crossing) / (speed(j - 1) - speed(j)));
      }
    }
  }
  if (action === "insert") {
    // A snap can follow a squeeze. Look for a brief pause and a second,
    // comparable push before the hand withdraws.
    for (let j = t + 4; j <= t + 8 && j < rows.length - 2; j++) {
      if (
        val(j - 1) < 0.25 * val(t) &&
        val(j) > 0.6 * val(t) &&
        val(j) < 1.28 * val(t) &&
        val(j + 1) < val(j)
      )
        return j + 0.5;
    }
  }
  if (action === "step" || action === "cycle" || action === "drip" || action === "burst") return t;
  const v = (j: number) => val(j, 3) + 0.38 * val(j, 5);
  const l = v(t - 1),
    mid = v(t),
    r = v(t + 1);
  if (mid > l && mid > r) return t + clamp((0.5 * (r - l)) / (2 * mid - l - r), -0.5, 0.5);
  return t;
}

/** Keep the basic plan available as an alternative. Explicit times, stop
 * choices, inferred repetitions and continuous envelopes keep their clocks. */
export function stagePlan(
  plan: Plan,
  picture: Motion,
  direction: Direction = {},
  manual = false,
  curve?: number[],
): Plan {
  const { tags } = direction;
  const shift = manual ? 0 : Math.round(((number(tags?.offsetMs) ?? 0) * RATE) / 1000);
  const timed = shift
    ? {
        ...plan,
        offset: clamp(shift, -plan.frames * samplesPerFrame, plan.frames * samplesPerFrame),
      }
    : plan;
  if (tags?.perspective === "flat") return timed;
  const p = placement(plan, picture, direction);
  const multiple =
    plan.action === "series" ||
    plan.action === "bounce" ||
    plan.layers.some((l) => l.at !== plan.layers[0]?.at);
  const layers = plan.layers.map((layer) => {
    let at = layer.at;
    if (
      !manual &&
      (!tags?.timing || tags.timing === "learned") &&
      !layer.inferred &&
      !layer.follow &&
      !layer.grains &&
      layer.anchor !== "start"
    ) {
      const t = layer.at / samplesPerFrame;
      if (Number.isInteger(t) && t >= 0 && t < picture.rows.length) {
        let frame = moment(
          picture.rows,
          t,
          plan.action,
          p.weight,
          layer.stop === undefined ? undefined : layer.stop / samplesPerFrame,
        );
        if (curve && picture.rows[t][0] <= 70) frame = refine(curve, frame, multiple);
        at = Math.round(samplesPerFrame * frame);
      }
    }
    return { ...layer, at, proposed: at === layer.at ? layer.proposed : layer.at };
  });
  const placed = { ...timed, layers };
  // For a single hit, listen where the impact was finally placed.
  const changed = p.path.length === 1 && layers[0]?.at !== plan.layers[0]?.at;
  return { ...placed, placement: changed ? placement(placed, picture, direction) : p };
}
