// Exact checks of a staging against its story (docs/story.md, "Staging"). Each finding names a shot (or a beat) and
// says what a viewer would see go wrong, the way checks.ts does for the story itself: no model, only optics and time.
//   coverage    every beat has a shot, every shot a beat, in the telling's order
//   length      no shot runs past the staging's limit (a generator's clip)
//   shows       each event a beat shows is on screen in one of its shots (its doer, or the thing standing for it)
//   knowledge   a fact a beat hides is never legible in its frames; a fact it reveals is, in at least one
//   subject     the subject stays in frame, unhidden by the set or a prop in front; no camera inside a solid
//   edge        a figure's eyes don't ride the frame's edge for most of a shot
//   face        a close shot (MCU and closer) sees the face, not the back of the head, for most of it
//   size        the shot reads as the size it says (how many frame-heights the figure is)
//   line        across a cut in one scene, the subject looks the same way on screen (the 180-degree rule)
//   direction   a walk that carries over a cut keeps its screen direction
//   jump        two shots of one subject in a row differ by 30 degrees or two sizes (else it's a jump cut)
//   pov         a POV shot is from the agent's eyes, looking where they look
//   speed       a walk or run fits its seconds; a take is in reach
//   frozen      a subject on screen has something to do (a body with no action for long reads as a statue)
//   move        a camera move has a motive: the subject moves, or the beat turns
//   scale       a thing someone holds is in proportion to them (over a quarter of their height it reads as a load)
import type { Finding, Level } from "../checks.ts";
import { analyze } from "../checks.ts";
import { beatsOf, resolved } from "../load.ts";
import type { AnyStaging, P3 } from "./model.ts";
import { angleDeg, blocks, dot, fills, inFrame, inside, len, project, rightOf, sizeOf, sizeStep, sub, type View } from "./space.ts";
import { Timeline, type Performed, type ShotTime } from "./timeline.ts";

const SAMPLE = 1 / 8;
const times = (s: ShotTime) => { const out: number[] = []; for (let t = s.from; t < s.to - 1e-6; t += SAMPLE) out.push(t); out.push(s.to - 1e-3); return out; };
const f1 = (x: number) => x.toFixed(1);

/** The staging's findings. With `performed` (each agent's made motion, read back), the optics are checked on what was
 *  made rather than on the blocking's estimate: run it before the motion exists, and again after. */
