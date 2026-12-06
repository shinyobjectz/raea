// Exact checks of a story's footage against the story and itself (docs/story.md, "Footage"). Each finding names a shot
// (or a beat, or a clip) and says what a viewer would see go wrong. No model: the library's own facts, time and sums.
//   coverage    every beat has a shot, every shot a beat, in the telling's order; shot ids are unique
//   range       a shot's range lies inside its clip
//   shows       a shot's clip has what each event its beat shows needs on screen (`needs`)
//   surface     an effect takes hold of something its clip has
//   timing      an effect starts and stops inside its shot
//   format      every clip is at the cut's frame rate and at least its size, and of its shape
//   look        clips read as one film: one library's shoot where they can be, measured looks within tolerance
//   light       the light runs one way through the day across the telling (a flashback says so)
//   repeat      no moment of a clip is shown twice; one clip twice in a row is a jump cut
//   track       a shot with effects in its clip's world has a solve that holds them still (no timelapse, few
//               interpolated frames, small reprojection error)
//   follows     the effects grow as the value they follow rises and recede as it falls; none before it first moves
//   credits     every clip says who shot it and under what licence
import type { Finding, Level } from "../checks.ts";
import { analyze } from "../checks.ts";
import { beatsOf, resolved } from "../load.ts";
import type { Curve } from "../systems/values.ts";
import { LIGHTS, type AnyFootage, type Clip } from "./model.ts";

const f2 = (x: number) => x.toFixed(2);

