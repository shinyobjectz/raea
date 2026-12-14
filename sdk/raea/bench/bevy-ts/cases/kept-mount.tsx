// gap: FC1b
// The 3D kept across frames (a subtree no commit touched is the last frame's): a red cube,
// the only child of a plain wrapper inside the Canvas3D, there for frames 10 to 19 alone, played live (one World, so
// a stale subtree would show): at 0.5 s (frame 15) it has mounted and shows.
// play: live-world.json 0.5
// probe: 32 32 r>150 g<80
import { Composition, registerRoot } from "raea";
import { Shot } from "./scenes/kept";

registerRoot(() => <Composition id="main" component={Shot} durationInFrames={30} fps={30} width={64} height={64} />);
