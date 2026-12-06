// A staging as time: each shot's place in the film, and at any second where every agent stands, which way it faces,
// its posture, what its eyes are on and what it holds; where every thing is (in a hand, or moving on its own); and the
// camera's view. Story time runs with film time across a scene's cuts, so an action may carry over a cut.
import type { AnyStaging, Aim, Camera, P3, Place, Posture, Shot } from "./model.ts";
import { BODY, add, ease, lerp3, sub, vfov, type View } from "./space.ts";

export type ShotTime = { shot: Shot<string, string, string>; index: number; from: number; to: number };

/** Every shot's start and end, in seconds from the film's start. */
export function shotTimes(st: AnyStaging): ShotTime[] {
  let from = 0;
  return st.shots.map((shot, index) => { const t = { shot, index, from, to: from + shot.seconds }; from = t.to; return t; });
}
export const lengthOf = (st: AnyStaging) => st.shots.reduce((n, s) => n + s.seconds, 0);

type Move = { t0: number; t1: number; from: P3; to: P3 };
type Turn = { t0: number; t1: number; from: number; to: number };
type Step<T> = { t: number; v: T };
type Track = { moves: Move[]; turns: Turn[]; postures: { t0: number; t1: number; from: Posture; to: Posture }[]; looks: Step<Aim<string, string, string> | null>[]; holds: Step<string | null>[]; visible: Step<boolean>[] };

/** An agent's body as a made performance has it at second t (a motion clip read back): where it stands, which way it
 *  faces, its eyes and hands. Given to a Timeline, it replaces the blocking's estimate, so the checks see what was made. */
export type Performed = Record<string, (t: number) => { at: P3; facing: number; eyes: P3; hands?: P3; tall?: number }>;

export type AgentState = { at: P3; facing: number; posture: Posture; tall: number; eyes: P3; hands: P3; look: P3 | null; holds: string | null };
export type ThingState = { at: P3; visible: boolean; heldBy: string | null };

const deg = (d: number) => (d * Math.PI) / 180;
/** a heading's forward on the ground: 0 faces +z */
export const forward = (h: number): P3 => [Math.sin(h), 0, Math.cos(h)];
const headingTo = (from: P3, to: P3) => Math.atan2(to[0] - from[0], to[2] - from[2]);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The staging run as a timeline: built once, asked at any second. */
export class Timeline {
  readonly shots: ShotTime[];
  readonly length: number;
  private agents = new Map<string, Track>();
  private things = new Map<string, Track>();
  constructor(readonly st: AnyStaging, readonly performed: Performed = {}) {
    this.shots = shotTimes(st);
    this.length = lengthOf(st);
    const fresh = (): Track => ({ moves: [], turns: [], postures: [], looks: [], holds: [], visible: [] });
    for (const a of Object.keys(st.cast)) this.agents.set(a, fresh());
    for (const [h, th] of Object.entries(st.things ?? {})) { const tr = fresh(); tr.visible.push({ t: -1, v: th.visible ?? true }); this.things.set(h, tr); }
    const acts = this.shots.flatMap(({ shot, from }) => (shot.action ?? []).map((a) => ({ a, t0: from + (a.at ?? 0), t1: from + (a.until ?? (a.to || a.posture || a.face !== undefined ? shot.seconds : a.at ?? 0)) })));
    acts.sort((p, q) => p.t0 - q.t0);
    // agents first: a thing's place can depend on the hand holding it, never the other way round
    for (const pass of ["agents", "things"] as const) {
      if (pass === "things") for (const [who, tr] of this.agents) tr.holds.forEach((h, i) => {
        const was = i > 0 ? tr.holds[i - 1].v : null;
        if (was && was !== h.v) { const at = this.body(who, h.t - 1e-4).hands; this.things.get(was)?.moves.push({ t0: h.t, t1: h.t, from: at, to: at }); }
      });
      for (const { a, t0, t1 } of acts) {
      const isAgent = this.agents.has(a.who);
      if ((pass === "agents") !== isAgent) continue;
      const tr = (isAgent ? this.agents : this.things).get(a.who);
      if (!tr) throw new Error(`a shot's action names ${a.who}, which the staging neither casts nor lists as a thing`);
      if (a.to !== undefined) {
        const from = isAgent ? this.body(a.who, t0).at : this.thing(a.who, t0).at;
        const to = this.place(a.to, isAgent ? from[1] : undefined);
        tr.moves.push({ t0, t1, from, to });
        if (isAgent) { const h0 = this.body(a.who, t0).facing; tr.turns.push({ t0, t1: Math.min(t1, t0 + 0.5), from: h0, to: headingTo(from, to) }); }
      }
      if (a.face !== undefined && isAgent) {
        const s = this.body(a.who, a.to !== undefined ? t1 : t0);
        const to = typeof a.face === "number" ? deg(a.face) : headingTo(s.at, this.aim(a.face, t0));
        const start = a.to !== undefined ? t1 - 0.4 : t0;
        tr.turns.push({ t0: start, t1: Math.max(start + 0.4, a.to !== undefined ? t1 : Math.min(t1, t0 + 0.8)), from: s.facing, to });
      }
      if (a.posture && isAgent) tr.postures.push({ t0, t1: Math.max(t1, t0 + 0.6), from: this.body(a.who, t0).posture, to: a.posture });
      if (a.look !== undefined) tr.looks.push({ t: t0, v: a.look });
      if (a.holds !== undefined) { tr.holds.push({ t: t1, v: a.holds }); }
      if (a.visible !== undefined) tr.visible.push({ t: t0, v: a.visible });
      tr.moves.sort((p, q) => p.t0 - q.t0);
    }
    }
  }

