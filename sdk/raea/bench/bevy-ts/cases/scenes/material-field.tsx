// The scene of the cases material-field-0.tsx, material-field-20.tsx, material-field-live.tsx, each its own directive
// and probe: A black cube glowing red whose emissive_exposure_weight runs from 0 at frame 0 to 1 at frame 20, set by
// reflection on its own material each frame.
import { AbsoluteFill, track } from "raea";
import { Canvas3D } from "raea/3d";
import { StandardMaterial } from "raea/pbr";
import { Cuboid, Mesh3d } from "raea/mesh";
import { Transform } from "raea/transform";
import { Camera3d } from "raea/camera";

export function Shot() {
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Canvas3D layered>
        <Camera3d transform={Transform.fromXyz(0, 0, 5).lookingAt([0, 0, 0])} />
        <Mesh3d transform={Transform.fromXyz(0, 0, 0)}>
          <Cuboid half_size={[0.8, 0.8, 0.8]} />
          <StandardMaterial base_color="#000000" emissive="#ff0000" animate={{ emissive_exposure_weight: track({ 0: 0, 20: 1 }) }} />
        </Mesh3d>
      </Canvas3D>
    </AbsoluteFill>
  );
}
