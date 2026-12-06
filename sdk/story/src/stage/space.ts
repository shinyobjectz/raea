// The optics a staging's checks read: a lens's field of view, a point projected into a camera's frame, how big a body
// or a thing reads there, and whether a box stands between. Exact and model-free: what a camera would see.
import { SIZES, type P3, type Posture, type Size } from "./model.ts";

export type V = [number, number, number];
export const sub = (a: P3, b: P3): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: P3, b: P3): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: P3, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: P3, b: P3): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: P3) => Math.sqrt(dot(a, a));
export const norm = (a: P3): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a: P3, b: P3, u: number): V => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
/** ease in and out (a body or a dolly starts and stops; nothing in a film moves linearly from rest) */
export const ease = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
/** the angle between two directions, in degrees */
export const angleDeg = (a: P3, b: P3) => (Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) * 180) / Math.PI;

/** A lens's vertical field of view in radians: full frame is 36 mm wide, the frame `aspect` wide over high. */
export function vfov(mm: number, aspect: number): number {
  const half = Math.atan(18 / mm);
  return 2 * Math.atan(Math.tan(half) / aspect);
}

export type View = { eye: P3; look: P3; fov: number; aspect: number };
/** A point in a view: x and y from -1 to 1 across the frame (in frame when both are), z its depth in metres. */
export function project(v: View, p: P3): { x: number; y: number; z: number } {
  const f = norm(sub(v.look, v.eye));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const d = sub(p, v.eye);
  const z = dot(d, f);
  const t = Math.tan(v.fov / 2);
  return { x: dot(d, r) / (Math.max(z, 1e-6) * t * v.aspect), y: dot(d, u) / (Math.max(z, 1e-6) * t), z };
}
export const inFrame = (q: { x: number; y: number; z: number }, margin = 1) => q.z > 0.05 && Math.abs(q.x) <= margin && Math.abs(q.y) <= margin;
/** the camera's right, to tell which way something points on screen */
export function rightOf(v: View): V { return norm(cross(norm(sub(v.look, v.eye)), [0, 1, 0])); }

/** The fraction of the frame's height an object `size` metres tall fills at depth z. */
export const fills = (v: View, size: number, z: number) => size / (2 * Math.max(z, 1e-6) * Math.tan(v.fov / 2));

/** A body's heights by posture, as fractions of its standing height: how tall it reads, and where its eyes and its
 *  hands are. */
export const BODY: Record<Posture, { tall: number; eyes: number; hands: number }> = {
  stand: { tall: 1, eyes: 0.93, hands: 0.62 },
  kneel: { tall: 0.74, eyes: 0.67, hands: 0.38 },
  crouch: { tall: 0.6, eyes: 0.54, hands: 0.3 },
  sit: { tall: 0.76, eyes: 0.69, hands: 0.4 },
  lie: { tall: 0.15, eyes: 0.1, hands: 0.08 },
};

/** The size class a figure reads as: how many frame-heights tall it is (the frame's height at its depth over its
 *  height). A whole body in a WS fills about two thirds of the frame; a CU frames the head, about a seventh of it. */
export function sizeOf(fill: number): (typeof SIZES)[number] {
  if (fill < 0.3) return "EWS";
  if (fill < 1.05) return "WS";
  if (fill < 1.5) return "MWS";
  if (fill < 2.3) return "MS";
  if (fill < 3.4) return "MCU";
  if (fill < 7) return "CU";
  return "ECU";
}
export const sizeStep = (s: Size) => (s === "INSERT" ? SIZES.length : SIZES.indexOf(s));

/** Whether a segment from a to b passes through a box (the slab test), leaving out the last `spare` metres (the
 *  subject's own head isn't in its way). */
export function blocks(a: P3, b: P3, box: readonly [P3, P3], spare = 0.15): boolean {
  const d = sub(b, a), L = len(d);
  if (L <= spare) return false;
  let t0 = 0, t1 = (L - spare) / L;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (a[i] < box[0][i] || a[i] > box[1][i]) return false; continue; }
    let u = (box[0][i] - a[i]) / d[i], w = (box[1][i] - a[i]) / d[i];
    if (u > w) [u, w] = [w, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, w);
    if (t0 > t1) return false;
  }
  return true;
}
export const inside = (p: P3, box: readonly [P3, P3]) => [0, 1, 2].every((i) => p[i] > box[0][i] && p[i] < box[1][i]);
