// Volumetric dither fixture: the volumetric fixture at 32 steps with `dither`, whose noise is seeded from the pixel and the
// frame number (engine/runtime/render/src/engine/volumetric_fog.wgsl), so a frame rendered alone must equal the same frame in play.
// Bevy's march (mode="march"; the froxel grid is the default since it scored at or above it), kept for its props.
import { Composition, registerRoot } from "raea";
import { VolumetricFog } from "raea/3d";
import { Volumetric } from "../volumetric/scene";

const Shot = () => <Volumetric fog={<VolumetricFog mode="march" steps={32} dither ambient={0.05} ambientColor="#8090a8" />} />;

registerRoot(() => <Composition id="volumetric" component={Shot} width={960} height={540} fps={30} durationInFrames={60} />);
