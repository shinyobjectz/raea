// Water in a 3D scene (raea help 3d has the rest of one): loose, so it falls, splashes, is poured, and carries what floats.
import RAPIER from "@dimforge/rapier3d-simd-compat";
import { film, onChip } from "raea";
import { water } from "raea/water";
import { createSignal, For } from "solid-js";

await RAPIER.init();

function Tank() {
  // the walls and floor bodies stop at. Only bodies need them: the water has its own, at `from` and `to`
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }),
    wall = (w: number, h: number, d: number, x: number, y: number, z: number) =>
      world.createCollider(RAPIER.ColliderDesc.cuboid(w, h, d).setTranslation(x, y, z));
  world.timestep = 1 / 30;
  wall(5, 0.5, 5, 0, -0.5, 0);
  for (const s of [-1, 1]) {
    wall(0.5, 5, 5, s * 2.5, 5, 0);
    wall(5, 5, 0.5, 0, 5, s * 1.5);
  }
  // density says what floats: water is 1000 kilos in a cubic metre, cork 200, wood 600, steel 7800
  const boxes = [200, 600, 7800].map((density, i) => {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(i * 0.6, 0.3, 0.3 - i * 0.3),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.2, 0.2, 0.2).setDensity(density), body);
    const at = () => ({ p: body.translation(), q: body.rotation() }),
      [pose, setPose] = createSignal(at());
    return { color: ["#e9b44c", "#a0522d", "#66717c"][i], pose, moved: () => setPose(at()) };
  });
  water({
    from: [-2, 0, -1], // the corners of where it can be, in metres, in the real thing's size: a glass is 0.1 across
    to: [2, 2.5, 1],
    fine: 56, // cells along its longest side. 100 is for a last render; under 40 it's beads
    full: [{ from: [-2, 0, -1], to: [-1, 1.8, 1] }],
    world, // balls, boxes, capsules and cylinders
    glass: true, // draws its sides. `walls: false` has none, and it runs off
    // most: 0.5, pour: (frame) => frame < 90 ? { from: [0, 2, 0], going: [0, -1, 0], wide: 0.05 } : undefined,
    // solids: (frame) => [{ at: [0, 0.06, 0], turn: [0, 0, 0, 1], cup: [0.04, 0.06, 0.003] }],   what holds it: a cup has a radius, half its
    //    height and its wall, and tips by its turn. Draw it yourself, at the same place
    // color: "#ff8a1f", deep: 0.03, thick: 0.0001   juice: its colour shows in 3 cm of it. Oil is thick 0.0001, paint 0.001, honey 0.005
  });
  // after the water, which has just pushed them
  onChip(() => {
    world.step();
    for (const b of boxes) b.moved();
  });
  return (
    <>
      <color attach="background" args={["#dfe6ea"]} />
      <perspectiveCamera args={[36]} position={[3.2, 2.6, 6]} lookAt={[0, 0.7, 0]} />
      <hemisphereLight args={["#ffffff", "#99a4aa", 2.2]} />
      <directionalLight position={[4, 8, 5]} intensity={2.5} castShadow />
      <mesh position={[0, -0.05, 0]} receiveShadow>
        <boxGeometry args={[30, 0.1, 30]} />
        <meshStandardMaterial color="#d9cdb8" />
      </mesh>
      <For each={boxes}>
        {({ color, pose }) => (
          <mesh
            position={[pose().p.x, pose().p.y, pose().p.z]}
            quaternion={[pose().q.x, pose().q.y, pose().q.z, pose().q.w]}
            castShadow
          >
            <boxGeometry args={[0.4, 0.4, 0.4]} />
            <meshStandardMaterial color={color} />
          </mesh>
        )}
      </For>
    </>
  );
}
// Big water is a surface, and quicker: createOcean, createBluewater (storms), createCoast, createRiverField with createRiverSurface,
// createBasinField with createBasinSurface (a pool), createCascade (a waterfall) and createDivePass (under water; not on Windows) are in raea/water too, from
// three-waterworks: its docs folder on GitHub (voyager-so/three-waterworks) has each one's options. A sea in a scene:
//   let sea;
//   onChip(async ({ renderer, scene, dt }) => {
//     sea ??= createOcean(scene, { ...oceanPreset("sunset", "high"), swellScale: 0.7 });
//     sea.step(renderer, dt);
//     await float(world, (at) => at.map(({ x, z }) => sea.sample(x, z)), dt);   // carries a Rapier world's bodies
//     world.step();
//   });
//   onDraw(({ renderer, scene, camera }) => renderer.render(scene, camera));    // big water needs this line
export default film({ width: 1280, height: 720, fps: 30, frames: 180, view: Tank });
