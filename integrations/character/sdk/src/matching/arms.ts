// Arms kept out of the trunk in play (docs/locomotion.md, U1). Play moves a clip's arms into the body's own trunk:
// blends between clips, Froude-quickened cadence, a body built wider than the clip's (mai's forearms crossed into her
// trunk on 3% of a run's frames). Each frame's arm is cleared (clearOfTrunk), and the turn that took, at the shoulder
// about the world, spread over the frames round it (the strongest of the neighbours', faded over `spread` frames, then
// averaged twice), so an arm swings wide of the body smoothly instead of hopping off it in a frame.
import type { Vec3 } from "raea/3d";
import { B, SIDES, cross, dot, joint, len, norm, pose, qaxis, qinv, qmul, qnorm, setWorld, sub, surface, type Pose, type Quat, type Skeleton } from "raea/character";
import { qexp, qlog } from "../effects";

const DEG = Math.PI / 180;
const TRUNK = /^(hips|waist|torso|chest)$/, ARM = /^(palm|foreArm)$/;
/** the trunk's surface points binned in CELL cubes: a point's neighbours are the 27 cells round it, so an arm point
 * more than CELL from the trunk (well clear, or deeper than any arm goes) skips the search */
const CELL = 0.08;
/** how far an arm may sink into the trunk before it is pushed out (cloth and flesh give that much) */
const SKIN = 0.004;
/** the deepest an arm is taken to be in the trunk (deeper readings are points outside, beside the trunk's edge) */
const REACH = 0.05;
function cells(pts: { at: Vec3; normal: Vec3 }[]) {
  const bins = new Map<string, { at: Vec3; normal: Vec3 }[]>(), key = (a: number, b: number, c: number) => `${a},${b},${c}`;
  for (const p of pts) { const k = key(...(p.at.map((x) => Math.floor(x / CELL)) as Vec3)); (bins.get(k) ?? bins.set(k, []).get(k)!).push(p); }
  return (at: Vec3) => {
    const [i, j, k] = at.map((x) => Math.floor(x / CELL)), out: { at: Vec3; normal: Vec3 }[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) out.push(...(bins.get(key(i + a, j + b, k + c)) ?? []));
    return out;
  };
}

/**
 * The arms out of the trunk: a body built wider than the clip's has a hanging hand or a forearm across the belly in
 * it. Each arm is turned about its shoulder, the way the trunk's skin faces where it goes in deepest, by as little as
 * clears it (a few steps, 30° at most). World turns in and out; `nj` the joints the turns cover.
 */
export function clearOfTrunk(skel: Skeleton, G: Quat[], nj: number): Quat[] {
  const J = skel.joints, out = G.slice();
  const posed = () => pose(skel, { root: [0, 0, 0], turns: out.map((q, i) => (J[i].parent < 0 ? q : qmul(qinv(out[J[i].parent]), q))).slice(0, nj) });
  for (const s of SIDES) {
    const chain = [B.upperarm(s), B.lowerarm(s), B.hand(s)].map((n) => joint(skel, n));
    let turned = 0;
    for (let k = 0; k < 8; k++) {
      const w = posed(), near = cells(surface(skel, w, TRUNK)), arm = surface(skel, w, ARM, s);
      let deep = 0, at: Vec3 | undefined, n: Vec3 | undefined;
      for (const a of arm) {
        let best = Infinity, d = 0, nn: Vec3 = [0, 0, 0];
        for (const x of near(a.at)) { const v = sub(a.at, x.at), dd = dot(v, v); if (dd < best) { best = dd; d = -dot(v, x.normal); nn = x.normal; } }
        // (a point truly in is no further from the skin than it is deep: a far nearest point is the trunk's other side)
        if (d > deep && best < REACH * REACH) { deep = d; at = a.at; n = nn; }
      }
      if (deep < (turned ? 0.004 : SKIN) || !at || !n) break;
      const sh = w.pos[chain[0]], arm0 = sub(at, sh), axis = cross(arm0, n);
      if (len(axis) < 1e-6) break;
      const step = Math.min(30 * DEG - turned, (deep + 0.004) / Math.max(0.1, len(arm0)));
      if (step <= 0) break;
      const q = qaxis(norm(axis), step);
      for (const i of chain) out[i] = qmul(q, out[i]);
      turned += step;
    }
  }
  return out;
}

export function clearArms(skel: Skeleton, poses: Pose[], spread = 3): Pose[] {
  const n = poses.length;
  if (!n) return poses;
  const W = poses.map((p) => pose(skel, p));
  const sides = SIDES.map((s) => joint(skel, B.upperarm(s)));
  // each frame's correction per side: the world turn clearOfTrunk put on the upper arm
  const corr: Vec3[][] = sides.map(() => []);
  for (let f = 0; f < n; f++) {
    const nj = poses[f].turns.length, G = clearOfTrunk(skel, W[f].rot.slice(0, nj), nj);
    sides.forEach((u, k) => corr[k].push(qlog(qnorm(qmul(G[u], qinv(W[f].rot[u]))))));
  }
  const mag = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
  const smoothed = corr.map((c) => {
    if (!c.some((v) => mag(v) > 1e-5)) return null;
    const held = c.map((_, t) => {
      let best: Vec3 = [0, 0, 0], bm = 0;
      for (let k = -spread; k <= spread; k++) {
        const v = c[t + k];
        if (!v) continue;
        const w = 1 - Math.abs(k) / (spread + 1), m = mag(v) * w;
        if (m > bm) { bm = m; best = [v[0] * w, v[1] * w, v[2] * w]; }
      }
      return best;
    });
    for (let pass = 0; pass < 2; pass++) { const h = held.map((v) => [...v] as Vec3); for (let t = 1; t < n - 1; t++) for (let a = 0; a < 3; a++) held[t][a] = 0.25 * h[t - 1][a] + 0.5 * h[t][a] + 0.25 * h[t + 1][a]; }
    // (never less than the frame's own: averaged, a peak came out short of clear)
    return held.map((v, t) => (mag(v) >= mag(c[t]) ? v : c[t]));
  });
  return poses.map((p, f) => {
    let q = p;
    sides.forEach((u, k) => {
      const s = smoothed[k];
      if (!s || mag(s[f]) < 1e-5) return;
      q = setWorld(skel, q, pose(skel, q), u, qmul(qexp(s[f]), pose(skel, q).rot[u]));
    });
    return q;
  });
}