  /** a place as a point: a mark, a ground point (at height y, else 0) or a point in space */
  place(p: Place<string>, y = 0): P3 {
    if (typeof p === "string") { const m = (this.st.marks as Record<string, readonly number[]>)[p]; if (!m) throw new Error(`no mark ${p}`); return m.length === 3 ? (m as unknown as P3) : [m[0], y, m[1]]; }
    return p.length === 3 ? p : [p[0], y, p[1]];
  }
  /** an aim as a point: an agent's eyes, a thing's middle, or a place */
  aim(a: Aim<string, string, string>, t: number): P3 {
    if (typeof a === "string" && this.agents.has(a)) return this.body(a, t).eyes;
    if (typeof a === "string" && this.things.has(a)) return this.thing(a, t).at;
    return this.place(a as Place<string>);
  }
  isAgent = (k: string) => this.agents.has(k);
  isThing = (k: string) => this.things.has(k);
  /** the last step at or before t */
  private step<T>(s: Step<T>[], t: number, d: T): T { let v = d; for (const x of s) if (x.t <= t) v = x.v; return v; }

  /** where an agent is and what it holds, its eyes' aim included */
  agent(who: string, t: number): AgentState {
    const b = this.body(who, t), look = this.step(this.agents.get(who)!.looks, t, null);
    return { ...b, look: look === null ? null : this.aim(look, t) };
  }

  /** an agent's body alone (no aim: a thing in its hands asks for this, never for what the eyes are on) */
  body(who: string, t: number): AgentState {
    const c = (this.st.cast as Record<string, { at: Place<string>; facing?: number; height?: number; posture?: Posture }>)[who];
    const tr = this.agents.get(who)!;
    let at = this.place(c.at);
    for (const m of tr.moves) if (t >= m.t0) at = t >= m.t1 ? m.to : lerp3(m.from, m.to, ease((t - m.t0) / Math.max(1e-6, m.t1 - m.t0)));
    let facing = deg(c.facing ?? 0);
    for (const r of tr.turns) if (t >= r.t0) facing = t >= r.t1 ? r.to : r.from + wrap(r.to - r.from) * ease((t - r.t0) / Math.max(1e-6, r.t1 - r.t0));
    let posture: Posture = c.posture ?? "stand", k = BODY[posture];
    let mix = { ...k };
    for (const p of tr.postures) if (t >= p.t0) {
      posture = t >= p.t1 ? p.to : p.from;
      const u = ease((t - p.t0) / Math.max(1e-6, p.t1 - p.t0)), A = BODY[p.from], B = BODY[p.to];
      mix = t >= p.t1 ? { ...B } : { tall: A.tall + (B.tall - A.tall) * u, eyes: A.eyes + (B.eyes - A.eyes) * u, hands: A.hands + (B.hands - A.hands) * u };
    }
    const H = c.height ?? 1.7, f = forward(facing);
    const made = this.performed[who]?.(t);
    if (made) return { at: made.at, facing: made.facing, posture, tall: made.tall ?? H * mix.tall, eyes: made.eyes, hands: made.hands ?? add(made.at, [f[0] * 0.32, H * mix.hands, f[2] * 0.32]), look: null, holds: this.step(tr.holds, t, null) };
    return {
      at, facing, posture, tall: H * mix.tall,
      eyes: [at[0] + f[0] * 0.08, at[1] + H * mix.eyes, at[2] + f[2] * 0.08],
      hands: add(at, [f[0] * 0.32, H * mix.hands, f[2] * 0.32]),
      look: null,
      holds: this.step(tr.holds, t, null),
    };
  }