/** The footage's findings. */
export function checkFootage(ft: AnyFootage, o: { seed?: number } = {}): Finding[] {
  const seed = o.seed ?? 0;
  const out: Finding[] = [];
  const add = (check: string, level: Level, about: string, says: string, fix?: string) => out.push({ check: `footage:${check}`, level, about, says, fix });
  const w = analyze(ft.story, ft.telling, seed);
  const beats = beatsOf(w);
  const world = resolved(ft.story, seed).world;
  const order = new Map(beats.map((b, i) => [b.key, i]));
  const clips = ft.clips as Record<string, Clip<string>>;

  // coverage
  let last = -1;
  const ids = new Set<string>();
  for (const s of ft.shots) {
    if (ids.has(s.id)) add("coverage", "error", s.id, `two shots are called ${s.id}`, "give each its own id");
    ids.add(s.id);
    const i = order.get(s.beat);
    if (i === undefined) { add("coverage", "error", s.id, `${s.id} tells the beat "${s.beat}", which the telling "${ft.telling}" doesn't have`, `name one of ${[...order.keys()].join(", ")}`); continue; }
    if (i < last) add("coverage", "error", s.id, `${s.id} tells ${s.beat} after a later beat: the shots leave the telling's order`, "reorder the shots, or the telling");
    last = Math.max(last, i);
  }
  for (const b of beats) if (!ft.shots.some((s) => s.beat === b.key)) add("coverage", "error", b.key, `the beat ${b.key} has no shot`, "cast a clip to it, or cut the beat from the telling");

  for (const s of ft.shots) {
    const c = clips[s.clip];
    if (!c) { add("range", "error", s.id, `${s.id} casts the clip "${s.clip}", which the library doesn't hold`); continue; }
    // range
    if (!(s.seconds > 0)) add("range", "error", s.id, `${s.id} runs ${s.seconds} s`, "give it a length above 0");
    if (s.from < 0 || s.from + s.seconds > c.seconds + 1e-6) add("range", "error", s.id, `${s.id} runs ${f2(s.from)}-${f2(s.from + s.seconds)} s of ${s.clip}, which is ${f2(c.seconds)} s long`, `start it by ${f2(Math.max(0, c.seconds - s.seconds))} s or shorten it`);
    // shows
    const beat = beats.find((b) => b.key === s.beat)?.beat;
    for (const ev of beat?.shows ?? []) for (const need of (ft.needs as Record<string, readonly string[]> | undefined)?.[ev] ?? []) {
      if (!c.has.includes(need)) add("shows", "error", s.id, `${s.beat} shows "${ev}", which needs ${need} on screen, and ${s.clip} (${c.place}) has none`, `cast a clip that has ${need}, or say what it has`);
    }
    // surface, timing
    for (const fx of s.effects ?? []) {
      if (fx.on !== "air" && !c.has.includes(fx.on)) add("surface", "error", s.id, `${s.id}'s ${fx.kind} takes hold of ${fx.on}, which ${s.clip} doesn't show`, `put it on one of ${c.has.join(", ")}`);
      const a = fx.from ?? 0, z = fx.until ?? s.seconds;
      if (a < 0 || z > s.seconds + 1e-6 || z <= a) add("timing", "error", s.id, `${s.id}'s ${fx.kind} grows ${f2(a)}-${f2(z)} s in a ${f2(s.seconds)} s shot`, "keep it inside the shot, its start before its end");
      if (!(fx.cover >= 0 && fx.cover <= 1)) add("timing", "error", s.id, `${s.id}'s ${fx.kind} covers ${fx.cover} of the frame`, "cover is 0 to 1");
    }
  }

  // format, credits
  const used = [...new Set(ft.shots.map((s) => s.clip))].filter((k) => clips[k]);
  const aspect = ft.size[0] / ft.size[1];
  for (const k of used) {
    const c = clips[k];
    if (Math.abs(c.fps - ft.fps) > 0.05 && Math.abs(c.fps * 1000 / 1001 - ft.fps) > 0.05 && Math.abs(c.fps - ft.fps * 1000 / 1001) > 0.05)
      add("format", "warn", k, `${k} runs at ${c.fps} fps in a ${ft.fps} fps cut: its motion stutters or slows`, "cast a clip at the cut's rate, or retime it on purpose");
    if (c.size[0] < ft.size[0] || c.size[1] < ft.size[1]) add("format", "warn", k, `${k} is ${c.size[0]}x${c.size[1]}, under the cut's ${ft.size[0]}x${ft.size[1]}: it is scaled up and goes soft`, "cast a larger clip");
    if (Math.abs(c.size[0] / c.size[1] - aspect) > 0.02) add("format", "warn", k, `${k} is ${f2(c.size[0] / c.size[1])}:1 in a ${f2(aspect)}:1 cut: it is cropped`, "say where to crop it, or cast one of the cut's shape");
    if (!c.source.by || !c.source.licence) add("credits", "error", k, `${k} doesn't say who shot it or under what licence`, "fill in its source's by and licence");
  }

  // look: one shoot reads as one film; across shoots, the measured looks must be close
  const shoots = new Set(used.map((k) => `${clips[k].source.library}/${clips[k].source.by}/${clips[k].source.shoot ?? "?"}`));
  if (shoots.size > 1) {
    const counts = new Map<string, number>();
    for (const k of used) { const s = `${clips[k].source.library}/${clips[k].source.by}/${clips[k].source.shoot ?? "?"}`; counts.set(s, (counts.get(s) ?? 0) + 1); }
    const main = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    for (const k of used) if (`${clips[k].source.library}/${clips[k].source.by}/${clips[k].source.shoot ?? "?"}` !== main)
      add("look", "note", k, `${k} comes from another shoot (${clips[k].source.by}) than most of the cut (${main}): its lens, grade and weather may not match`, "match its look by measure (look), or cast from the main shoot");
  }
  const tol = { luma: 0.18, sat: 0.2, warmth: 0.5, ...ft.tolerance };
  const looked = used.filter((k) => clips[k].look);
  if (looked.length > 2) {
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    for (const key of ["luma", "sat", "warmth"] as const) {
      const m = med(looked.map((k) => clips[k].look![key]));
      for (const k of looked) {
        const d = clips[k].look![key] - m;
        // light that changes on purpose (a day running to dusk) shifts luma and warmth: only saturation is held hard
        const level: Level = key === "sat" ? "warn" : "note";
        if (Math.abs(d) > tol[key]) add("look", level, k, `${k}'s ${key} is ${f2(clips[k].look![key])}, ${f2(Math.abs(d))} ${d > 0 ? "over" : "under"} the cut's ${f2(m)}`, `grade it toward ${f2(m)}, or say why it differs`);
      }
    }
  }

  // light: the day runs one way
  let lastLight = -1, lastShot = "";
  for (const s of ft.shots) {
    const c = clips[s.clip]; if (!c) continue;
    const l = LIGHTS.indexOf(c.light);
    if (l < lastLight && !s.flashback) add("light", "warn", s.id, `${s.id} is in ${c.light} light after ${lastShot}'s ${LIGHTS[lastLight]}: the day runs backward`, "cast a later clip, move the shot, or mark it a flashback");
    if (!s.flashback) { lastLight = Math.max(lastLight, l); lastShot = s.id; }
  }

  // repeat
  for (let i = 0; i < ft.shots.length; i++) for (let j = i + 1; j < ft.shots.length; j++) {
    const a = ft.shots[i], b = ft.shots[j];
    if (a.clip !== b.clip) continue;
    const overlap = Math.min(a.from + a.seconds, b.from + b.seconds) - Math.max(a.from, b.from);
    if (overlap > 0.04) add("repeat", "error", b.id, `${b.id} shows ${f2(overlap)} s of ${a.clip} that ${a.id} already showed`, "cast another range or another clip");
    else if (j === i + 1) add("repeat", "warn", b.id, `${b.id} cuts from ${a.id} to the same clip: a jump cut`, "put another shot between them, or cast another clip");
  }

  // track: effects pinned to a clip's world need it held still
  for (const s of ft.shots) {
    const c = clips[s.clip];
    if (!c || !(s.effects ?? []).some((fx) => fx.on !== "air")) continue;
    if (c.move === "timelapse") { add("track", "error", s.id, `${s.id} lays effects into a timelapse: its frames are seconds apart and can't be solved`, "cast a clip shot in real time"); continue; }
    if (!c.solve) { add("track", "warn", s.id, `${s.id} lays effects into ${s.clip}, which has no solve yet: they will slide on it`, "solve its camera (raea track) and record the solve on the clip"); continue; }
    const { mode, error, frames, registered } = c.solve;
    if (mode !== "static" && frames > 0 && registered / frames < 0.6) add("track", "warn", s.id, `${s.clip}'s solve registered ${registered} of ${frames} frames: the rest are guesses and effects swim on them`, "solve a shorter range, or mask what moves out of the solve");
    if (error !== null && error > 1.5) add("track", "warn", s.id, `${s.clip}'s solve is off by ${f2(error)} px on average: effects pinned to it visibly slide`, "solve again with what moves masked out");
    if (c.move !== "static" && mode === "static") add("track", "warn", s.id, `${s.clip} is said to ${c.move}, but its solve found the camera still`, "check the clip's move, or the solve");
  }

  // follows: the effects grow as the value rises
  if (ft.follows) {
    const curve = w.resource<Record<string, Curve>>("Curves")?.[ft.follows];
    if (!curve) add("follows", "error", ft.telling, `the footage follows "${ft.follows}", which the story's curves don't have`);
    else {
      const cover = (beat: string) => Math.max(0, ...ft.shots.filter((s) => s.beat === beat).flatMap((s) => (s.effects ?? []).map((fx) => fx.cover)));
      let prev: { key: string; level: number; cover: number } | undefined;
      for (const b of beats) {
        const level = curve.levels[b.index + 1] ?? 0, cv = cover(b.key);
        if (prev) {
          const dl = level - prev.level, dc = cv - prev.cover;
          if (dl > 0 && dc < -0.05) add("follows", "warn", b.key, `${ft.follows} rises into ${b.key} (${prev.level} to ${level}), but the effects shrink (${f2(prev.cover)} to ${f2(cv)} of the frame)`, "grow them here, or let the value fall");
          if (dl < 0 && dc > 0.05) add("follows", "warn", b.key, `${ft.follows} falls into ${b.key} (${prev.level} to ${level}), but the effects grow (${f2(prev.cover)} to ${f2(cv)})`, "pull them back here, or let the value rise");
        } else if (level === 0 && cv > 0.1) add("follows", "warn", b.key, `the effects already cover ${f2(cv)} of the frame in ${b.key}, before ${ft.follows} has moved`, "start them small, or turn the value in the first beat");
        prev = { key: b.key, level, cover: cv };
      }
    }
  }
  void world;
  return out;
}
