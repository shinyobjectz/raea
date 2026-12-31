// Knock the crates off the table: click to throw a ball, space to set them up again. Physics, an imported model, and a
// tune and its thuds written in code.
import RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { game, music, onFrame, onKey, usePointer } from "raea";
import { createSignal, For, Show } from "solid-js";
import spinner from "./spinner.glb";

await RAPIER.init();
const tune = music(8, (T) => {
  T.getTransport().bpm.value = 120;
  const bass = new T.MonoSynth({
    volume: -14,
    envelope: { attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.2 },
  }).toDestination();
  const keys = new T.PolySynth(T.Synth, { volume: -18 }).connect(
    new T.Reverb({ decay: 1.5, wet: 0.25 }).toDestination(),
  );
  const kick = new T.MembraneSynth({ volume: -10 }).toDestination(),
    hat = new T.NoiseSynth({
      volume: -28,
      envelope: { attack: 0.001, decay: 0.05, sustain: 0 },
    }).toDestination();
  new T.Loop((t) => kick.triggerAttackRelease("C1", "8n", t), "4n").start(0);
  new T.Loop((t) => hat.triggerAttackRelease("16n", t), "4n").start("8n");
  new T.Sequence(
    (t, n) => bass.triggerAttackRelease(n, "8n", t),
    [
      "C2",
      "C2",
      "G2",
      "C2",
      "A1",
      "A1",
      "E2",
      "A1",
      "F1",
      "F1",
      "C2",
      "F1",
      "G1",
      "G1",
      "D2",
      "G1",
    ],
    "4n",
  ).start(0);
  new T.Sequence(
    (t, c) => keys.triggerAttackRelease(c, "2n", t),
    [
      ["C4", "E4", "G4"],
      ["A3", "C4", "E4"],
      ["F3", "A3", "C4"],
      ["G3", "B3", "D4"],
    ],
    "1n",
  ).start(0);
});
const thud = music(0.5, (T) =>
  new T.MembraneSynth({ volume: -4, pitchDecay: 0.03, octaves: 4 })
    .toDestination()
    .triggerAttackRelease("A1", 0.1, 0),
);
const chime = music(0.8, (T) =>
  new T.FMSynth({ volume: -12 }).toDestination().triggerAttackRelease("E6", 0.15, 0),
);

type Body = { id: number; ball: boolean; body: RAPIER.RigidBody; off: boolean };
type Pose = { position: [number, number, number]; quaternion: [number, number, number, number] };
const colors = ["#f97316", "#facc15", "#38bdf8", "#a78bfa"];

