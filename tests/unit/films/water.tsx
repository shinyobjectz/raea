// Loose water with bodies in it, drawn whole and then from partway; how deep each body floats; and the same bodies on a still sea.
import RAPIER from "@dimforge/rapier3d-simd-compat";
import { film, onChip } from "raea";
import { float, water } from "raea/water";
import { device, still } from "../../../sdk/gpu";
import { md5 } from "../../../sdk/render";
import { prepare, rehearse, stage } from "../../../sdk/stage";

await RAPIER.init();
const frames = 150,
  DENSITIES = [200, 500, 800, 1500],
  HALF = 0.25;
let bodies: RAPIER.RigidBody[] = [],
  // what floats lifts it by its weight, and what sinks by its size
  top = 0.8 + ((0.2 + 0.5 + 0.8 + 1) * (2 * HALF) ** 3) / 3.6;
const world = () => {
  const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  w.timestep = 1 / 30;
  bodies = DENSITIES.map((density, i) => {
    const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(i * 0.8 - 1.2, 1, 0));
    w.createCollider(RAPIER.ColliderDesc.cuboid(HALF, HALF, HALF).setDensity(density), b);
    return b;
  });
  return w;
};
function Tank() {
  const w = world();
  w.createCollider(RAPIER.ColliderDesc.cuboid(5, 0.5, 5).setTranslation(0, -0.5, 0));
  water({
    from: [-1.8, 0, -0.5],
    to: [1.8, 1.6, 0.5],
    fine: 48,
    full: [{ from: [-1.8, 0, -0.5], to: [1.8, 0.8, 0.5] }],
    world: w,
  });
  onChip(() => void w.step());
  return (
    <>
      <perspectiveCamera args={[40]} position={[0, 2, 5]} lookAt={[0, 0.5, 0]} />
      <hemisphereLight intensity={3} />
      <directionalLight position={[1, 3, 2]} castShadow />
      <mesh receiveShadow>
        <boxGeometry args={[9, 0.01, 9]} />
      </mesh>
    </>
  );
}
const it = film({ width: 320, height: 180, fps: 30, frames, view: Tank });
export default it;
await prepare(it, []);
const { cuts, depth } = await rehearse(it);
const drawn = async (from: number) => {
  const { target, skip, step, draw, end } = await stage(it, cuts, depth, [{ from, to: frames }]),
    seen: Record<number, string> = {};
  for (let f = 0; f < from; f++) await skip(f);
  for (let f = from; f < frames; f++) {
    await step(f);
    draw(f);
    await device.queue.onSubmittedWorkDone();
    if (f % 25 === 24) seen[f] = md5(await still(target));
  }
  end();
  return seen;
};
const under = () => bodies.map((b) => (top - b.translation().y + HALF) / (2 * HALF)),
  whole = await drawn(0),
  loose = under(),
  part = await drawn(100);
const w = world();
top = 0;
for (let i = 0; i < 300; i++) {
  await float(w, (at) => at.map(() => ({ height: 0 })), 1 / 30);
  w.step();
}
console.log(JSON.stringify({ whole, part, loose, sea: under() }));
process.exit(0);
