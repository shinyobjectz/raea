// A white floor between a red wall and nothing, a mirror, a ball of glass and a picture: what light does in it can be told.
import { film } from "raea";
import { color } from "three/tsl";
import * as THREE from "three/webgpu";

const picture = new THREE.DataTexture(
  new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]),
  2,
  2,
);
picture.colorSpace = THREE.SRGBColorSpace;
picture.needsUpdate = true;
const { RAYS, ODD } = process.env;
export default film({
  width: 320,
  height: 180,
  fps: 30,
  frames: 2,
  rays: RAYS ? +RAYS : undefined,
  view: () => (
    <>
      <div style={{ width: 320, height: 180, background: "#0000ff" }} />
      <perspectiveCamera args={[40]} position={[0, 1.5, 8]} lookAt={[0, 1, 0]} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[3, 6, 4]} intensity={2} castShadow />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[8, 6]} />
        <meshStandardMaterial color="#ffffff" roughness={1} />
      </mesh>
      <mesh position={[-2.6, 1, 0]}>
        <boxGeometry args={[0.2, 2, 4]} />
        <meshStandardMaterial color="#ff0000" roughness={1} />
      </mesh>
      <mesh position={[0, 1, -0.5]}>
        <sphereGeometry args={[0.8, 48, 24]} />
        {ODD ? (
          <meshStandardMaterial colorNode={color("red")} />
        ) : (
          <meshStandardMaterial color="#ffffff" metalness={1} roughness={0} />
        )}
      </mesh>
      <mesh position={[2.4, 1.6, 0]}>
        <planeGeometry args={[1.2, 1.2]} />
        <meshBasicMaterial map={picture} />
      </mesh>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 40,
          height: 20,
          background: "#00ff00",
        }}
      />
    </>
  ),
});
