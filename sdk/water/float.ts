// A Rapier world's bodies in water that's a surface: a sea, a coast, a river. The water isn't moved by them.
import { Quaternion, Vector3 } from "three/webgpu";
import { room, shapeOf, skin } from "./loose";

type At = { x: number; z: number };
type Seen = { height: number; velocity?: { x: number; y: number; z: number } } | null | undefined;
type Skin = { dots: number[][]; volume: number; area: number; reach: number };
const skins = new WeakMap<object, Skin>();

/** What a body has for a skin: dots in its own place, worked out once. */
function skinOf(b: any): Skin {
  const known = skins.get(b);
  if (known) return known;
  const it: Skin = { dots: [], volume: 0, area: 0, reach: 0 };
  for (let c = 0; c < b.numColliders(); c++) {
    const it_ = b.collider(c);
    if (it_.isSensor()) continue;
    const [kind, size] = shapeOf(it_),
      p = it_.translationWrtParent() ?? { x: 0, y: 0, z: 0 },
      q = it_.rotationWrtParent() ?? { x: 0, y: 0, z: 0, w: 1 },
      r = new Quaternion(q.x, q.y, q.z, q.w);
    it.volume += room(kind, size);
    for (const [x, y, z, area, u, v, w] of skin(kind, size)) {
      const at = new Vector3(x, y, z).applyQuaternion(r).add(p as Vector3),
        out = new Vector3(u, v, w).applyQuaternion(r);
      it.dots.push([...at.toArray(), area, ...out.toArray()]);
      it.area += area;
      it.reach = Math.max(it.reach, Math.hypot(at.x, at.z), Math.abs(at.y));
    }
  }
  skins.set(b, it);
  return it;
}

/** Pushes a world's bodies as the water does, before each `world.step()`. `ask` is how the water is at some places: a sea's is
 *  `(at) => at.map(({ x, z }) => sea.sample(x, z))`, and a river's or a coast's `(at) => it.sample(renderer, at)`. */
export async function float(
  world: any,
  ask: (at: At[]) => Seen[] | Promise<Seen[]>,
  dt: number,
  density = 1000,
) {
  const bodies: any[] = [],
    places: At[] = [];
  world.bodies.forEach((b: any) => {
    if (!b.isDynamic() || !b.isEnabled() || !b.numColliders()) return;
    const { x, z } = b.translation(),
      { reach } = skinOf(b);
    bodies.push(b);
    for (const [u, w] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      places.push({ x: x + u * reach, z: z + w * reach });
  });
  const seen = await ask(places),
    g = -world.gravity.y * dt;
  bodies.forEach((b, i) => {
    const [mid, east, west, south, north] = seen.slice(i * 5, i * 5 + 5);
    if (!mid) return;
    const { dots, volume, area, reach } = skinOf(b),
      at = b.translation(),
      turn = new Quaternion().copy(b.rotation()),
      v = new Vector3().copy(b.linvel()),
      w = new Vector3().copy(b.angvel()),
      flow = new Vector3().copy((mid.velocity as Vector3) ?? { x: 0, y: 0, z: 0 }),
      height = (s: Seen) => (s ? s.height : mid.height),
      // the water's slope across it
      sx = (height(east) - height(west)) / (2 * reach),
      sz = (height(south) - height(north)) / (2 * reach),
      push = new Vector3(),
      twist = new Vector3();
    let wet = 0;
    for (const [x, y, z, a, u, s, t] of dots) {
      const r = new Vector3(x, y, z).applyQuaternion(turn),
        deep = mid.height + sx * r.x + sz * r.z - at.y - r.y;
      if (deep <= 0) continue;
      wet += a / area;
      const n = new Vector3(u, s, t).applyQuaternion(turn),
        past = flow.clone().sub(v).sub(w.clone().cross(r)),
        into = past.dot(n),
        // the weight of water over it, and the water it shoves aside
        hits = Math.min(0, into) ** 2 / 2,
        j = n.clone().multiplyScalar(-density * a * (g * deep + hits * dt));
      j.addScaledVector(past.addScaledVector(n, -into), density * a * 0.02 * dt * past.length());
      push.add(j);
      twist.add(r.cross(j));
    }
    if (!wet) return;
    // water has to move out of its way, which makes a light thing slower to start
    const m = b.mass(),
      share = 1 / (1 + (0.6 * wet * volume * density) / m),
      calm = Math.exp(-1.2 * wet * dt);
    push.y -= m * g;
    push.multiplyScalar(share);
    push.y += m * g;
    // and what it stirs up is lost to it
    push.addScaledVector(v.sub(flow), -m * (1 - calm));
    twist.multiplyScalar(share);
    b.applyImpulse(push, true);
    b.applyTorqueImpulse(twist, true);
    const spin = b.angvel();
    b.setAngvel({ x: spin.x * calm, y: spin.y * calm, z: spin.z * calm }, true);
  });
}
