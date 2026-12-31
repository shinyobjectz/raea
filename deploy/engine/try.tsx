// A film with something of each package in it, which pack.mjs renders with what it packed.
import RAPIER from "@dimforge/rapier3d-simd-compat";
import { film, music, useFrame } from "raea";
import { water } from "raea/water";
import { For } from "solid-js";
import { color } from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 }),
  body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
const box = new RoundedBoxGeometry(1, 1, 1, 4, 0.1),
  red = new MeshStandardNodeMaterial({ colorNode: color("red") });
const note = music(1, (Tone) => {
  new Tone.Synth().toDestination().triggerAttackRelease("C4", 0.5, 0);
});
function All() {
  water({
    from: [-2, -2, -1],
    to: [2, 1, 1],
    fine: 24,
    full: [{ from: [-2, -2, -1], to: [-1, 0, 1] }],
  });
  const frame = useFrame();
  const fallen = () => {
    frame();
    world.step();
    return body.translation().y;
  };
  return (
    <>
      <sound src={note} />
      <perspectiveCamera position={[0, 0, 5]} />
      <ambientLight intensity={3} />
      <mesh geometry={box} material={red} position={[0, fallen(), 0]} />
      <For each={["Hello", "again"]}>
        {(word) => <div style={{ fontSize: 60, color: "white" }}>{word}</div>}
      </For>
    </>
  );
}
export default film({ width: 640, height: 360, frames: 30, view: All });
