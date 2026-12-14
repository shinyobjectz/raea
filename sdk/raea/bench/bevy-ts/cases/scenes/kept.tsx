// The scene of the cases kept-mount.tsx, kept-unmount.tsx, each its own directive and probe: a red cube, the only child
// of a plain wrapper inside the Canvas3D, there for frames 10 to 19 alone.
import { AbsoluteFill, useCurrentFrame } from "raea";
import { Canvas3D } from "raea/3d";
import { StandardMaterial } from "raea/pbr";
import { Cuboid, Mesh3d } from "raea/mesh";
import { Transform } from "raea/transform";
import { Camera3d } from "raea/camera";

function Blink() {
  const f = useCurrentFrame();
  return <div>{f >= 10 && f < 20 ? <Mesh3d transform={Transform.fromXyz(0, 0, 0)}><Cuboid half_size={[0.6, 0.6, 0.6]} /><StandardMaterial base_color="#ff0000" unlit /></Mesh3d> : null}</div>;
}

export function Shot() {
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Canvas3D layered>
        <Camera3d transform={Transform.fromXyz(0, 0, 5).lookingAt([0, 0, 0])} />
        <Blink />
      </Canvas3D>
    </AbsoluteFill>
  );
}
