// Volumetric fixture: a <VolumetricFog> on the camera, a spot light shafting through a slot in a wall and a low sun,
// both volumetric, inside a <FogVolume> that drifts, thickens and turns red over the shot; a second volume appears at
// frame 30 from a Sequence (scene.tsx, the scene each volumetric fixture draws).
// Bevy's march (mode="march"; the froxel grid is the default since it scored at or above it), kept for its props.
import { Composition, registerRoot } from "raea";
import { VolumetricFog } from "raea/3d";
import { Volumetric } from "./scene";

const Shot = () => <Volumetric fog={<VolumetricFog mode="march" steps={64} ambient={0.05} ambientColor="#8090a8" />} />;

registerRoot(() => <Composition id="volumetric" component={Shot} width={960} height={540} fps={30} durationInFrames={60} />);
