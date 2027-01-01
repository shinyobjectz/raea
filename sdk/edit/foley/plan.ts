import { seeded } from "../../dice.ts";
import { nearest, type ReferenceTone } from "./tone.ts";
// Turn a visible interaction into an editable arrangement of recording slices.
// Times in a plan are local 48 kHz samples. Motion curves have 24 values per second.
import type { Direction } from "../foley.ts";
import { contactCurve } from "./contact.ts";
import { dynamics, stagePlan, type Placement } from "./placement.ts";
import { RATE } from "../cut.ts";
import { fps, regionMotion, type Motion } from "./motion.ts";
import {
  positive,
  rank,
  type Material,
  type Palette,
  type ResponseModes,
  type Drive,
} from "./choice.ts";
import {
  arrivals,
  deposits,
  granular,
  floorContact,
  cycles,
  landing,
  closing,
  press,
  passing,
  peaks,
  predict,
  stream,
  strides,
  strongest,
  strokes,
} from "./predict.ts";

export type Layer = {
  cut: number;
  at: number;
  db: number;
  rate: number;
  anchor?: "attack" | "peak" | "load" | "start";
  body?: number;
  room?: number;
  inferred?: boolean;
  // Alternative picture landmarks, in samples. These never replace an
  // explicit placement. A deceleration is often later than actual contact.
  proposed?: number;
  stop?: number;
  pressure?: number;
  resonance?: ResponseModes;
  heat?: {
    mode: "water" | "steam" | "bubbles";
    params: NonNullable<Material["heat"]>;
    rise: boolean;
    powered: number;
  };
  drive?: { params: Drive; start: boolean };
  // Target duration for a sustained sound. Overlap slices of its moving body
  // when necessary, keeping the attack and final release out of any repeats.
  sustain?: number;
  follow?: boolean;
  // Read a continuous recording at a variable speed. Never restart it
  // on an arm swing or add a click on a smooth floor.
  texture?: { seed: number; variation: number; pool?: number[]; brush?: boolean };
  grains?: { seed: number; cuts: number[]; density: number; decay: number; vessel: number };
};

// Every secondary part is a regular, editable performance. An agent can
// replace the source, change the level or placement, or remove it entirely.
export type Part = {
  role: string;
  gainDb: number;
  mute?: boolean;
  plan: Plan;
};
export type Plan = {
  // Relative dB in eight bands. Only set on related handling sounds.
  tone?: number[];
  landing?: number;
  operation?: { start: number; end: number; pan: number };
  scene?: { focusDb: number; muteFocus?: boolean; parts: Part[] };
  frames: number;
  placement?: Placement;
  // Shift the complete performance after rendering. This keeps tempo,
  // pressure envelopes, the random seed and the mic path in sync.
  offset?: number;
  name: string;
  action: Material["action"];
  weight?: number;
  width?: number;
  gainDb?: number;
  layers: Layer[];
  activity?: number[];
};

const hop = RATE / fps;
const bound = (x: number) => Math.max(0, Math.min(1, x));
const decibels = (x: number) => 20 * Math.log10(Math.max(0.001, x));
function spans(activity: number[], threshold: number, gap: number) {
  const spans: { start: number; end: number }[] = [];
  for (let i = 0; i < activity.length; i++) {
    if (activity[i] < threshold) continue;
    const span = spans.at(-1);
    if (span && i - span.end <= gap) span.end = i;
    else spans.push({ start: i, end: i });
  }
  return spans;
}

export function blank(seconds: number): Motion {
  if (!Number.isFinite(seconds) || seconds <= 0) throw Error("Expected a positive duration");
  const frames = Math.max(1, Math.round(seconds * fps));
  return {
    rows: Array(frames).fill(Array(9).fill(0)),
    tips: Array(frames).fill(1),
    streaks: Array(frames).fill([]),
  };
}

function enteredLanding(frames: number, direction?: Direction) {
  const raw = direction?.tags?.landing?.trim();
  if (!raw) return;
  const sample = Math.round(Number(raw) * RATE);
  return sample >= 0 && sample < frames * hop ? sample : undefined;
}

