// gap: FC1c
// A StandardMaterial field past the row columns' four, animated: a black cube glowing red
// whose emissive_exposure_weight runs from 0 at frame 0 to 1 at frame 20, set by reflection on its own material each
// frame. Played live (0.85 s, frame 25, past the track's end) it is dark, not red: the emissive under the camera's exposure leaves only the black base's specular.
// play: live-world.json 0.85
// probe: 32 32 r<80
import { Composition, registerRoot } from "raea";
import { Shot } from "./scenes/material-field";

registerRoot(() => <Composition id="main" component={Shot} durationInFrames={30} fps={30} width={64} height={64} />);
