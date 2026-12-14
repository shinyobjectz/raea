// gap: SH6
// B164. Orthographic rays see the red box off centre on a plain camera, with neither a light nor a GI cache.
// probe: 32 32 r<40 g<40 b>200
// probe: 48 32 r>200 g<40 b<40
import { AbsoluteFill, Composition, registerRoot } from "raea";
import { Camera3d } from "raea/camera";
import { Cuboid, Mesh3d } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { FramePass } from "raea/post_process";
import { Transform } from "raea/transform";

function Shot() {
  return <AbsoluteFill>
    <Camera3d passes={[]} transform={Transform.fromXyz(0, 0, 4).lookingAt([0, 0, 0])} />
    <Mesh3d transform={Transform.fromXyz(1, 0, 0)}>
      <Cuboid half_size={[0.5, 0.5, 0.5]} />
      <StandardMaterial base_color="#ff0000" />
    </Mesh3d>
    <FramePass scene name="material" wesl={`
import raea_sys_rt::gi::{first_hit, records, normal_of};
fn shade(in: FullscreenVertexOutput) -> vec4<f32> {
  let o = vec3((in.uv - 0.5) * 4.0, 3.0);
  let d = vec3(0.0, 0.0, -1.0);
  let h = first_hit(o, d);
  if (h.t < 0.0) { return vec4(0.0, 0.0, 1.0, 1.0); }
  return vec4(records[h.rec].albedo.rgb * normal_of(o, d, h).z, 1.0);
}`} />
  </AbsoluteFill>;
}
registerRoot(() => <Composition id="main" component={Shot} width={64} height={64} fps={30} durationInFrames={2} />);
