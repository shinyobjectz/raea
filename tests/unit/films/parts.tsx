// A film that draws itself whole, and then only parts of it, with every frame before them run as code alone. Each kind of
// thing that remembers is in it: footage (one take ends before it's taken off), a shader, physics, chance, a model, points
// that move away from where they were, and writing that was once larger.
import RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { film, onFrame, ramp, useFrame } from "raea";
import { createSignal, Show } from "solid-js";
import * as THREE from "three/webgpu";
import { video } from "../../../sdk/gpu";
import { loadModel } from "../../../sdk/model";
import { md5 } from "../../../sdk/render";
import { prepare, rehearse, stage } from "../../../sdk/stage";
import spinner from "./spinner.glb";

await RAPIER.init();
const bars = `${process.env.MEDIA}/bars.mp4`,
  frames = 100,
  FROM = [0, 23, 58, 91];

function Parts() {
  const frame = useFrame(),
    world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }),
    ball = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 2, 0));
  world.createCollider(RAPIER.ColliderDesc.ball(0.2).setRestitution(0.9), ball);
  world.createCollider(RAPIER.ColliderDesc.cuboid(5, 0.1, 5).setTranslation(0, -0.8, 0));
  const [y, setY] = createSignal(2),
    [walked, setWalked] = createSignal(0);
  const moving = new THREE.BufferGeometry().setFromPoints(
    [0, 1, 2].map((i) => new THREE.Vector3(i % 2, i >> 1, 0)),
  );
  onFrame(() => {
    world.step();
    setY(ball.translation().y);
    setWalked((w) => w + Math.random() - 0.4);
    const at = moving.attributes.position;
    for (let i = 0; i < 3; i++) at.setX(i, at.getX(i) - 0.04);
    at.needsUpdate = true;
  });
  const part = (left: number) =>
    ({ position: "absolute", left, top: 0, width: 160, height: 90 }) as const;
  return (
    <>
      <video src={bars} start={0.31} style={part(0)} zoom={1 + frame() / 100} />
      <Show when={frame() > 40}>
        <video
          src={bars}
          start={1.2}
          style={part(160)}
          shader={(f, { k }) => f.rgb.mul(k)}
          values={{ k: ramp(frame(), 30, 90) }}
        />
      </Show>
      <perspectiveCamera position={[0, 0, 5]} args={[45]} />
      <ambientLight intensity={1} />
      <directionalLight position={[3, 4, 5]} intensity={3} castShadow />
      <mesh position={[0, y(), 0]} castShadow>
        <sphereGeometry args={[0.4, 32, 16]} />
        <meshStandardMaterial color="#f59e0b" />
      </mesh>
      <Show when={frame() > 23}>
        <mesh position={[3.5, -0.5, 0]}>
          {moving}
          <meshBasicMaterial color="#38bdf8" />
        </mesh>
      </Show>
      <model src={spinner} play="Spin" position={[-1.2, -1, 0]} scale={0.6} />
      <div
        style={{
          position: "absolute",
          left: 20,
          top: 250,
          fontSize: 30,
          color: "#fff",
          scale: 1 + 2 * ramp(frame(), 5, 15) - 2 * ramp(frame(), 16, 22),
        }}
      >
        {walked().toFixed(1)}
      </div>
    </>
  );
}
const it = film({ width: 320, height: 320, frames, view: Parts });
export default it;

await Promise.all([prepare(it, []), loadModel(spinner)]);
const { cuts, depth } = await rehearse(it);
/** What each of its frames from `from` to `to` is. */
const drawn = async (from: number, to: number) => {
  const { target, skip, step, draw, end } = await stage(it, cuts, depth, [{ from, to }]),
    seen: string[] = [];
  let way: ReturnType<typeof video> | undefined;
  for (let f = 0; f < from; f++) skip(f);
  for (let f = from; f < to; f++) {
    await step(f);
    draw(f);
    way ??= video(target, (planes) => void seen.push(md5(planes)));
    await way.frame();
  }
  await way!.done();
  end();
  return seen;
};
const whole = await drawn(0, frames),
  parts = [];
for (const from of FROM) parts.push({ from, seen: await drawn(from, Math.min(from + 9, frames)) });
console.log(JSON.stringify({ whole, parts }));
process.exit(0);