export function wheeled(name: string) {
  return /wheels|trolley|^bicycle$|tires|skateboard/i.test(name);
}
export function firstCue(
  frames: number,
  action: Material["action"],
  direction?: Direction,
  name?: string,
) {
  if (action === "roll" && name && wheeled(name) && enteredLanding(frames, direction) !== undefined)
    return;
  const lead =
    action === "sweep"
      ? 0.6
      : ["bed", "roll", "motor", "friction", "flow", "scatter", "rub"].includes(action)
        ? 0
        : 0.08;
  return Math.round(Math.min(frames / (2 * fps), lead) * RATE);
}

export function propose(
  palette: Palette,
  picture: Motion,
  direction: Direction = {},
  seed = 1,
  reference?: ReferenceTone,
) {
  const area = direction.tags?.indicator?.trim().toLowerCase();
  const light = area ? picture.indicators?.[area] : undefined;
  picture = regionMotion(picture, direction);
  const signals = predict(picture, palette.weights);
  const { rows } = picture,
    frames = rows.length;
  const { activity, contact, percussive } = signals;
  const choices = rank(direction, palette, percussive);

  const changing = rows.some((r) => r[1] > 3);
  const peak = strongest(contact);
  const pulse = contact[peak] || 1;
  let learned: number[] | undefined,
    measured = false;
  function landmarks(action: Material["action"]) {
    if (
      !palette.contact ||
      !changing ||
      direction.tags?.timing !== "learned" ||
      direction.tags?.perspective === "flat" ||
      !["hit", "insert", "press", "return", "series", "bounce"].includes(action)
    )
      return;
    if (!measured) {
      const q = contactCurve(picture, palette.contact);
      learned = q?.map((v, i) => 0.75 * v + (0.25 * contact[i]) / pulse);
      measured = true;
    }
    return learned;
  }
  // With no recognizable words the picture can still suggest a rhythm. It
  // cannot identify a material from a rhythm. Call these guesses out separately.
  const steps = strides(picture);
  const words = positive(direction);
  const quick = /\b(run|running|sprint|sprinting|jog|rapid|fast)\b/i.test(words);
  const repeated = /\b(two|double|twice|three|triple|thrice)\b/i.exec(words)?.[0];
  const count =
    Number(direction.tags?.count) || (repeated ? (/^th|trip/i.test(repeated) ? 3 : 2) : 1);
  let cue = "direction";
  if (!choices.some((c) => c.exact || (c.matches.length && c.score > 0))) {
    const flash = rows.some((r) => r[0] > 70 && r[7] > 75);
    cue = flash
      ? "abrupt change"
      : steps
        ? "alternating strides"
        : percussive > 0.5
          ? "contact"
          : "sustained movement";
    const type = flash ? "hit" : steps ? "step" : percussive > 0.5 ? "settle" : "rub";
    const usable = (c: (typeof choices)[number]) => c.action === type && !c.opposed.length;
    let k = choices.findIndex((c) => usable(c) && palette.materials[c.index].fallback);
    if (k < 0) k = choices.findIndex(usable);
    if (k > 0) choices.unshift(...choices.splice(k, 1));
  }
  function arrange(m: Material, variant = 0, at?: number): Plan {
    const { name, action, room, body } = m;
    const layers: Layer[] = [];
    const plan: Plan = { name, action, frames, layers };
    if (m.width !== undefined) plan.width = m.width;
    if (m.weight !== undefined) plan.weight = m.weight;
    if (m.gainDb !== undefined) plan.gainDb = m.gainDb;
    let cuts = m.cuts;
    // Within the right material prefer a darker, fuller impact for more
    // mass and a brighter one for more force. Keep the other performances
    // for successive contacts and takes. No learned vocabulary is required.
    const profiles = palette.timbres;
    if (
      profiles &&
      cuts.length > 1 &&
      !m.grains &&
      !["fold", "cycle", "strokes", "drip", "bed", "roll", "motor", "friction", "sweep"].includes(
        action,
      )
    ) {
      const { weight, force } = dynamics(plan, direction);
      const affinity = (id: number) => {
        const [low, bright] = profiles[id] ?? [128, 128];
        return (weight - 0.5) * low + (force - 0.55) * bright;
      };
      cuts = cuts.toSorted((a, b) => affinity(b) - affinity(a));
    }
    // A reference refines the performance within an action. An explicit
    // subtype (one die, several dice) still has the last word.
    if (reference && cuts.length > 1 && !m.grains)
      cuts = nearest(palette, cuts, reference).map((item) => item.cut);
    if (m.prefer) {
      const intent = new Set(words.toLowerCase().match(/[a-z]+/g));
      for (const [clue, ids] of Object.entries(m.prefer))
        if (clue.split(" ").some((w) => intent.has(w)))
          cuts = cuts.toSorted((a, b) => Number(ids.includes(b)) - Number(ids.includes(a)));
    }
    const rand = seeded(seed + variant * 173);
    let used = Math.abs(variant % cuts.length);
    function add(frame: number, opts: Partial<Layer> = {}) {
      const layer = {
        cut: cuts[used++ % cuts.length],
        at: Math.round(frame * hop),
        db: 0,
        rate: (m.rate ?? 1) * (variant && action !== "scatter" ? 0.94 + 0.12 * rand() : 1),
        room,
        body,
        ...opts,
      };
      layers.push(layer);
      return layer;
    }
    function hit(frame: number, strength = 1, opts: Partial<Layer> = {}) {
      const db = decibels(strength);
      const layer = add(frame, { db, ...opts });
      if (m.layer)
        layers.push({ at: layer.at, cut: m.layer[0], rate: 0.94, db: db + m.layer[1], room });
    }
    if (!frames) return plan;
    if (action === "bed" || action === "motor" || action === "roll" || action === "friction") {
      const roll = action === "roll" && wheeled(name);
      const lowered = direction.tags?.landing?.trim().toLowerCase();
      const grounded =
        roll &&
        at === undefined &&
        (lowered === "auto" ||
          (lowered === undefined &&
            /\b(lower\w*|set\w* down|put\w* down|drop\w*|land\w*|onto (?:its |the )?(?:wheels|casters|floor|ground))\b/i.test(
              words,
            )))
          ? floorContact(picture)
          : undefined;
      const entered = enteredLanding(frames, direction);
      if (roll && at === undefined && (grounded || entered !== undefined))
        plan.landing = entered ?? grounded!.at * hop;
      if (light && at === undefined && plan.landing === undefined) {
        plan.operation = {
          start: light.start * hop,
          end: light.end * hop,
          pan: +((light.x - 0.5) * 1.44).toFixed(3),
        };
      }
      if (
        action !== "bed" &&
        !changing &&
        at === undefined &&
        plan.landing === undefined &&
        !plan.operation &&
        !m.heat
      )
        return plan;
      const start = at ?? plan.landing ?? plan.operation?.start ?? 0;
      const termination = Math.round(Number(direction.tags?.until) * RATE);
      const end =
        termination > start && termination <= frames * hop
          ? termination
          : (plan.operation?.end ?? frames * hop);
      if (plan.operation) plan.operation.end = end;
      const follow = action !== "bed" && changing && at === undefined && !plan.operation && !m.heat;
      if (follow) {
        // A soft knee keeps idle fabric quiet. Let broad motion carry
        // the wheels across brief pauses in optical activity.
        let rotation = 0;
        plan.activity = activity.map((v, i) => {
          if (grounded) return +grounded.level[i].toFixed(3);
          if (action === "motor") {
            // A powered tool keeps spinning between pushes. Let it
            // coast down rather than imitating every little hand movement.
            rotation = Math.max(rotation * 0.91, Math.sqrt(v));
            return +rotation.toFixed(3);
          }
          const drive = roll
            ? (0.58 * v + 0.42 * signals.short[i]) ** 1.65
            : action === "roll"
              ? v
              : 0.37 * v + 0.63 * signals.short[i];
          return +bound((drive - 0.095) / 0.905).toFixed(3);
        });
      }
      const layer = add(start / hop, {
        anchor: "start",
        sustain: Math.max(1, end - start),
        follow,
        texture: {
          seed: seed + variant * 173,
          variation:
            action === "roll" ? 0.44 : action === "friction" ? 0.24 : action === "motor" ? 0.12 : 0,
        },
      });
      if (m.heat) {
        const powered = layer.sustain!;
        layer.heat = {
          mode: "water",
          params: m.heat,
          powered,
          rise: !!plan.operation || /\b(start\w*|switch\w*|heat\w*|bring\w*)\b/i.test(words),
        };
        // A switch can cut the power instantly. Water retains heat.
        if (plan.operation && !(termination > start))
          layer.sustain =
            powered +
            Math.max(0, Math.min(Math.round(powered * 0.5), RATE * 14, frames * hop - end));
      }
      const drive =
        direction.tags?.drive?.trim().toLowerCase() ??
        (/\b(fan|dryer|blower)\b/i.test(words) && name === "Ventilation"
          ? "fan"
          : name === "Machine motor" &&
              /\b(roller\w*|laminat\w*|printer|paper|feed\w*)\b/i.test(words)
            ? "roller"
            : name === "Machine motor" && /\b(washing|laundry|washer|drum)\b/i.test(words)
              ? "drum"
              : "");
      const params = palette.scene?.drives?.[drive];
      if (Array.isArray(params) && !m.heat) {
        layer.drive = {
          params,
          start: start > 0 || /\b(start\w*|switch\w*|turn\w* on)\b/i.test(words),
        };
        layer.follow = false;
        if (name === "Ventilation") plan.gainDb = -1;
      }
      // Spend the longer library on audible variation. A short shot
      // only loads the first recording. Longer beds can switch sources
      // as a continuous crossfade, without a new attack.
      if (
        action === "bed" &&
        cuts.length > 1 &&
        layer.sustain! * layer.rate > palette.cuts[layer.cut][1] - 0.62 * RATE
      )
        layer.texture!.pool = cuts.slice(used - 1).concat(cuts.slice(0, used - 1));
      if (action === "friction" && palette.scene?.details[name]) {
        layer.texture!.pool = cuts;
        layer.texture!.brush = true;
      }
      if (roll && layer.texture && name === "Caster wheels") {
        layer.texture.brush = true;
        layer.rate *= plan.landing !== undefined ? 1.55 : 1.14;
      }
      return plan;
    }
    if (action === "sweep") {
      if (changing || at !== undefined)
        add(at !== undefined ? at / hop : strongest(signals.short), { anchor: "peak" });
      return plan;
    }
    if (!changing && at === undefined) return plan;
    if (!changing && at !== undefined) {
      const length = frames * hop - at;
      if (action === "scatter" && length > 0) {
        const [density, decay, vessel] = m.grains ?? [88, 0.004, 1090];
        add(at / hop, {
          anchor: "start",
          grains: { cuts, density, decay, vessel, seed: seed + variant * 173 },
        });
        if (m.layer) add(at / hop, { cut: m.layer[0], db: m.layer[1], sustain: length });
        return plan;
      }
      if ((action === "flow" || action === "rub") && length > 0) {
        add(at / hop, { sustain: length });
        return plan;
      }
      // A count in the direction is useful even without picture evidence.
      // Keep the first cue exact and spread the others across available time.
      const repeats = Number.isFinite(count) ? Math.max(1, Math.min(Math.round(count), frames)) : 1;
      const space = Math.max(0, frames - at / hop);
      const interval = Math.min(
        space / repeats,
        fps * (quick ? 0.22 : action === "step" ? 0.49 : 0.36),
      );
      for (let i = 0; i < repeats; i++)
        hit(at / hop + i * interval, action === "bounce" ? 0.78 ** i : 1, {
          inferred: i > 0 || undefined,
          ...(i ? { rate: (m.rate ?? 1) * (0.968 + 0.064 * rand()) } : {}),
          anchor: action === "step" ? "load" : undefined,
        });
      return plan;
    }
    if (action === "burst") {
      // One excerpt can include the squeeze, the jet and the release.
      // A cue supplied by the author can override the visual estimate.
      const marks = deposits(picture);
      const specified = Number(direction.tags?.count);
      const wanted = specified > 0 ? specified : marks.length || 1;
      const visible =
        marks.length && marks.length >= wanted
          ? marks.slice(0, wanted)
          : peaks(contact, pulse * 0.2, Math.round(fps * 0.32))
              .sort((a, b) => contact[b] - contact[a])
              .slice(0, wanted)
              .sort((a, b) => a - b);
      for (const frame of visible.length ? visible : [peak]) hit(frame, 1, { anchor: "peak" });
    } else if (action === "shut") {
      const cycle = closing(picture, signals);
      const panel = m.edges ? Math.round(cycle.panel - 1.5) : cycle.panel;
      hit(Math.max(0, panel));
      if (m.friction) {
        plan.activity = signals.short;
        const [cut, db] = m.friction;
        for (const t of strokes(picture).filter((t) => t <= panel)) {
          add(t, { cut, db, anchor: "peak", rate: 0.49 + 0.12 * rand(), follow: true });
        }
      }
      if (m.edges && cycle.grip !== undefined) add(cycle.grip, { cut: m.edges[0], db: -12 });
      if (m.edges && cycle.release !== undefined) add(cycle.release, { cut: m.edges[1], db: -8 });
    } else if (action === "release" || action === "press" || action === "return") {
      // A spring's return can be a separate, quieter sound. Only look for
      // one nearby reversal instead of treating the whole gesture as clicks.
      const t = action === "return" ? peak : press(picture, signals, action === "release");
      hit(t);
      if (action !== "release") {
        const detail = rows.map((r) => r[1]);
        const next = peaks(detail, Math.max(2, 0.26 * detail[t]), 3).find(
          (k) => k >= t + 4 && k <= t + 9,
        );
        if (next !== undefined) hit(next, 0.66, { rate: (m.rate ?? 1) * 0.9 });
      }
    } else if (action === "drip") {
      // Individual drops are often below the picture resolution. A change
      // of pressure modulates an inferred, irregular shower of droplets.
      if (m.friction)
        add(0, {
          cut: m.friction[0],
          db: m.friction[1],
          sustain: frames * hop,
          anchor: "start",
          rate: 0.61,
        });
      let prev = -1;
      for (let j = 2 * rand(); j < frames; ) {
        const level = activity[Math.floor(j)];
        const next = Math.floor(rand() * cuts.length);
        prev = next === prev ? (next + 1) % cuts.length : next;
        add(j, {
          cut: cuts[prev],
          rate: (0.83 + rand() * 0.35) * (m.rate ?? 1),
          db: decibels((0.52 + 0.48 * level) * (0.3 + 0.7 * rand())),
          inferred: true,
        });
        j += ((0.19 + rand() * 0.39) * fps) / (0.86 + 0.75 * level);
      }
    } else if (action === "insert") {
      // A short snap between two large motions (reach and withdraw). If
      // the second excursion isn't visible, keep the strongest contact.
      const reach = peaks(signals.short, 0.68, Math.round(0.6 * fps));
      const inside = peaks(contact, 0.6 * pulse, 5).filter(
        (k) => k > reach[0] + 5 && k < reach.at(-1)! - 5,
      );
      const seat = inside.sort((a, b) => contact[b] - contact[a])[0];
      hit(seat ?? peak);
    } else if (action === "settle" || action === "hit") {
      const signal = action === "hit" ? contact : landing(picture, signals);
      if (count > 1) {
        const events = peaks(signal, 0.17 * pulse, Math.round((quick ? 0.21 : 0.52) * fps))
          .sort((a, b) => signal[b] - signal[a])
          .slice(0, count)
          .sort((a, b) => a - b);
        for (const t of events)
          hit(t, 0.65 + 0.35 * bound(signal[t] / pulse), {
            rate: (m.rate ?? 1) * (0.96 + 0.08 * rand()),
          });
      } else hit(strongest(signal));
    } else if (action === "series" || action === "bounce" || action === "step") {
      const walking = action === "step",
        bouncing = action === "bounce";
      if (walking && !steps) {
        for (const { frame, inferred, intensity } of passing(picture, signals, quick))
          hit(frame, intensity, {
            inferred,
            anchor: "load",
            pressure: quick ? 0.26 : 0.44,
            rate: (m.rate ?? 1) * (0.968 + 0.064 * rand()),
          });
      } else if (walking && steps) {
        for (const { frame, inferred } of steps)
          hit(frame, inferred ? 0.71 : 1, {
            inferred,
            pressure: inferred ? 0.38 : 0.43,
            anchor: "load",
          });
      } else {
        const curve = at === undefined ? landmarks(action) : undefined;
        const evidence = curve ?? contact,
          top = curve ? strongest(curve) : peak;
        const level = evidence[top] || 1;
        const events = peaks(
          evidence,
          level * (bouncing ? 0.47 : curve ? 0.53 : 0.69),
          bouncing ? 6 : 4,
        );
        const centers = events.length ? events : [top];
        for (const [k, i] of centers.entries()) {
          const strength = bound((evidence[i] / level) ** 1.4) * (0.78 + 0.22 * rand());
          const rate = (m.rate ?? 1) * (0.962 + 0.076 * rand());
          hit(i, bouncing ? strength * 0.84 ** k : strength, {
            rate,
          });
        }
      }
    } else if (action === "scatter") {
      const [density, decay, vessel] = m.grains ?? [88, 0.004, 1090];
      plan.activity = granular(picture, signals);
      add(0, {
        anchor: "start",
        grains: { cuts, density, decay, vessel, seed: seed + variant * 173 },
      });
      if (m.layer) add(0, { cut: m.layer[0], db: m.layer[1], sustain: frames * hop, follow: true });
    } else if (action === "cycle") {
      plan.activity = activity;
      for (const stroke of cycles(picture))
        add(stroke.at, {
          db: decibels(0.42 + 0.55 * stroke.strength),
          rate: (m.rate ?? 1) * (0.9 + 0.2 * rand()),
          pressure: 0.16,
        });
      if (m.layer) add(0, { cut: m.layer[0], db: m.layer[1], sustain: frames * hop, follow: true });
    } else if (action === "flow") {
      const liquid = stream(picture, signals);
      const span =
        liquid ?? spans(activity, 0.36, 16).sort((a, b) => b.end - b.start - (a.end - a.start))[0];
      if (span) {
        const { start, end } = span;
        const stop = liquid?.stop ?? end;
        if (m.edges) {
          add(start, { cut: m.edges[0], db: 6, rate: 0.67, body: 151 });
          add(stop, { cut: m.edges[1], db: 6, rate: 0.68, body: 141 });
        }
        plan.activity = liquid?.level ?? activity.map((v) => 0.4 + 0.6 * v);
        add(start, { sustain: Math.max(4, end - start) * hop, follow: true });
      }
    } else if (action === "strokes" && frames * hop > palette.cuts[cuts[0]][1] * 2.5) {
      // Preserve the internal attacks of a scrape or shuffle. Play a
      // different gesture for each major excursion without stretching
      // one little attack into a long, periodic rattle.
      plan.activity = signals.short;
      for (const t of strokes(picture)) {
        add(t, { anchor: "peak", follow: true, rate: (m.rate ?? 1) * (0.86 + 0.27 * rand()) });
      }
    } else if (action === "fold") {
      const accents = peaks(signals.short, 0.4, fps);
      plan.activity = activity;
      const first = accents[0] ?? strongest(activity);
      add(first, { anchor: "peak", db: -5, follow: true });
      for (const i of accents.slice(1)) {
        if (i - first > fps) {
          add(i, { anchor: "peak", db: -3, follow: true });
          add(i, { db: -2, follow: true, sustain: Math.max(hop * 6, (frames - i) * hop) });
          break;
        }
      }
    } else {
      plan.activity = activity;
      for (const span of spans(activity, 0.2, 7)) {
        add(span.start, { sustain: Math.max(5, span.end - span.start + 1) * hop, follow: true });
      }
    }
    if (at === undefined && ["shut", "settle", "series", "hit"].includes(action)) {
      const arrive = arrivals(picture);
      const main = layers[0]?.at;
      for (const layer of layers) {
        if (action === "shut" && layer.at !== main) continue;
        const frame = Math.round(layer.at / hop);
        const light =
          action === "hit" &&
          count === 1 &&
          (cue === "abrupt change" || /\b(light|lamp|switch|flash|toggle|power)\b/i.test(words));
        const mark = arrive(frame, light);
        if (mark === frame) continue;
        const isFlash = light && rows[mark][0] > 70 && rows[mark][7] > 75;
        if (!isFlash) layer.stop = mark * hop;
        if (
          (isFlash && direction.tags?.timing !== "predicted") ||
          direction.tags?.timing === "stop"
        ) {
          layer.proposed = layer.at;
          layer.at = mark * hop;
        }
      }
    }
    if (at !== undefined) {
      if (!layers.length) hit(at / hop);
      const shift = at - layers[0].at;
      for (const l of layers) l.at += shift;
      if (plan.activity) {
        const a = plan.activity;
        plan.activity = a.map((_, i) => a[i - Math.round(shift / hop)] ?? 0);
      }
    }
    if (plan.activity) plan.activity = plan.activity.map((v) => +v.toFixed(3));
    return plan;
  }
  const stage = (plan: Plan, manual = false) =>
    stagePlan(plan, picture, direction, manual, manual ? undefined : landmarks(plan.action));
  return { choices, cue, percussive, arrange, stage };
}
