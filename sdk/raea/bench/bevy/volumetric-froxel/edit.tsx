// Volumetric fixture on the froxel grid: the volumetric fixture's scene with <VolumetricFog mode="froxel"> and no ambient
// (the grid scatters ambient light by the fog's density where Bevy's march adds it over each whole box, so with it the
// two differ on purpose). fog-score.py scores it against the march at 1024 steps.
import { Composition, registerRoot } from "raea";
import { VolumetricFog } from "raea/3d";
import { Volumetric } from "../volumetric/scene";

const Shot = () => <Volumetric fog={<VolumetricFog mode="froxel" />} />;

registerRoot(() => <Composition id="volumetric-froxel" component={Shot} width={960} height={540} fps={30} durationInFrames={60} />);
