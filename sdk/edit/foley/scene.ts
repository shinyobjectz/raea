// Optional scene interpretation. The main performance stays intact. Supporting
// voices have their own cuts, envelopes, position and gain, and are ordinary
// plans that can be used alone, edited or dropped.
import type { Direction } from "../foley.ts";
import { RATE } from "../cut.ts";
import { fps, regionMotion, regionOf, type Motion } from "./motion.ts";
import { rank, positive, type Palette, type Material } from "./choice.ts";
import { propose, firstCue, wheeled, type Plan, type Part } from "./plan.ts";
import { predict, peaks, strongest, pressureCurve, movementCurve } from "./predict.ts";
import { cutTone } from "./tone.ts";
import { seeded } from "../../dice.ts";

export type LayerNote = Direction & {
  role?: string;
  gainDb?: number;
  at?: number;
  relative?: number;
  sound?: string;
};
type Options = {
  at?: number;
  textOnly?: boolean;
  seed?: number;
  layers?: LayerNote[];
  secondary?: boolean;
};
const hop = RATE / fps;
const num = (s: string | undefined, fallback = 0) =>
  s?.trim() && Number.isFinite(Number(s)) ? Number(s) : fallback;
const off = /^(?:no|none|off|false|mute|silent|0)$/i;
const clauses = /[.;,\n+]|\b(?:and then|then|while|alongside|and|with|plus|followed by)\b/i;
const sequence = /\b(?:and then|then|followed by)\b/i;
export function layerNote(text: string): LayerNote {
  const mark = /^([+-]?)(\d*\.?\d+)(?:\.\.(\d*\.?\d+))?s\s+(.+)$/i.exec(text.trim());
  const note = mark?.[4] ?? text.trim();
  const region = /^\[([^\]]+)\]\s+(.+)$/.exec(note);
  const rest = region?.[2] ?? note;
  const gain = /^([-+]?\d+(?:\.\d+)?)\s*db\s+(.+)$/i.exec(rest);
  const tags = {
    ...(region ? { region: region[1] } : {}),
    ...(mark?.[3] ? { until: mark[3] } : {}),
  };
  const timing = mark
    ? mark[1]
      ? { relative: Math.round(Number(mark[1] + mark[2]) * RATE) }
      : { at: Math.round(Number(mark[2]) * RATE) }
    : {};
  return {
    note: gain?.[2] ?? rest,
    ...timing,
    ...(region || mark?.[3] ? { tags } : {}),
    ...(gain ? { gainDb: Number(gain[1]) } : {}),
  };
}
function directions({ tags }: Direction, layers: LayerNote[] = []) {
  const more = [...layers];
  for (const [k, v] of Object.entries(tags ?? {}))
    if (/^layer(?:[. _-]?\d+)?$/i.test(k) && v.trim()) more.push(layerNote(v));
  return more;
}
export function sceneRegions(direction: Direction, layers?: LayerNote[]) {
  const phrases = (direction.note ?? "").split(clauses).map((note) => ({ note }));
  const all = [direction, ...phrases, ...directions(direction, layers)];
  return [...new Set(all.map(regionOf).filter((s): s is string => !!s))];
}

// An action that begins later in a shot should not replay movements
// that preceded it. Preserve the original frame numbers for positioning.
function during(pic: Motion, start: number, end: number): Motion {
  const within = (i: number) => i * hop >= start && i * hop < end;
  const clip = (row: number[], i: number) => (within(i) ? row : row.map(() => 0));
  return {
    rows: pic.rows.map(clip),
    streaks: pic.streaks.map(clip),
    tips: pic.tips.map((v, i) => (within(i) ? v : 1)),
    support: pic.support?.map((v, i) => (within(i) ? v : [0, 0])),
    locations: pic.locations?.map((v, i) => (within(i) ? v : [0, 0, 0])),
    impacts: pic.impacts?.map(clip),
    highlights: pic.highlights?.map((v, i) => (within(i) ? v : 0)),
  };
}

// The three bytes for an excerpt expand to eight editable band gains.
// Everything needed for a later replay lives in the plan itself.
function handlingTone(palette: Palette, focus: Plan, strength: number) {
  if (!strength) return;
  const cut = focus.layers.find((l) => !l.inferred)?.cut;
  if (cut === undefined) return;
  const amount = Math.max(0, Math.min(1, strength));
  return cutTone(palette, cut)?.map((v) => +(v * amount).toFixed(2));
}

