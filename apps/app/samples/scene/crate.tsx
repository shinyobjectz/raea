// The feed's sample prop (a scene item's board): a crate, sized by its props.
import { Cuboid, Mesh3d } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { Transform } from "raea/transform";

export function Crate({ size = 0.7, color = "#4f7fa8" }: { size?: number; color?: string }) {
  return (
    <Mesh3d name="crate" transform={Transform.fromXyz(0, size / 2, 0)}>
      <Cuboid half_size={[size / 2, size / 2, size / 2]} />
      <StandardMaterial base_color={color} perceptual_roughness={0.8} />
    </Mesh3d>
  );
}
