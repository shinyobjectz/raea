// The light bench's material test (scenes.json "colors"): each surface its own saturated colour, lit by a sun through
// an open top, so a surface the path tracer draws with another's material is 17 from raster where it should be 0.5
import { AbsoluteFill, Composition, registerRoot } from "raea";
import { Camera3d } from "raea/camera";
import { AmbientLight, DirectionalLight } from "raea/light";
import { Cuboid, Mesh3d } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { Transform } from "raea/transform";

type V3 = [number, number, number];
const box = (name: string, at: V3, half: V3, color: string) => (
  <Mesh3d key={name} name={name} transform={Transform.fromXyz(...at)}>
    <Cuboid half_size={half} />
    <StandardMaterial base_color={color} perceptual_roughness={0.9} />
  </Mesh3d>
);

registerRoot(() => (
  <Composition id="colors" width={960} height={540} fps={30} durationInFrames={10} component={() => (
    <AbsoluteFill>
      <Camera3d transform={Transform.fromXyz(0, 1.4, 2.6).lookingAt([0, 1.0, -2])} projection={{ Perspective: { fov: (70 * Math.PI) / 180 } }} />
      <AmbientLight brightness={0} />
      <DirectionalLight transform={Transform.fromXyz(1, 6, 2).lookingAt([0, 0, -1])} illuminance={8000} />
      {box("floor-red", [0, -0.05, 0], [1.3, 0.05, 3.1], "#d02020")}
      {box("left-green", [-1.25, 1.1, 0], [0.05, 1.2, 3.1], "#20b030")}
      {box("right-green", [1.25, 1.1, 0], [0.05, 1.2, 3.1], "#20b030")}
      {box("back-blue", [0, 1.1, -3.05], [1.3, 1.2, 0.05], "#2040d0")}
      {box("bench-yellow", [0, 0.45, -1.8], [0.9, 0.04, 0.4], "#e0c020")}
    </AbsoluteFill>
  )} />
));
