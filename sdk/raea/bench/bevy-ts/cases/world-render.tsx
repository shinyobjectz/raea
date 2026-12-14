// gap: G16
// In a render (not live play): the live-world case rendered, its calls queued at load and answered by the Engine before the frame is read back; TypeScript reaching the Bevy World its scene draws in (raea/world, the layer BevyApp and
// void's spaces share): queued at load, a read of the mesh "cube"'s Transform (by its SDK name) and a write moving
// the bare entity "marker" through world.mutate_components then its read back, answered from the Engine's next update.
// Left half green once the read says the cube is at x 1; right half green once the marker reads x 4.
// frame: 2
// probe: 16 8 g>150 r<100
// probe: 48 8 g>150 r<100
import { Composition, registerRoot } from "raea";
import { Shot } from "./scenes/world";

registerRoot(() => <Composition id="main" component={Shot} durationInFrames={300} fps={30} width={64} height={64} />);
