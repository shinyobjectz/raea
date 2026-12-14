// gap: FC1c
// A reflected value keyed per frame in the plain build: a bare <Entity> whose
// MeshMaterial3d<StandardMaterial>, given as a <BevyComponent>, turns from red to green at frame 10. At frame 15 it is
// green (still: a render stepped from frame 0, so the value is the keyed one).
// frame: 15
// probe: 32 32 g>150 r<100
import { Composition, registerRoot } from "raea";
import { Shot } from "./scenes/reflect-keyed";

registerRoot(() => <Composition id="main" component={Shot} durationInFrames={30} fps={30} width={64} height={64} />);
