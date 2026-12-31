// A box and a ring, a word that counts, a title that passes through them, a lens that bends it all.
import { film, ramp, type Shader, spring, useFrame } from "raea";
import { vec3 } from "three/tsl";

const lens: Shader = (picture, { amount }) => {
  const from = picture.uv.sub(0.5),
    bend = from.dot(from).mul(amount);
  const at = (k: number) =>
    picture.sample(from.mul(bend.mul(k).add(1)).mul(amount.mul(-0.08).add(1)).add(0.5));
  return vec3(at(0.5).r, at(0.6).g, at(0.7).b);
};

function Shot() {
  const frame = useFrame(),
    size = () => Math.max(spring(frame() / 30), 0.001),
    turn = () => (frame() / 119) * Math.PI,
    shown = () => ramp(frame(), 20, 40);
  return (
    <>
      <div
        style={{
          width: 1080,
          height: 1080,
          background: "linear-gradient(180deg, #0e1726, #1d2b44)",
        }}
      />
      <perspectiveCamera position={[0, 0.6, 6]} lookAt={[0, 0, 0]} args={[45]} />
      <ambientLight intensity={0.8} />
      <directionalLight position={[3, 4, 5]} intensity={3} />
      <mesh position={[-1.1, 0, 0]} rotation={[0.4, turn(), 0]} scale={size()}>
        <boxGeometry args={[1.4, 1.4, 1.4]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh position={[1.3, 0, 0]} rotation={[turn(), 0.3, 0]} scale={size()}>
        <torusGeometry args={[0.8, 0.3, 32, 96]} />
        <meshStandardMaterial color="#38bdf8" roughness={0.2} metalness={0.6} />
      </mesh>
      <mesh position={[0, -1.9, 0]} rotation={[0, 0.4, 0]}>
        <textGeometry args={[`N°${frame()}`, { size: 0.7, weight: 800, bevelSize: 0.01 }]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.5} />
      </mesh>
      <div
        depth={6.1}
        style={{
          position: "absolute",
          top: 440,
          width: 1080,
          textAlign: "center",
          fontSize: 150,
          fontWeight: 800,
          whiteSpace: "nowrap",
          color: "#fff",
          opacity: shown(),
        }}
      >
        NEW SHAPES
      </div>
      <div
        style={{
          position: "absolute",
          left: 80,
          bottom: 90,
          padding: "18px 32px",
          borderRadius: 16,
          background: "rgba(255,255,255,0.12)",
          fontSize: 44,
          color: "#e2e8f0",
          opacity: shown(),
        }}
      >
        Spring collection · in stores now
      </div>
      <effect shader={lens} values={{ amount: Math.sin(Math.PI * ramp(frame(), 72, 96)) }} />
    </>
  );
}
export default film({ width: 1080, height: 1080, frames: 120, view: Shot });
