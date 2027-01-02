// A white ball that crosses the dark, over a few thick hairs: what a shutter that's open does to it can be told.
import { film, useFrame } from "raea";
import * as THREE from "three/webgpu";

const hairs = new THREE.BufferGeometry().setFromPoints(
  [-1, 0, 1].flatMap((x) => [new THREE.Vector3(x, -1.4, 0), new THREE.Vector3(x, -0.4, 0)]),
);
const Ball = () => {
  const frame = useFrame();
  return (
    <>
      <perspectiveCamera args={[40]} position={[0, 0, 5]} />
      <ambientLight intensity={3} />
      <mesh position={[frame() * 0.4 - 2, 0.8, 0]}>
        <sphereGeometry args={[0.3, 48, 24]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      <lineSegments geometry={hairs} radius={0.06}>
        <meshStandardMaterial color="#00ff00" roughness={1} />
      </lineSegments>
    </>
  );
};
export default film({
  width: 320,
  height: 180,
  fps: 30,
  frames: 9,
  rays: 32,
  blur: process.env.BLUR ? 1 : undefined,
  view: Ball,
});
