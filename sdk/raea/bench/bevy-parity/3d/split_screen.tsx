// Bevy v0.20.0 examples/3d/split_screen.rs in raea's TSX (docs/control.feature FC0a, FC2): four Camera3ds, orders 0 to
// 3, each drawing into its own quarter of the window (Camera.viewport, 640 x 360 at (col, row) x 640 x 360, as its
// set_camera_viewports system sets them on the window's first WindowResized), all looking at the origin from (0, 200,
// -150), (150, 150, 50), (100, 150, -150) and (-100, 80, 150). The scene: a 100 m plane of srgb(0.3, 0.5, 0.3), the
// fox (models/animated/Fox.glb's scene, unanimated) and a shadow-casting DirectionalLight turned by euler ZYX (0, 1,
// -PI/4), its CascadeShadowConfigBuilder's 2 cascades, the first to 200 m, out to 280 m. Each camera's own bevy_ui
// ("Player N" and its two bevy_feathers buttons, which turn the camera only under input) is not drawn: raea has no
// bevy_ui authoring. In Bevy's default 1280 x 720 window.
import { Composition, registerRoot, staticFile } from "raea";
import { Model } from "raea/3d";
import { Quat, Transform } from "raea/transform";
import { Camera3d } from "raea/camera";
import { Mesh3d, Plane3d } from "raea/mesh";
import { StandardMaterial } from "raea/pbr";
import { DirectionalLight, Shadows } from "raea/light";

const PLAYERS: [number, number, number][] = [
  [0, 200, -150],
  [150, 150, 50],
  [100, 150, -150],
  [-100, 80, 150],
];
// the window's physical size / 2
const SIZE: [number, number] = [640, 360];
const placeOf = (i: number): [number, number] => [(i % 2) * SIZE[0], Math.floor(i / 2) * SIZE[1]];

function Shot() {
  return (
    <>
      <Mesh3d>
        <Plane3d half_size={[50, 50]} />
        <StandardMaterial base_color="rgb(76.5, 127.5, 76.5)" />
      </Mesh3d>
      <Model src={staticFile("models/animated/Fox.glb")} />
      <Shadows mapSize={2048} cascades={2} firstCascade={200} distance={280} overlap={0.2} />
      <DirectionalLight shadow_maps_enabled transform={{ translation: [0, 0, 0], rotation: Quat.fromEuler("ZYX", 0, 1, -Math.PI / 4), scale: [1, 1, 1] }} />
      {PLAYERS.map((at, i) => (
        <Camera3d key={i} order={i} viewport={{ physical_position: placeOf(i), physical_size: SIZE }} transform={Transform.fromXyz(...at).lookingAt([0, 0, 0])} />
      ))}
    </>
  );
}

registerRoot(() => <Composition id="main" component={Shot} durationInFrames={11} fps={60} width={1280} height={720} />);