// A secondary action can carry more matching words than the leading one.
// Keep the explicitly named subject, or a clear first phrase, in front.
export function foreground(palette: Palette, direction: Direction): Direction {
  const { note, tags } = direction;
  if (!palette.scene || !note || tags?.sound) return direction;
  const phrases = note.split(/\b(?:and then|then|while|alongside|and|plus|followed by)\b|[;\n+]/i);
  if (phrases.length < 2) return direction;
  const first = rank({ note: phrases[0] }, palette, 0.5)[0];
  if (first?.exact || first?.score >= 2.5)
    return { ...direction, tags: { ...tags, sound: first.name } };
  return direction;
}

export function composeScene(
  palette: Palette,
  picture: Motion,
  direction: Direction,
  focus: Plan,
  opts: Options = {},
): Plan {
  const { tags = {} } = direction;
  const mode = tags.scene?.trim().toLowerCase() ?? "";
  const automatic = !!palette.scene && mode !== "manual";
  const extra = directions(direction, opts.layers);
  if (
    mode === "solo" ||
    off.test(mode) ||
    !focus.frames ||
    (!automatic && !extra.length && !tags.bed)
  )
    return focus;
  const positiveWords = positive(direction),
    text = positiveWords.toLowerCase();
  const negatives = [
    ...(direction.note ?? "").matchAll(/\b(?:no|without|not|avoid|except)\s+([^,.;\n]+)/gi),
  ].map((m) => m[1]);
  for (const [k, v] of Object.entries(tags))
    if (/^(avoid|exclude|without|negative|except|not)$/i.test(k)) negatives.push(v);
  const avoid = negatives.join(" ").toLowerCase();
  const ambientOff =
    (tags.bed !== undefined && off.test(tags.bed)) ||
    /\b(?:room tone|ambien\w*|background)\b/.test(avoid);
  const parts: Part[] = [];
  const frames = focus.frames,
    length = frames * hop,
    seed = opts.seed ?? 1;
  const named = new Map(palette.materials.map((m) => [m.name.toLowerCase(), m]));
  const find = (name: string) => named.get(name.toLowerCase().trim());
  const used = new Set([focus.name]);
  const local = regionMotion(picture, direction);
  const inferred = opts.textOnly || !local.rows.some((r) => r[1] > 3);
  const signals = predict(local, palette.weights);
  const learned =
    !inferred && tags.pressure !== "motion" ? pressureCurve(local, palette.pressure) : undefined;
  const detailsDb = num(tags.detailsDb),
    bedDb = num(tags.bedDb);
  const { name, action } = focus;
  const main = focus.layers[0]?.at ?? 0;
  // Keep a gesture stable when an unrelated layer is added. Vary the
  // physical performance across objects and differently timed takes.
  function variation(source: string) {
    let value = Math.floor(seed) + Math.round(main / hop) * 17;
    for (const c of name + " " + source) value = (Math.imul(value, 31) + c.charCodeAt(0)) | 0;
    return value >>> 0;
  }
  const marks = [
    ...new Set(
      focus.layers
        .filter((l) => !l.follow && !l.grains && !l.texture && l.anchor !== "start" && l.db >= -10)
        .map((l) => l.at),
    ),
  ].sort((a, b) => a - b);
  const cues = marks.length ? marks : [main];
  const stationary = action === "bed";
  const editorial = /^(Air pass|Low whoosh|Reveal impact|Rising air)$/.test(name);
  const bodyMotion =
    action === "step" ||
    /\b(walk\w*|jogg?\w*|runner|strides?|footsteps?|hands?|sleeves?|person|jacket|coat|arms?)\b/.test(
      text,
    );
  // An explicit direction can always contribute a different action, including
  // a second instance of the same sound, even in a picture with no movement.
  function addPlan(plan: Plan, role: string, db: number) {
    if (!plan.layers.length) return;
    parts.push({ role, gainDb: +db.toFixed(2), plan });
    used.add(plan.name);
  }
  function direct(spec: LayerNote, m: Material, explicit: boolean, phase?: [number, number]) {
    if (!explicit && used.has(m.name)) return;
    const bed = m.action === "bed";
    const d = { note: spec.note ?? m.name, tags: { ...spec.tags, sound: m.name } };
    const voiceSeed = variation(m.name + " " + (spec.at ?? ""));
    const source = phase
      ? during(regionOf(d) ? regionMotion(picture, d) : local, ...phase)
      : picture;
    const e = propose(palette, source, d, voiceSeed);
    const active = regionMotion(source, d).rows.some((row) => row[1] > 3);
    const relative =
      spec.relative === undefined
        ? undefined
        : Math.max(0, main + (focus.offset ?? 0) + spec.relative);
    const at =
      spec.at ??
      relative ??
      (opts.textOnly || !active ? firstCue(frames, m.action, d, m.name) : undefined);
    const plan = e.stage(e.arrange(m, 0, at), at !== undefined);
    const clothing = /coat|sleeve|jacket|denim|linen/i.test(m.name);
    const db =
      spec.gainDb ??
      (bed
        ? bedDb - 3
        : palette.scene?.details[m.name]
          ? -12 + detailsDb
          : explicit
            ? -3
            : clothing
              ? -5 + detailsDb
              : -5);
    if (clothing && !explicit && !regionOf(d) && focus.placement && plan.placement) {
      plan.placement = {
        ...plan.placement,
        path: focus.placement.path,
        occlusion: focus.placement.occlusion,
      };
      if (learned && plan.activity) plan.activity = learned.map((v) => +v.toFixed(3));
    }
    addPlan(plan, spec.role ?? (bed ? "Environment" : clothing ? "Clothing" : "Action"), db);
    // A separate visible actor can have its own quiet gestures. Keep the
    // surrounding air common to the shot and the result flat for editing.
    const area = regionOf(d);
    if (
      automatic &&
      !opts.secondary &&
      !bed &&
      area &&
      area !== regionOf(direction) &&
      picture.regions?.[area]
    ) {
      const secondary = composeScene(
        palette,
        picture,
        {
          note: d.note,
          tags: { detailsDb: String(detailsDb), ...d.tags, bed: "none" },
        },
        plan,
        { at, textOnly: opts.textOnly, seed: voiceSeed, secondary: true },
      );
      for (const p of secondary.scene?.parts ?? [])
        parts.push({ ...p, gainDb: +(p.gainDb + db).toFixed(2) });
    }
  }
  function resolve(spec: LayerNote) {
    const match = find(spec.sound ?? spec.tags?.sound ?? spec.note ?? "");
    if (match) return match;
    const best = rank(spec, palette, signals.percussive)[0];
    if (best?.matches.length) return palette.materials[best.index];
  }
  for (const spec of extra) {
    const m = resolve(spec);
    if (m) direct(spec, m, true);
  }
  if (tags.bed && !off.test(tags.bed)) {
    const m = resolve({ note: tags.bed });
    if (m && !used.has(m.name))
      direct({ note: tags.bed, role: "Environment", gainDb: bedDb }, m, true);
  }
  // Descriptions of two actions can share a shot. Never interpret a lone
  // adjective or scene prop as a second performed action.
  if (automatic && !opts.secondary) {
    // In an ordered description, let a later movement carry the next
    // contact. Explicitly placed layers always keep their own timestamps.
    const segments = (direction.note ?? "").split(sequence);
    let prior = marks.at(-1) ?? main;
    for (const [index, segment] of segments.entries()) {
      const fragments = segment
        .split(clauses)
        .map((v) => v.trim())
        .filter(Boolean);
      for (const [j, fragment] of (segments.length > 1 || fragments.length > 1
        ? fragments
        : []
      ).entries()) {
        if (!index && !j && tags.sound) continue;
        if (/\b(no|not|without|except|avoid)\b/i.test(fragment)) continue;
        const phrase =
          " " +
          fragment
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .trim() +
          " ";
        const named = palette.materials.find(
          (m) => m.name.includes(" ") && phrase.includes(" " + m.name.toLowerCase() + " "),
        );
        const guess = rank(
          { note: fragment, tags: named ? { sound: named.name } : undefined },
          palette,
          signals.percussive,
        )[0];
        const m = palette.materials[guess.index];
        if (action === "motor" && m.name === "Sloshing" && !guess.exact) continue;
        if (focus.operation && /\b(switch\w*|click\w*|button|toggle\w*)\b/i.test(fragment))
          continue;
        const bed = m.action === "bed";
        const later = index > 0;
        const region = regionOf({ note: fragment });
        const separate = !!region && region !== regionOf(direction) && !!picture.regions?.[region];
        if ((used.has(m.name) && !later && !separate) || guess.opposed.length) continue;
        const gesture =
          /\b(?:steps?|walk\w*|footsteps?|roll\w*|turn\w*|drag\w*|creak\w*|rustl\w*|rub\w*|shak\w*|jingl\w*|bounc\w*|click\w*|clack\w*|snaps?|rings?|closes?|opens?|rip\w*|tears?|slides?|sliding|squeak\w*|knock\w*|slams?|drops?|shut\w*|pours?|splash\w*|wind|rains?|crowd|traffic|siren|whoosh\w*)\b/i;
        if (bed && ambientOff) continue;
        const sustained =
          bed || m.action === "motor" || m.action === "friction" || m.action === "flow";
        const powered =
          later &&
          sustained &&
          /\b(start\w*|whir\w*|hum\w*|run\w*|begins?|turn\w* on)\b/i.test(fragment);
        const evident =
          /\b(slosh\w*|rustl\w*|footsteps?|motor|bubbl\w*|taps?|touch(?:es|ing)?)\b/i.test(
            fragment,
          ) && guess.matches.length > 0;
        if (
          !guess.exact &&
          !(
            (gesture.test(fragment) || powered || evident) &&
            guess.score >= (bed || powered || evident ? 1 : later || separate ? 1.55 : 2.55)
          )
        )
          continue;
        if (!bed && !later && !separate && m.action === action && !guess.exact) continue;
        if (separate) direct({ note: fragment }, m, true);
        else if (later) {
          if (powered) {
            // A dial may rebound or the hand may return after the fan
            // has already started. Listen to the first group of clicks.
            const gap =
              index === 1 ? marks.findIndex((t, k) => k > 0 && t - marks[k - 1] > 0.62 * RATE) : -1;
            const at = (gap > 0 ? marks[gap - 1] : prior) + Math.round(0.045 * RATE);
            if (at < length) {
              direct({ note: fragment, at, gainDb: bed ? bedDb : -5 }, m, true);
              prior = at;
            }
            continue;
          }
          const low = prior + 0.2 * RATE;
          const high = length - (segments.length - index - 1) * 0.22 * RATE;
          const candidates = peaks(signals.contact, 0, 4).filter(
            (i) => i * hop >= low && i * hop < high && signals.short[i] > 0.18,
          );
          const next = candidates.sort((a, b) => signals.contact[b] - signals.contact[a])[0];
          const at =
            next === undefined
              ? Math.round(prior + (length - prior) / (segments.length - index + 1))
              : next * hop;
          if (at < length && at > prior) {
            direct({ note: fragment, at, gainDb: -3 }, m, true, [at, high]);
            prior = at;
          }
        } else direct({ note: fragment }, m, false);
      }
    }
  }
  const scene = () => (parts.length ? { ...focus, scene: { focusDb: 0, parts } } : focus);
  if (!automatic || editorial || (stationary && !focus.operation) || palette.scene?.details[name])
    return scene();
  if (
    !stationary &&
    !ambientOff &&
    !tags.bed &&
    !parts.some((p) => p.plan.action === "bed") &&
    (focus.layers.length || text.trim())
  ) {
    // Use a quiet neutral room in the absence of environmental clues.
    const outdoor =
      /\b(outdoor\w*|outside|pavement|concrete|street|gravel|snow|sand|lawn|grass|leaves|car|forest|woodland|beach|park|trail|bicycle|road|scooter|bike)\b/i.test(
        text + " " + name,
      );
    const place = /\b(rain|raining|drizzle|rainfall)\b/.test(text)
      ? "Rain"
      : /\b(surf|ocean|seaside)\b/.test(text)
        ? "Ocean surf"
        : /\b(crowd|restaurant|chatter)\b/.test(text)
          ? "Crowd murmur"
          : /\b(traffic|city|street)\b/.test(text)
            ? "Street"
            : /\b(woodland|forest|birds)\b/.test(text)
              ? "Forest canopy"
              : /\b(ventilation|fan|air conditioning)\b/.test(text)
                ? "Ventilation"
                : outdoor || /\bwind\b/.test(text)
                  ? "Wind in trees"
                  : "Room tone";
    const material = find(place);
    if (material && !used.has(place) && !(place === "Wind in trees" && /\bwind\b/.test(avoid)))
      direct(
        {
          note: place,
          role: "Environment",
          gainDb:
            bedDb + (place === "Room tone" ? (focus.operation ? -13 : -4) : outdoor ? -10 : -7),
        },
        material,
        false,
      );
  }
  if (!focus.layers.length) return scene();

  // Derive an independent movement envelope. Cloth pressure follows arms
  // and body travel. It never restarts the cloth on every footfall.
  const drive = !inferred
    ? movementCurve(signals)
    : signals.short.map((_, i) => {
        if (focus.layers[0]?.texture || focus.layers[0]?.sustain) return i * hop < main ? 0 : 0.7;
        let v = 0;
        for (const t of cues) v = Math.max(v, Math.exp(-0.5 * ((i - t / hop + 1.8) / 3.4) ** 2));
        return v;
      });
  const pressure = learned ?? drive;
  const tone = handlingTone(palette, focus, num(tags.handlingTone, 1));
  const texture = (source: string, role: string, db: number, rate: number, envelope = pressure) => {
    if (used.has(source) || !envelope.some((v) => v > 0.04)) return;
    const m = find(source),
      pool = m?.cuts ?? palette.scene?.details[source];
    if (!pool?.length) return;
    const key = variation(source);
    const cut = pool[key % pool.length];
    const plan: Plan = {
      frames,
      action: "friction",
      name: source,
      activity: envelope.map((v) => +Math.min(1, v).toFixed(3)),
      layers: [
        {
          cut,
          rate,
          at: 0,
          db: 0,
          anchor: "start",
          sustain: length,
          follow: true,
          texture: {
            seed: key,
            variation: 0.17,
            brush: palette.scene?.details[source] ? true : undefined,
            pool: pool.length > 1 ? [...pool] : undefined,
          },
        },
      ],
    };
    if (tone && (source === "Finger slide" || source === "Track")) plan.tone = tone;
    position(plan, 0.38);
    const strength = envelope.reduce((v, w) => Math.max(v, w), 0);
    addPlan(
      plan,
      role,
      db +
        detailsDb +
        (source === "Finger slide" ? -3 : 0) +
        10 * Math.log10(Math.min(1, strength * 1.5)),
    );
  };
  function position(plan: Plan, weight: number) {
    // Keep the mic path. A tiny hand movement beside a heavy door does
    // not inherit the door's mass or resonant body.
    const p = focus.placement;
    if (p)
      plan.placement = {
        ...p,
        weight,
        force: 0.46,
        gainDb: num(tags.gainDb),
        room: Math.min(0.22, p.room),
        width: 0,
      };
    if (focus.offset) plan.offset = focus.offset;
  }
  function touches(
    source: string,
    role: string,
    db: number,
    times: number[],
    speed = 1,
    weight = 0.27,
  ) {
    const m = find(source),
      ids = palette.scene?.details[source] ?? m?.cuts;
    if (!ids?.length || used.has(source)) return;
    const random = seeded(variation(source));
    const start = Math.floor(random() * ids.length);
    const plan: Plan = { name: source, action: "hit", frames, layers: [] };
    if (
      tone &&
      /^(Finger contact|Handle|Regrip|Strap flex|Soft catch|Ratchet return)$/.test(source)
    )
      plan.tone = tone.map((v) => v * 0.75);
    for (const [k, at] of [...new Set(times.map(Math.round))].entries()) {
      if (at < 0 || at >= length) continue;
      plan.layers.push({
        cut: ids[(start + k) % ids.length],
        at,
        rate: speed * (0.966 + 0.068 * random()),
        db: -random() * 2,
        anchor: "load",
      });
    }
    position(plan, weight);
    addPlan(plan, role, db + detailsDb);
  }
  function resonance(kind: string, role: string, db: number, events: number[], source = focus) {
    if (off.test(tags.surface ?? "") || /\b(resonan\w*|body|surface)\b/.test(avoid)) return;
    // The impacted surface can differ from the object. A dropped glass
    // on a stone floor excites the floor, not a second glass.
    const target =
      tags.surface?.trim().toLowerCase() ||
      (source === focus
        ? text.split(/\b(?:on|onto|against|across)\b/).at(-1)
        : kind.toLowerCase()) ||
      "";
    const selected = /\b(car|truck|panel|vehicle)\b/.test(target)
      ? "Panel"
      : /\b(metal|steel|brass|iron|tin)\b/.test(target)
        ? "Metal"
        : /\b(stone|granite|marble|tile|concrete|pavement)\b/.test(target)
          ? "Stone"
          : /\b(ceramic|porcelain|china|plate|pottery)\b/.test(target)
            ? "Ceramic"
            : /\b(soft|carpet|sofa|cushion|grass|snow|mud)\b/.test(target)
              ? "Soft"
              : /\b(paper|cardboard|carton|box)\b/.test(target)
                ? "Paper"
                : /\b(wood|wooden|timber|desk|table|tabletop)\b/.test(target)
                  ? "Wood"
                  : /\b(floor|ground|court)\b/.test(target)
                    ? "Floor"
                    : /\bglass\b/.test(target)
                      ? "Glass"
                      : kind;
    const params = palette.scene?.surfaces?.[selected];
    if (!params) return touches("Wood body", role, db, events, 0.88, 0.62);
    const layers = events.flatMap((at) => {
      const l = source.layers.find((l) => l.at === at && !l.follow && !l.texture && !l.grains);
      if (!l) return [];
      return [{ at: at + 72, cut: l.cut, db: l.db, rate: 1, anchor: l.anchor, resonance: params }];
    });
    const plan: Plan = { name: selected + " resonance", action: "hit", frames, layers };
    position(plan, 0.45);
    addPlan(
      plan,
      role,
      db + detailsDb + (selected === "Soft" ? -5 : selected === "Ceramic" ? 5 : 0),
    );
  }
  // Quiet preparatory and release sounds are placed at separate changes
  // in the picture. The main hit is not used as a clock for everything.
  const evidence = signals.contact;
  const pulse = evidence[strongest(evidence)] || 1;
  const reversals = peaks(evidence, 0.24 * pulse, 4);
  const activity = peaks(drive, 0.29, 5);
  const activeAt = strongest(drive) * hop;
  const key = marks.length ? main : activeAt;
  function near(before: number, after: number, reference = key) {
    const visible = reversals.filter(
      (i) =>
        i * hop > reference + before * RATE &&
        i * hop < reference + after * RATE &&
        drive[i] > 0.07,
    );
    const best = visible.sort((a, b) => evidence[b] - evidence[a])[0];
    return best === undefined ? [] : [best * hop];
  }
  const reach = near(-1.04, -0.105);
  const withdraw = near(0.115, 0.83, cues.at(-1) ?? key);
  // Moving the whole arm does not produce finger friction the whole time.
  // Fade it in around the reach and back out when the hand leaves. Cloth
  // remains free to keep moving on either side of the contact.
  const held = marks.length
    ? pressure.map((v, i) => {
        const start = reach[0] ?? key - 0.42 * RATE;
        const end = withdraw[0] ?? cues[cues.length - 1] + 0.24 * RATE;
        const outside = Math.max(0, start - i * hop, i * hop - end);
        return v * Math.exp(-0.5 * (outside / (RATE * 0.11)) ** 2);
      })
    : pressure;
  const automaticMachine =
    (action === "motor" ||
      name === "Wiper blades" ||
      name === "Ski glide" ||
      /carousel|conveyor/.test(text)) &&
    !bodyMotion &&
    !/\b(drill|tool|vacuum|blower|handheld|press\w*|start\w*|trigger|switch\w*)\b/.test(text);
  const hand =
    !automaticMachine && name !== "Ski glide" && !/\b(hands?|handling|fingers?|grip)\b/.test(avoid);
  const cloth =
    !/\b(cloth\w*|jacket|coat|fabric|sleeve\w*|rustl\w*)\b/.test(avoid) &&
    !parts.some(({ plan: p }) => /Coat|Denim|Jacket|Leather|linen/i.test(p.name));
  const mechanisms =
    /\b(latch|clasp|switch|key|pin|clippers|buckle|cutter|click|spring|press|button|plug|handset|scissors|plastic snap|shutter|ratchet|dial|lock|stapler|opener|tab|cap|cork|case|puzzle|snip|spray)\b/i.test(
      name,
    );
  const large = /\b(door|drawer|gate|panel|lid|hinge|locker|rack|blind|window|car latch)\b/i.test(
    name,
  );
  const liquid =
    /pour|water|splash|sloshing|drip|bubbl|shower|hose|trickle|jug|dispenser|ice in glass|vessel/i.test(
      name,
    );
  const paper = /crinkle|book|paper|rip|cardboard|adhesive|peel|cover|napkin|wrapper/i.test(name);
  const clothing =
    /coat|jacket|linen|fabric|leather|denim|zipper|shoe scuff|velcro|strap|cloth tear/i.test(name);
  const moving =
    action === "roll" || action === "motor" || action === "strokes" || action === "friction";
  const heated = focus.layers.find((l) => l.heat);
  if (
    focus.operation &&
    /\b(switch\w*|click\w*|button|toggle\w*)\b/.test(text) &&
    !/\b(switch\w*|click\w*)\b/.test(avoid)
  ) {
    const { start, end } = focus.operation;
    touches("Rocker switch", "Power", 2, [start, end], 1.05);
  }
  if (heated?.heat) {
    for (const mode of ["bubbles", "steam"] as const) {
      if (avoid.includes(mode)) continue;
      const plan: Plan = {
        action: "friction",
        name: mode === "steam" ? "Steam" : "Surface bubbles",
        frames,
        layers: [{ ...heated, heat: { ...heated.heat, mode } }],
      };
      position(plan, 0.24);
      addPlan(
        plan,
        mode === "steam" ? "Vapour" : "Water",
        detailsDb + (mode === "steam" ? -26 : -19),
      );
    }
    return scene();
  }
  if (focus.operation) return scene();
  if (action === "step") {
    if (cloth) texture("Coat rustle", "Clothing", -11, 0.96);
    // The heel and material give the step its weight. A faint scuff
    // leads into a subset of visible steps and never creates another beat.
    if (!/\b(scuff|brush)\b/.test(avoid)) {
      const steps = focus.layers.filter((l) => !l.inferred && l.anchor === "load").map((l) => l.at);
      touches(
        "Sole brush",
        "Scuff",
        -16,
        steps.filter((_, i) => i % 2 === 0).map((t) => t - 0.074 * RATE),
        1.08,
      );
    }
  } else if (action === "bounce" || name === "Basketball" || name === "Tennis ball") {
    // A softer low-frequency component shares the actual impact. There
    // is no inferred sneaker or extra bounce between contacts.
    resonance("Floor", "Surface", -14, marks);
    if (cloth && bodyMotion) texture("Coat rustle", "Clothing", -14, 0.82);
  } else if (large) {
    if (hand) {
      if (!focus.layers.some((l) => l.at < main)) touches("Handle", "Grip", -12, reach, 0.94);
      if (name !== "Car latch") texture("Finger slide", "Hand movement", -17, 0.84, held);
      if (withdraw.length && !focus.layers.some((l) => l.at > main))
        touches("Finger contact", "Release", -15, withdraw);
    }
    if (
      !moving &&
      name !== "Car latch" &&
      !/\b(squeak|slide|creak|friction)\b/.test(avoid) &&
      !focus.layers.some((l) => l.follow)
    )
      texture("Track", "Friction", -13, 0.81, held);
    if (action === "shut" || action === "settle")
      resonance(name === "Car latch" ? "Panel" : "Wood", "Body", -12, [main]);
    if (cloth && (bodyMotion || name === "Car latch")) texture("Sleeve", "Clothing", -14, 0.89);
  } else if (action === "roll" && wheeled(name)) {
    // No periodic ticks. Contact with a seam can be placed explicitly.
    if (
      cloth &&
      !automaticMachine &&
      (bodyMotion || /caster|chair|push|luggage/i.test(text + " " + name))
    )
      texture("Sleeve", "Clothing", -16, 0.89);
    if (hand && /chair|luggage|cart|push|pull/i.test(text + " " + name))
      texture("Finger slide", "Grip", -17, 0.79, held);
    if (/gravel|dirt|grit/.test(text) && name !== "Tires on gravel")
      texture(
        "Tires on gravel",
        "Surface",
        -10,
        0.85,
        focus.landing === undefined ? pressure : focus.activity,
      );
    const load = palette.scene?.details["Sole load"];
    const landing = focus.landing;
    if (landing !== undefined && load?.length && !/\b(impact|thud|landing)\b/.test(avoid)) {
      // A single set-down drives both the short load and the resonating
      // frame. Neither repeats as the wheels move across a smooth floor.
      const hit: Plan = {
        action: "hit",
        name: "Wheel contact",
        frames,
        layers: [{ cut: load[0], at: landing, anchor: "load", rate: 1, db: 0 }],
      };
      if (load[1] !== undefined)
        hit.layers.push({ cut: load[1], at: landing + 240, anchor: "load", rate: 1.06, db: -4 });
      position(hit, 0.74);
      addPlan(hit, "Landing", detailsDb - 1);
      const metal = /\b(metal|steel|aluminium|aluminum)\b/.test(text);
      resonance(
        metal ? "Metal" : "Floor",
        metal ? "Frame" : "Surface",
        metal ? -4 : -12,
        [landing],
        hit,
      );
      if (
        !inferred &&
        /\b(from|off) (?:a |the )?(?:desk|table|shelf|counter)\b/.test(text) &&
        !/\b(slide|scrape)\b/.test(avoid)
      ) {
        const release = near(-1.6, -0.46, landing)[0];
        if (release !== undefined)
          texture(
            "Track",
            "Slide",
            -12,
            0.89,
            drive.map((v, i) => v * Math.exp(-0.5 * ((i - release / hop) / 3.2) ** 2)),
          );
      }
    } else if (/\b(hits?|bumps?|strikes?|contacts?|meets?)\b/.test(text)) {
      const end = drive.findIndex((v, i) => i * hop > activeAt && v < 0.35);
      if (end > 0) touches("Wood body", "Contact", -9, [end * hop], 0.91, 0.64);
    }
  } else if (mechanisms || action === "insert" || action === "press" || action === "release") {
    if (hand) {
      texture("Finger slide", "Handling", -16, 0.82, held);
      touches("Finger contact", "Grip", -13, reach, 0.89);
      if (!/\b(click|return|release)\b/.test(avoid) && marks.length <= 1) {
        const spring = /press|switch|button|lock|stapler|clip|ratchet|shutter/i.test(name);
        const source = /buckle|strap/i.test(name)
          ? "Strap flex"
          : spring
            ? "Ratchet return"
            : "Regrip";
        touches(source, spring ? "Return" : "Release", -16, withdraw, 0.92);
      }
    }
    if (cloth) texture("Sleeve", "Clothing", bodyMotion ? -19 : -23, 0.87);
    if (
      (name === "Pull tab" || /soda|fizz|sparkling|carbonated/.test(text)) &&
      !/fizz|hiss|pressure/.test(avoid)
    )
      touches("Pressure release", "Gas", -7, [key + 0.018 * RATE], 0.92, 0.1);
    if (/bottle|cork|jar|cap/i.test(name) && !/bulb|socket|screwdriver|engine/.test(text))
      touches("Vessel knock", "Container", -14, [key + 0.008 * RATE], 0.8, 0.42);
  } else if (liquid || action === "flow" || action === "scatter" || action === "drip") {
    const container = /bottle|jar|glass|cup|bucket|bowl|pot|can|container|mug|jug/i.test(
      text + " " + name,
    );
    if (hand && container) texture("Finger slide", "Handling", -17, 0.85, held);
    if (container)
      touches(
        "Vessel knock",
        "Container",
        -13,
        reach.length ? reach : near(0.18, 1.12, activeAt),
        0.94,
        0.48,
      );
    if (action === "flow" && !/\bdrops?\b/.test(avoid)) {
      const tail = focus.layers.find((l) => l.sustain);
      const end = tail ? tail.at + (tail.sustain ?? 0) : activeAt;
      touches("Loose drops", "Residual drops", -12, [end - 0.12 * RATE], 1.02);
    }
    if (name === "Ice in glass") {
      if (/liquid|drink|water|cocktail|soda|sloshing/.test(text))
        texture("Sloshing", "Liquid", -13, 0.84);
      if (/tongs?|scoop|bucket|spoon/.test(text))
        touches("Small hard taps", "Utensil", -12, near(-1.9, -0.53), 1.25);
    }
  } else if (paper || clothing) {
    if (hand && (paper || !parts.some((p) => p.plan.action === "step"))) {
      texture("Finger slide", "Handling", -15, 0.82);
      touches(
        paper ? "Page edge" : "Regrip",
        "Grip",
        -13,
        reach.length ? reach : near(0.12, 0.95),
        0.98,
      );
    }
    if (cloth && !clothing) texture("Sleeve", "Clothing", -17, 1.03);
    if (action === "settle") resonance("Paper", "Surface", -14, [main]);
  } else if (action === "motor" || moving || action === "rub" || action === "cycle") {
    if (hand) texture("Finger slide", "Grip", -15, 0.83);
    if (cloth && (bodyMotion || action === "rub" || action === "cycle"))
      texture("Sleeve", "Clothing", -15, 0.89);
    if (action === "motor" && hand)
      touches("Soft catch", "Trigger", -12, near(-1, -0.085, activeAt), 1.13);
    if (action === "cycle" || /chain|ratchet|crank|gear/i.test(name))
      touches(
        "Loose fitting",
        "Mechanism",
        -16,
        activity.filter((i) => drive[i] > 0.57).map((i) => i * hop),
        1.14,
      );
  } else if (action === "hit" || action === "series" || action === "settle") {
    const human =
      /hand|pen|pencil|finger|match|knuckle|tap|pieces|key|coin|wood|palm|twig|tool|knife|clap|ceramic|cup|dice|mug|glass base|dry crunch/i.test(
        name + " " + text,
      );
    if (hand && human) texture("Finger slide", "Handling", -16, 0.89, held);
    if (cloth && (bodyMotion || human || /jump|body/i.test(name))) {
      if (/jump|body/i.test(name) || /coat|jacket|outdoor|walk/i.test(text))
        texture("Coat rustle", "Clothing", -13, 0.9);
      else texture("Sleeve", "Clothing", bodyMotion ? -18 : -22, 0.88);
    }
    const ground =
      /floor|ground|counter|desk|stone|surface|table|pavement|tile|land|drop|wall|on wood/i.test(
        name + " " + text,
      );
    if ((ground || tags.surface) && marks.length)
      resonance(/jump|body/i.test(name) ? "Floor" : "Wood", "Surface", -14, marks);
    if (hand && human) touches("Finger contact", "Release", -18, withdraw, 1.07);
    if (hand && name === "Rolling dice") touches("Loose nuts", "In the hand", -12, reach, 1.15);
  }
  // A motor and the material it moves have different acoustic signatures.
  // Keep paper, cloth and liquid free to pause during sustained rotation.
  if (action === "motor" || name === "Crank handle" || name === "Blind cord") {
    if (/\b(paper|page|printer|sheet)\b/.test(text) && !/paper/.test(avoid))
      texture("Paper shuffle", "Feed", -10, 1.06);
    if (/\b(canvas|fabric|linen|laundry|cloth)\b/.test(text) && cloth)
      texture(
        /canvas/.test(text) && find("Canvas bag") ? "Canvas bag" : "Coat rustle",
        "Fabric",
        -11,
        0.83,
      );
    if (/\b(slosh\w*|suds|wet|water)\b/.test(text) && !/water|slosh/.test(avoid))
      texture("Sloshing", "Liquid", -13, 0.9);
  }
  return scene();
}
