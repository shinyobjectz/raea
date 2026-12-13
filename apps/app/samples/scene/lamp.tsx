// The feed's sample prop (a scene item's board): a floor lamp, its height a prop.
import { Cone, Cylinder, Mesh3d } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { Transform } from "raea/transform";

export function Lamp({ height = 1.5 }: { height?: number }) {
  return (
    <>
      <Mesh3d name="base" transform={Transform.fromXyz(0, 0.02, 0)}>
        <Cylinder radius={0.2} half_height={0.02} />
        <StandardMaterial base_color="#2b2f36" perceptual_roughness={0.5} />
      </Mesh3d>
      <Mesh3d name="stem" transform={Transform.fromXyz(0, height / 2, 0)}>
        <Cylinder radius={0.02} half_height={height / 2} />
        <StandardMaterial base_color="#2b2f36" perceptual_roughness={0.5} />
      </Mesh3d>
      <Mesh3d name="shade" transform={Transform.fromXyz(0, height, 0)}>
        <Cone radius={0.24} height={0.3} />
        <StandardMaterial base_color="#f1e3c2" perceptual_roughness={0.9} />
      </Mesh3d>
    </>
  );
}
