// A 3D scene: Three.js in tags. A tag is a class of Three.js with a small first letter, `args` is what it's made with, and the rest are
// its properties. Page elements before it are behind it, and after it in front.
import { easeInOut, film, mix, ramp, useFrame } from "raea";
import * as THREE from "three/webgpu";

// Anything Three.js can make goes in as it is: args={[outline, …]}, and three/addons has the rest (RoundedBoxGeometry, SVGLoader …).
const leaf = new THREE.Shape()
  .moveTo(0, 0)
  .quadraticCurveTo(1, 1, 0, 2)
  .quadraticCurveTo(-1, 1, 0, 0);

function Place() {
  const f = useFrame(),
    t = () => f() / 30,
    go = () => easeInOut(ramp(t(), 0.5, 3.5));
  return (
    <>
      <div
        style={{ position: "absolute", inset: 0, background: "linear-gradient(#cfe3ee, #f6efe4)" }}
      />
      <perspectiveCamera args={[35]} position={[mix(-4, 3, go()), 2.4, 9]} lookAt={[0, 1, 0]} />
      <hemisphereLight args={["#ffffff", "#c9a37a", 1.5]} />
      <directionalLight position={[4, 6, 3]} intensity={3} castShadow />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color="#e8d9c0" />
      </mesh>
      {/* a <group> is a joint: what's in it moves with it */}
      <group position={[0, 0.5, 0]} rotation={[0, t(), 0]}>
        <mesh castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#d1495b" roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.5, 0]} scale={0.5 + go() * 0.5} castShadow>
          <extrudeGeometry args={[leaf, { depth: 0.1, bevelSize: 0.05 }]} />
          <meshStandardMaterial color="#3a7d44" />
        </mesh>
      </group>
    </>
  );
}
// Words that stand in the scene: <textGeometry args={["OPEN", { size: 1, depth: 0.2, weight: 800 }]} /> in a mesh.
// <model src={robot} play="walk" /> is an imported .glb. `rays: true` beside width follows the light itself: real reflections, glass
// (<meshPhysicalMaterial transmission={1} ior={1.5} />), soft shadows. It's slower, so try one frame first; `true` is 8 ways for each dot, and
// `rays: 32` is finer. A mirror needs something around it to show, and a page isn't: give it walls, or a sky with <hemisphereLight>.
// With rays, `blur: true` beside it blurs what moves, as a film camera does. Hair and fur are lines: <lineSegments geometry={hairs} radius={0.002}>
// with a <meshStandardMaterial>, or lines in a .glb. A `radius` attribute on the geometry, for each point, thins them to a tip.
export default film({ width: 1080, height: 1080, fps: 30, frames: 120, view: Place });