  thing(h: string, t: number): ThingState {
    const th = (this.st.things as Record<string, { at: Place<string>; size: number; grip?: number; reach?: number }>)[h];
    const tr = this.things.get(h)!;
    const visible = this.step(tr.visible, t, true);
    for (const [a] of this.agents) {
      const holds = this.step(this.agents.get(a)!.holds, t, null);
      if (holds === h) { const b = this.body(a, t), g = b.hands, r = th.reach ?? 0, f = forward(b.facing); return { at: [g[0] + f[0] * r, g[1] + th.size * (th.grip ?? 0), g[2] + f[2] * r], visible, heldBy: a }; }
    }
    let at = this.place(th.at, th.size / 2);
    for (const m of tr.moves) if (t >= m.t0) at = t >= m.t1 ? m.to : lerp3(m.from, m.to, ease((t - m.t0) / Math.max(1e-6, m.t1 - m.t0)));
    return { at, visible, heldBy: null };
  }

  /** the shot playing at second t */
  shotAt(t: number): ShotTime {
    return this.shots.find((s) => t >= s.from && t < s.to) ?? this.shots[this.shots.length - 1];
  }

  /** the camera's view at second t: the shot's camera eased toward its `to` over the shot */
  view(t: number): View & { shot: ShotTime; lens: number } {
    const s = this.shotAt(t), sh = s.shot, u = ease((t - s.from) / Math.max(1e-6, sh.seconds));
    const end: Camera<string, string, string> = { ...sh.camera, ...(sh.to ?? {}) } as Camera<string, string, string>;
    const eye = (c: Camera<string, string, string>) => ("from" in (c.at as object) ? add(this.aim((c.at as { from: Aim<string, string, string> }).from, t), (c.at as { offset: P3 }).offset) : (c.at as P3));
    const look = (c: Camera<string, string, string>) => (typeof c.look === "object" && !Array.isArray(c.look) ? add(this.aim((c.look as { at: Aim<string, string, string> }).at, t), (c.look as { offset: P3 }).offset) : this.aim(c.look as Aim<string, string, string>, t));
    const lens = sh.camera.lens + ((end.lens ?? sh.camera.lens) - sh.camera.lens) * u;
    const aspect = this.st.aspect ?? 16 / 9;
    const lk = lerp3(look(sh.camera), look(end), u);
    if (sh.arc) {
      // round the look point: the start's bearing swung by arc degrees, distance and height eased to the end's
      const r0 = sub(eye(sh.camera), look(sh.camera)), r1 = sh.to?.at ? sub(eye(end), look(end)) : r0;
      const d0 = Math.hypot(r0[0], r0[2]), d1 = Math.hypot(r1[0], r1[2]), d = d0 + (d1 - d0) * u, y = r0[1] + (r1[1] - r0[1]) * u;
      const a = Math.atan2(r0[0], r0[2]) + (sh.arc * Math.PI / 180) * u;
      return { eye: [lk[0] + Math.sin(a) * d, lk[1] + y, lk[2] + Math.cos(a) * d], look: lk, fov: vfov(lens, aspect), aspect, shot: s, lens };
    }
    return { eye: lerp3(eye(sh.camera), eye(end), u), look: lk, fov: vfov(lens, aspect), aspect, shot: s, lens };
  }
}