export function checkStaging(st: AnyStaging, o: { seed?: number; performed?: Performed } = {}): Finding[] {
  const seed = o.seed ?? 0;
  const out: Finding[] = [];
  const add = (check: string, level: Level, about: string, says: string, fix?: string) => out.push({ check: `shot:${check}`, level, about, says, fix });
  const tl = new Timeline(st, o.performed);
  const w = analyze(st.story, st.telling, seed);
  const beats = beatsOf(w);
  const world = resolved(st.story, seed).world;
  const order = new Map(beats.map((b, i) => [b.key, i]));
  const things = (st.things ?? {}) as Record<string, { size: number; reveals?: string; legible?: number; faces?: number }>;
  /** whether a thing's fact faces the camera: within 60 degrees of the way it's shown, and out of anyone's hands */
  const facing = (h: string, v: View, t: number) => {
    const th = things[h], s = tl.thing(h, t);
    if (th.faces === undefined) return true;
    if (s.heldBy) return false;
    const head = (th.faces * Math.PI) / 180;
    return angleDeg([Math.sin(head), 0, Math.cos(head)], sub(v.eye, s.at)) <= 60;
  };

  // coverage
  let last = -1;
  for (const { shot } of tl.shots) {
    const i = order.get(shot.beat);
    if (i === undefined) { add("coverage", "error", shot.id, `${shot.id} tells the beat "${shot.beat}", which the telling "${st.telling}" doesn't have`, `name one of ${[...order.keys()].join(", ")}`); continue; }
    if (i < last) add("coverage", "error", shot.id, `${shot.id} tells ${shot.beat} after a later beat: the shots leave the telling's order`, "reorder the shots, or the telling");
    last = Math.max(last, i);
  }
  for (const b of beats) if (!tl.shots.some((s) => s.shot.beat === b.key)) add("coverage", "error", b.key, `the beat ${b.key} has no shot`, "give it a shot, or cut the beat from the telling");
  const ids = new Set<string>();
  for (const { shot } of tl.shots) { if (ids.has(shot.id)) add("coverage", "error", shot.id, `two shots are called ${shot.id}`, "give each its own id"); ids.add(shot.id); }

  // scale: a held thing against its holder. Over a quarter of their standing height (a 0.7 m lantern on a 1.7 m woman)
  // it dominates every frame it shares with them; a thing meant that big says so with `big`.
  for (const { shot } of tl.shots) for (const a of shot.action ?? []) {
    if (!a.holds) continue;
    const th = things[a.holds], tall = (st.cast[a.who as keyof typeof st.cast] as { height?: number } | undefined)?.height ?? 1.7;
    if (!th || th.big || th.size <= tall * 0.25 || out.some((f) => f.check === "shot:scale" && f.says.includes(`"${a.holds}"`))) continue;
    add("scale", "warn", shot.id, `${a.who} holds "${a.holds}" at ${th.size} m tall, ${Math.round((th.size / tall) * 100)}% of their ${tall} m: it reads as a load, not a thing in the hands`, `make it ${f1(tall * 0.25)} m or less, or mark it big: true if it is meant to dwarf them`);
  }

  // per-shot optics
  const subjectOf = (s: ShotTime): string | undefined => {
    if (s.shot.subject) return s.shot.subject;
    const b = beats.find((x) => x.key === s.shot.beat);
    return b?.beat.shows.map((e) => world[e]?.who as string).find((a) => a && tl.isAgent(a));
  };
  const pointOf = (k: string, t: number): { p: P3; size: number; visible: boolean } =>
    tl.isAgent(k) ? { p: tl.agent(k, t).eyes, size: tl.agent(k, t).tall, visible: true } : { p: tl.thing(k, t).at, size: things[k]?.size ?? 0.3, visible: tl.thing(k, t).visible };
  /** a thing between the camera and a point (a prop held up in front of a face): within half its size of the line, as drawn */
  const propIn = (eye: P3, p: P3, k: string, t: number) => Object.entries(things).some(([h, th]) => {
    if (h === k || !tl.thing(h, t).visible) return false;
    const c = tl.thing(h, t).at, d = sub(p, eye), L = len(d), u = dot(sub(c, eye), d) / (L * L);
    if (u <= 0.02 || u >= 0.98) return false;
    const near: P3 = [eye[0] + d[0] * u - c[0], eye[1] + d[1] * u - c[1], eye[2] + d[2] * u - c[2]];
    return len(near) < th.size / 2;
  });
  /** a body between the camera and a point: the line passes within 0.22 m of the segment from its feet to its eyes */
  const bodyIn = (eye: P3, p: P3, k: string, t: number) => Object.keys(st.cast).some((a) => {
    if (a === k) return false;
    const b = tl.agent(a, t), A = b.at, B = b.eyes;
    for (let i = 1; i < 20; i++) {
      const u = i / 20, q: P3 = [eye[0] + (p[0] - eye[0]) * u, eye[1] + (p[1] - eye[1]) * u, eye[2] + (p[2] - eye[2]) * u];
      const ab = sub(B, A), w = Math.max(0, Math.min(1, dot(sub(q, A), ab) / dot(ab, ab)));
      if (len(sub(q, [A[0] + ab[0] * w, A[1] + ab[1] * w, A[2] + ab[2] * w])) < 0.22) return true;
    }
    return false;
  });
  const seen = (v: View, k: string, t: number) => {
    const { p, size, visible } = pointOf(k, t);
    const q = project(v, p);
    const hidden = Object.values(st.solids ?? {}).some((box) => blocks(v.eye, p, box)) || propIn(v.eye, p, k, t) || bodyIn(v.eye, p, k, t);
    return { q, on: visible && inFrame(q) && !hidden, hidden, fill: fills(v, size, q.z), visible };
  };

  for (const s of tl.shots) {
    const { shot } = s, ts = times(s), mid = (s.from + s.to) / 2;
    if (st.limit && shot.seconds > st.limit + 1e-6) add("length", "error", shot.id, `${shot.id} runs ${f1(shot.seconds)} s, past the ${f1(st.limit)} s limit`, "split it in two, or tighten it");
    for (const box of Object.entries(st.solids ?? {})) if (ts.some((t) => inside(tl.view(t).eye, box[1]))) add("subject", "error", shot.id, `${shot.id}'s camera stands inside ${box[0]}`, "move the camera out of the set");
    const subj = subjectOf(s);
    if (subj) {
      const look = ts.map((t) => ({ t, ...seen(tl.view(t), subj, t) }));
      const off = look.filter((x) => !x.on);
      if (off.length > ts.length * 0.15 || !look[0].on || !look[look.length - 1].on) {
        const first = off[0];
        const why = first.hidden ? "hidden (by the set, a thing or a body in front)" : !first.visible ? "not there yet" : "out of frame";
        add("subject", "error", shot.id, `${shot.id}: ${subj} is ${why} at ${f1(first.t - s.from)} s (${off.length} of ${ts.length} samples)`, "re-aim the camera, or move the subject");
      }
      // edge: a figure's eyes riding the frame's edge most of the shot (in frame, badly framed: a head cut at the bottom)
      if (tl.isAgent(subj) && shot.size !== "INSERT") {
        const near = look.filter((x) => x.on).map((x) => project(tl.view(x.t), tl.agent(subj, x.t).eyes)).filter((q) => Math.abs(q.y) > 0.75 || Math.abs(q.x) > 0.85);
        if (near.length > ts.length / 2) add("edge", "warn", shot.id, `${shot.id}: ${subj}'s eyes ride the frame's edge for ${near.length} of ${ts.length} samples (${near[0].y < -0.75 ? "bottom" : near[0].y > 0.75 ? "top" : "side"})`, "re-aim so the eyes sit near a third of the frame");
      }
      // face: a close shot of a figure that mostly sees the back of the head (a close shot is for the face)
      if (tl.isAgent(subj) && ["MCU", "CU", "ECU"].includes(shot.size)) {
        const away = ts.filter((t) => { const a = tl.agent(subj, t), to = sub(tl.view(t).eye, a.eyes), f = [Math.sin(a.facing), 0, Math.cos(a.facing)] as P3; return angleDeg([to[0], 0, to[2]], f) > 90; });
        if (away.length > ts.length / 2) add("face", "warn", shot.id, `${shot.id} is a ${shot.size} but sees the back of ${subj}'s head for ${away.length} of ${ts.length} samples`, "put the camera on the side they face");
      }
      if (shot.size !== "INSERT" && tl.isAgent(subj)) {
        const v = tl.view(mid), a = tl.agent(subj, mid), q = project(v, a.eyes);
        const fill = fills(v, a.tall, q.z), got = sizeOf(fill);
        if (Math.abs(sizeStep(got) - sizeStep(shot.size)) >= 2) add("size", "warn", shot.id, `${shot.id} says ${shot.size} but frames ${subj} as ${got} (${f1(fill)} frame-heights at ${f1(q.z)} m on a ${Math.round(v.lens)} mm)`, sizeStep(shot.size) > sizeStep(got) ? "pull the camera in or lengthen the lens" : "move the camera back or widen the lens");
      }
    }
    if (shot.pov) {
      const v = tl.view(mid), a = tl.agent(shot.pov, mid);
      const d = len(sub(v.eye, a.eyes));
      if (d > 0.6) add("pov", "error", shot.id, `${shot.id} is ${shot.pov}'s view but the camera is ${f1(d)} m from their eyes`, `put the camera at ${shot.pov}'s eyes`);
      if (a.look) { const ang = angleDeg(sub(v.look, v.eye), sub(a.look, a.eyes)); if (ang > 25) add("pov", "error", shot.id, `${shot.id} is ${shot.pov}'s view but looks ${Math.round(ang)} degrees off where they look`, "aim it where their eyes are"); }
    }
    // frozen: the subject on screen with nothing to do for long
    if (subj && tl.isAgent(subj)) {
      const busy = (t: number) => tl.shots.some(({ shot: o, from }) => (o.action ?? []).some((a) => a.who === subj && t >= from + (a.at ?? 0) - 0.01 && t <= from + (a.until ?? o.seconds)));
      let still = 0, worst = 0, at = 0;
      for (const t of ts) { still = busy(t) ? 0 : still + SAMPLE; if (still > worst) { worst = still; at = t; } }
      if (worst >= 1.5) add("frozen", "warn", shot.id, `${shot.id}: ${subj} has nothing to do for ${f1(worst)} s (to ${f1(at - s.from)} s): a body with no action reads as a statue`, "give them an action (even a breath, a glance) across the shot");
    }
    // move: a camera that moves when nothing else does
    if (shot.to && subj && !["handheld"].includes(shot.move ?? "")) {
      const moved = ts.some((t, i) => i > 0 && len(sub(pointOf(subj, t).p, pointOf(subj, ts[i - 1]).p)) > 0.01);
      const b = beats.find((x) => x.key === shot.beat);
      const turns = b ? Object.values(w.get<Record<string, number>>(b.e, "Turns") ?? {}).some((d) => d !== 0) : false;
      if (!moved && !turns) add("move", "note", shot.id, `${shot.id} moves the camera while ${subj} holds still and the beat turns nothing: an unmotivated move`, "hold the frame, or move with an action");
    }
  }

  // knowledge: what each beat lets the audience read
  for (const b of beats) {
    const shots = tl.shots.filter((s) => s.shot.beat === b.key);
    const legibleIn = (fact: string) => {
      const hits: { shot: string; t: number; fill: number }[] = [];
      for (const [h, th] of Object.entries(things)) if (th.reveals === fact)
        for (const s of shots) for (const t of times(s)) {
          const v = tl.view(t), x = seen(v, h, t);
          if (x.on && x.fill >= (th.legible ?? 0.03) && facing(h, v, t)) { hits.push({ shot: s.shot.id, t: t - s.from, fill: x.fill }); break; }
        }
      return hits;
    };
    const standsFor = (fact: string) => Object.values(things).some((th) => th.reveals === fact);
    for (const f of b.beat.hides ?? []) for (const h of legibleIn(f))
      add("knowledge", "error", h.shot, `${h.shot} hides "${f}" (beat ${b.key}) yet frames what shows it legibly at ${f1(h.t)} s (${Math.round(h.fill * 100)}% of the frame's height)`, "keep it out of frame, smaller, or out of focus until the beat that reveals it");
    for (const f of b.beat.reveals ?? []) if (standsFor(f) && !legibleIn(f).length)
      add("knowledge", "error", b.key, `the beat ${b.key} reveals "${f}" but none of its shots frames what shows it legibly`, "frame it bigger: a longer lens, closer, or a held insert");
    // shows: every event's doer, or its stand-in, on screen in one of the beat's shots
    for (const e of b.beat.shows) {
      const who = world[e]?.who as string | undefined;
      const k = who && tl.isAgent(who) ? who : (st.events as Record<string, string> | undefined)?.[e];
      if (!k) continue;
      if (!shots.some((s) => times(s).some((t) => seen(tl.view(t), k, t).on))) add("shows", "error", b.key, `the beat ${b.key} shows ${e}, but ${k} is never on screen in its shots`, `frame ${k} in one of them`);
    }
  }

  // across cuts in a scene
  const sceneOf = (s: ShotTime) => beats.find((x) => x.key === s.shot.beat)?.beat.scene;
  for (let i = 1; i < tl.shots.length; i++) {
    const A = tl.shots[i - 1], B = tl.shots[i];
    if (sceneOf(A) !== sceneOf(B)) continue;
    const sa = subjectOf(A), sb = subjectOf(B);
    const ta = A.to - 1e-3, tb = B.from, va = tl.view(ta), vb = tl.view(tb);
    // the line: which way the subject looks on screen
    if (sa && sa === sb && tl.isAgent(sa) && !A.shot.crosses && !B.shot.crosses && !A.shot.pov && !B.shot.pov) {
      const side = (v: View, t: number) => {
        const a = tl.agent(sa, t), dir = a.look ? sub(a.look, a.eyes) : [Math.sin(a.facing), 0, Math.cos(a.facing)] as P3;
        const r = dot(dir, rightOf(v)) / (len(dir) || 1);
        return Math.abs(r) < 0.25 ? 0 : Math.sign(r);
      };
      const x = side(va, ta), y = side(vb, tb);
      if (x && y && x !== y) add("line", "error", B.shot.id, `${A.shot.id} to ${B.shot.id} crosses the line: ${sa} looks screen-${x > 0 ? "right" : "left"}, then screen-${y > 0 ? "right" : "left"}`, `keep ${B.shot.id}'s camera on ${A.shot.id}'s side of ${sa}'s eyeline, or cross on screen (crosses: true)`);
      // a jump cut: the same subject, nearly the same angle and size
      const ang = angleDeg(sub(va.eye, tl.agent(sa, ta).eyes), sub(vb.eye, tl.agent(sa, tb).eyes));
      if (ang < 30 && Math.abs(sizeStep(A.shot.size) - sizeStep(B.shot.size)) < 2) add("jump", "warn", B.shot.id, `${A.shot.id} to ${B.shot.id} is a jump cut: ${Math.round(ang)} degrees apart and ${A.shot.size} to ${B.shot.size}`, "move the camera 30 degrees or more, or change the size by two steps");
    }
    // direction: a walk across the cut keeps its screen direction
    for (const a of Object.keys(st.cast)) {
      const vel = (t: number) => sub(tl.agent(a, t + 0.05).at, tl.agent(a, t - 0.05).at);
      const da = vel(ta), db = vel(tb);
      if (len(da) < 0.02 || len(db) < 0.02) continue;
      const x = Math.sign(dot(da, rightOf(va))), y = Math.sign(dot(db, rightOf(vb)));
      if (x && y && x !== y) add("direction", "warn", B.shot.id, `${a} walks screen-${x > 0 ? "right" : "left"} in ${A.shot.id} and screen-${y > 0 ? "right" : "left"} in ${B.shot.id}`, "keep the camera on one side of the walk");
    }
  }

  // speed and reach
  for (const { shot, from } of tl.shots) for (const a of shot.action ?? []) {
    if (!tl.isAgent(a.who)) continue;
    const t0 = from + (a.at ?? 0), t1 = from + (a.until ?? shot.seconds);
    if (a.to !== undefined) {
      const d = len(sub(tl.agent(a.who, t1).at, tl.agent(a.who, t0).at)), v = d / Math.max(1e-6, t1 - t0);
      const top = a.gait === "run" ? 7 : 1.9;
      if (v > top) add("speed", "error", shot.id, `${a.who} must cover ${f1(d)} m in ${f1(t1 - t0)} s (${f1(v)} m/s): faster than a ${a.gait ?? "walk"}`, "give the move more time, or a shorter path");
      else if (d > 0.5 && v < 0.35) add("speed", "warn", shot.id, `${a.who} drifts ${f1(d)} m over ${f1(t1 - t0)} s (${f1(v)} m/s): slower than anyone walks`, "shorten its time, or let them stop and wait");
    }
    if (a.holds) {
      const th = tl.thing(a.holds, t0), reach = len(sub(th.at, tl.agent(a.who, t1).hands));
      if (th.heldBy === null && reach > 1.0) add("speed", "error", shot.id, `${a.who} takes ${a.holds} from ${f1(reach)} m away`, "walk them to it first");
    }
  }
  return out.sort((p, q) => ({ error: 0, warn: 1, note: 2 })[p.level] - ({ error: 0, warn: 1, note: 2 })[q.level]);
}
