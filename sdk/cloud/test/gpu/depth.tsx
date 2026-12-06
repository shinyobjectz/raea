// The farm's depth check (12-06): a cube standing on a table, seen from above. Drawn right, the whole cube is in front
// of the table; on the farm's NVIDIA driver 620.70.06 the table drew over all of it but its top (the farther surface
// over the nearer), so 3D is drawn in software there (deploy/modal/farm_plan.py THREE_D_ON_GPU). Before setting that
// True again, render this on a GPU (`raea render depth.tsx --at 0 -o out` on the farm) and look: the cube's front face
// shows whole.
import { AbsoluteFill, Composition, registerRoot } from "raea";
import { Camera3d } from "raea/camera";
import { Cuboid, Mesh3d } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { AmbientLight, DirectionalLight } from "raea/light";
import { Transform } from "raea/transform";

function Scene() {
  return (
    <AbsoluteFill style={{ backgroundColor: "#1c130c" }}>
      <Camera3d transform={Transform.fromXyz(0, 0.18, 0.45).lookingAt([0, 0.05, 0])} />
      <AmbientLight brightness={300} />
      <DirectionalLight transform={Transform.fromXyz(-0.7, 1, 0.8).lookingAt([0, 0, 0])} illuminance={8000} />
      <Mesh3d transform={Transform.fromXyz(0, -0.01, 0)}>
        <Cuboid half_size={[0.4, 0.01, 0.3]} />
        <StandardMaterial base_color="#6b4226" />
      </Mesh3d>
      <Mesh3d transform={Transform.fromXyz(0, 0.05, 0)}>
        <Cuboid half_size={[0.05, 0.05, 0.05]} />
        <StandardMaterial base_color="#f0e6d8" />
      </Mesh3d>
    </AbsoluteFill>
  );
}
registerRoot(() => <Composition id="probe" component={Scene} durationInFrames={1} fps={24} width={640} height={360} />);
