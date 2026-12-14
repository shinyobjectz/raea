// gap: FC1c
// A reflected resource keyed per frame: Bevy's GlobalAmbientLight, given as a
// <BevyResource>, at brightness 0 before frame 10 and 20000 from it, the only light on a white cube. At frame 15 the
// cube is lit (still: a render stepped from frame 0, which kept only frame 0's resource before FC1c).
// frame: 15
// probe: 32 32 r>200 g>200 b>200
import { Composition, registerRoot } from "raea";
import { Shot } from "./scenes/reflect-keyed-resource";

registerRoot(() => <Composition id="main" component={Shot} durationInFrames={30} fps={30} width={64} height={64} />);
