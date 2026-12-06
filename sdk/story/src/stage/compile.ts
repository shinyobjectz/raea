// A staging compiled for the people and tools after it: the shot list a crew reads, and each agent's performance as
// motion jobs for raea motion (Kimodo): one line of words per action, the root path and heading the blocking asks for
// sampled along it, and the posture it starts and ends in, laid end to end over the whole film with no gap (a gap is
// filled with a held breath in the posture of the moment).
import type { AnyStaging, Posture } from "./model.ts";
import { Timeline } from "./timeline.ts";

const f1 = (x: number) => x.toFixed(1);

/** The shot list as a Markdown table: each shot's beat, time, size, lens, camera and move, action and reason. */
export function shotList(st: AnyStaging): string {
  const tl = new Timeline(st);
  const rows = tl.shots.map(({ shot, index, from }) => {
    const lens = shot.to?.lens && shot.to.lens !== shot.camera.lens ? `${shot.camera.lens}-${shot.to.lens} mm` : `${shot.camera.lens} mm`;
    const acts = (shot.action ?? []).filter((a) => a.does).map((a) => `${a.who}: ${a.does}`).join("; ");
    return `| ${index + 1} | ${shot.id} | ${shot.beat} | ${f1(from)}-${f1(from + shot.seconds)} | ${shot.size}${shot.pov ? " (POV)" : ""} | ${lens} | ${shot.move ?? (shot.to ? "move" : "static")} | ${acts} | ${shot.why ?? ""} |`;
  });
  return ["| # | shot | beat | seconds | size | lens | move | action | why |", "|---|---|---|---|---|---|---|---|---|", ...rows].join("\n");
}

export type PathKey = { t: number; x: number; z: number; heading: number };
export type MotionJob = { who: string; from: number; until: number; line: string; path: PathKey[]; posture: [Posture, Posture]; held: boolean };

const IDLE: Record<Posture, string> = {
  stand: "A person stands still, breathing slowly, weight shifting a little.",
  kneel: "A person kneels on one knee, still, breathing slowly.",
  crouch: "A person crouches low, still, breathing.",
  sit: "A person sits still, breathing slowly.",
  lie: "A person lies still.",
};

/** One agent's performance as motion jobs covering the whole film, each at most `most` seconds. */
export function motionJobs(st: AnyStaging, who: string, most = 8): MotionJob[] {
  const tl = new Timeline(st);
  const acts = tl.shots.flatMap(({ shot, from }) => (shot.action ?? [])
    .filter((a) => a.who === who && a.does)
    .map((a) => ({ line: a.does!, t0: from + (a.at ?? 0), t1: from + (a.until ?? shot.seconds) })));
  acts.sort((p, q) => p.t0 - q.t0);
  const spans: { line: string; t0: number; t1: number; held: boolean }[] = [];
  let t = 0;
  for (const a of acts) {
    const t0 = Math.max(a.t0, t);
    if (t0 - t > 0.05) spans.push({ line: "", t0: t, t1: t0, held: true });
    if (a.t1 > t0) spans.push({ line: a.line, t0, t1: a.t1, held: false });
    t = Math.max(t, a.t1);
  }
  if (tl.length - t > 0.05) spans.push({ line: "", t0: t, t1: tl.length, held: true });
  // split long spans
  const parts = spans.flatMap((s) => {
    const n = Math.ceil((s.t1 - s.t0) / most - 1e-6), d = (s.t1 - s.t0) / Math.max(1, n);
    return Array.from({ length: Math.max(1, n) }, (_, i) => ({ ...s, t0: s.t0 + i * d, t1: s.t0 + (i + 1) * d }));
  });
  return parts.map(({ line, t0, t1, held }) => {
    const path: PathKey[] = [];
    for (let u = t0; u < t1 - 1e-6; u += 0.5) { const a = tl.agent(who, u); path.push({ t: u - t0, x: a.at[0], z: a.at[2], heading: a.facing }); }
    const e = tl.agent(who, t1 - 1e-3); path.push({ t: t1 - t0, x: e.at[0], z: e.at[2], heading: e.facing });
    const p0 = tl.agent(who, t0).posture, p1 = tl.agent(who, t1 - 1e-3).posture;
    return { who, from: t0, until: t1, line: line || IDLE[p0], path, posture: [p0, p1], held };
  });
}