function Crates() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }),
    hits = new RAPIER.EventQueue(true);
  world.timestep = 1 / 60;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3, 0.2, 1.4).setTranslation(0, -0.2, 0));
  let next = 0;
  const [bodies, setBodies] = createSignal<Body[]>([]),
    [poses, setPoses] = createSignal<Record<number, Pose>>({}),
    [score, setScore] = createSignal(0),
    [sounds, setSounds] = createSignal<{ id: number; kind: "thud" | "chime"; until: number }[]>([]);
  const add = (ball: boolean, x: number, y: number, z: number) => {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCcdEnabled(ball),
    );
    world.createCollider(
      (ball
        ? RAPIER.ColliderDesc.ball(0.22).setDensity(12)
        : RAPIER.ColliderDesc.cuboid(0.35, 0.35, 0.35)
      ).setActiveEvents(ball ? RAPIER.ActiveEvents.COLLISION_EVENTS : 0),
      body,
    );
    return { id: next++, ball, body, off: false };
  };
  const setUp = () => {
    for (const b of bodies()) world.removeRigidBody(b.body);
    setBodies(
      [4, 3, 2, 1].flatMap((n, row) =>
        Array.from({ length: n }, (_, i) =>
          add(false, (i - (n - 1) / 2) * 0.76, 0.35 + row * 0.7, 0),
        ),
      ),
    );
    setScore(0);
  };
  setUp();
  const shoot = ({ point }: { point: { x: number; y: number; z: number } }) => {
    const b = add(true, 0, 1.6, 6),
      d = [point.x, point.y - 1.6 + 0.2, point.z - 6],
      k = 22 / Math.hypot(...d);
    b.body.setLinvel({ x: d[0] * k, y: d[1] * k, z: d[2] * k }, true);
    setBodies((all) => [...all, b]);
  };
  onKey((key) => {
    if (key === "space") setUp();
  });
  onFrame((frame) => {
    world.step(hits);
    let loud = false;
    hits.drainCollisionEvents((_a, _b, started) => {
      loud ||= started;
    });
    const fell = bodies().filter((b) => !b.ball && !b.off && b.body.translation().y < -0.5);
    for (const b of fell) b.off = true;
    if (fell.length) setScore((s) => s + fell.length);
    setSounds((all) => [
      ...all.filter((s) => s.until > frame),
      ...(loud ? [{ id: next++, kind: "thud" as const, until: frame + 30 }] : []),
      ...fell.map(() => ({ id: next++, kind: "chime" as const, until: frame + 48 })),
    ]);
    setPoses(
      Object.fromEntries(
        bodies().map((b) => {
          const p = b.body.translation(),
            q = b.body.rotation();
          return [b.id, { position: [p.x, p.y, p.z], quaternion: [q.x, q.y, q.z, q.w] }];
        }),
      ),
    );
  });
  const pointer = usePointer();
  return (
    <>
      <div
        style={{
          width: 1080,
          height: 1080,
          background: "linear-gradient(180deg, #0f172a, #334155)",
        }}
      />
      <perspectiveCamera position={[0, 1.9, 7]} lookAt={[0, 0.9, 0]} args={[42]} />
      <ambientLight intensity={0.9} />
      <directionalLight position={[3, 6, 5]} intensity={3} castShadow />
      <mesh position={[0, -0.2, 0]} receiveShadow onClick={shoot}>
        <boxGeometry args={[6, 0.4, 2.8]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.8} />
      </mesh>
      <mesh position={[0, 2, -4]} onClick={shoot}>
        <planeGeometry args={[14, 9]} />
        <meshStandardMaterial color="#1e293b" />
      </mesh>
      <For each={bodies()}>
        {(b) => (
          <mesh
            position={poses()[b.id]?.position ?? [0, -99, 0]}
            quaternion={poses()[b.id]?.quaternion ?? [0, 0, 0, 1]}
            castShadow
            receiveShadow
            onClick={shoot}
          >
            <Show when={b.ball} fallback={<boxGeometry args={[0.7, 0.7, 0.7]} />}>
              <sphereGeometry args={[0.22, 32, 16]} />
            </Show>
            <meshStandardMaterial color={b.ball ? "#f8fafc" : colors[b.id % 4]} roughness={0.45} />
          </mesh>
        )}
      </For>
      <model src={spinner} play="Spin" position={[2.4, 0, -0.6]} scale={0.8} />
      <div
        style={{
          position: "absolute",
          left: 60,
          top: 50,
          fontSize: 64,
          fontWeight: 800,
          color: "#fff",
        }}
      >
        {score()} down
      </div>
      <div
        onClick={setUp}
        style={{
          position: "absolute",
          right: 60,
          top: 50,
          padding: "16px 34px",
          borderRadius: 999,
          background: "#f97316",
          fontSize: 40,
          fontWeight: 700,
          color: "#fff",
        }}
      >
        Again
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 28,
          height: 28,
          borderRadius: 14,
          border: "4px solid #fff",
          translate: `${pointer().x - 14} ${pointer().y - 14}`,
        }}
      />
      <music src={tune} loop volume={0.7} />
      <For each={sounds()}>{(s) => <sound src={s.kind === "thud" ? thud : chime} />}</For>
    </>
  );
}
export default game({ width: 1080, height: 1080, view: Crates });
