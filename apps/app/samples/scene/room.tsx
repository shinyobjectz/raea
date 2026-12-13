// The feed's sample scene (a scene item, raea docs/scene-feed.feature): a small set to look around in. A table and a
// crate placed by numbers (their handles move them), a jar on a trolley that is itself moved and turned (its handles
// stand on it all the same), a row of cones a component lays out from its props (procedural:
// changed through count and gap), and a ball whose path is declared in keys (moved as a spline's points are).
import { AbsoluteFill, Composition, registerRoot } from "raea";
import { Entity } from "raea/3d";
import { track } from "raea/animation";
import { Camera3d } from "raea/camera";
import { AmbientLight, DirectionalLight } from "raea/light";
import { Cone, Cuboid, Cylinder, Mesh3d, Sphere } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { Quat, Transform } from "raea/transform";

/** Cones in a line along x, `gap` metres apart, centred on where the row stands. */
function Cones({ count = 4, gap = 0.9, z = 0 }: { count?: number; gap?: number; z?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Mesh3d key={i} name={`cone-${i}`} transform={Transform.fromXyz((i - (count - 1) / 2) * gap, 0.3, z)}>
          <Cone radius={0.18} height={0.6} />
          <StandardMaterial base_color="#e9a23b" perceptual_roughness={0.6} />
        </Mesh3d>
      ))}
    </>
  );
}

function Room() {
  return (
    <AbsoluteFill style={{ background: "#12151b" }}>
      <Camera3d transform={Transform.fromXyz(4.5, 3.2, 7).lookingAt([0, 0.6, 0])} projection={{ Perspective: { fov: 0.7 } }} />
      <AmbientLight brightness={160} />
      <DirectionalLight transform={Transform.fromXyz(4, 8, 5).lookingAt([0, 0, 0])} illuminance={9800} shadow_maps_enabled />
      <Mesh3d name="floor" transform={Transform.fromXyz(0, -0.05, 0)}>
        <Cuboid half_size={[6, 0.05, 4]} />
        <StandardMaterial base_color="#c9c2b4" perceptual_roughness={0.95} />
      </Mesh3d>
      <Mesh3d name="table" transform={Transform.fromXyz(-1.6, 0.4, -0.6)}>
        <Cuboid half_size={[1.1, 0.4, 0.6]} />
        <StandardMaterial base_color="#7b5b43" perceptual_roughness={0.7} />
      </Mesh3d>
      <Mesh3d name="mug" transform={Transform.fromXyz(-1.9, 0.92, -0.5)}>
        <Cylinder radius={0.09} half_height={0.12} />
        <StandardMaterial base_color="#e8e4dc" perceptual_roughness={0.35} />
      </Mesh3d>
      <Mesh3d name="crate" transform={Transform.fromXyz(1.8, 0.35, -1.2).withRotation(Quat.fromEuler("XYZ", 0, 0.5, 0))}>
        <Cuboid half_size={[0.35, 0.35, 0.35]} />
        <StandardMaterial base_color="#4f7fa8" perceptual_roughness={0.8} />
      </Mesh3d>
      <Entity transform={Transform.fromXyz(3.4, 0, 1.4).withRotation(Quat.fromEuler("XYZ", 0, 0.7, 0))}>
        <Mesh3d name="trolley-top" transform={Transform.fromXyz(0, 0.5, 0)}>
          <Cuboid half_size={[0.55, 0.03, 0.32]} />
          <StandardMaterial base_color="#8a8f98" perceptual_roughness={0.5} />
        </Mesh3d>
        <Mesh3d name="jar" transform={Transform.fromXyz(0.2, 0.65, 0)}>
          <Cylinder radius={0.08} half_height={0.12} />
          <StandardMaterial base_color="#6fae7f" perceptual_roughness={0.3} />
        </Mesh3d>
      </Entity>
      <Cones count={4} gap={0.9} z={1.6} />
      <Mesh3d name="ball" transform={Transform.fromXyz(-3, 0.25, 2.6)} animate={{ x: track({ 0: -3, 45: 0, 90: 3 }, "linear"), y: track({ 0: 0.25, 45: 1.4, 90: 0.25 }, "linear"), z: track({ 0: 2.6, 45: 2.2, 90: 2.6 }, "linear") }}>
        <Sphere radius={0.25} />
        <StandardMaterial base_color="#d6455d" perceptual_roughness={0.4} />
      </Mesh3d>
    </AbsoluteFill>
  );
}

registerRoot(() => <Composition id="room" component={Room} width={1280} height={720} fps={30} durationInFrames={91} />);
