// A layered Canvas3D with clearColor="#0000ff" (layered-clear.test.tsx): the 3D clears blue and its half-transparent
// white square blends over that in linear light, as Bevy blends over its ClearColor. The page has no background: a
// cleared Canvas3D is under every part of the page (sdk/render/src/3d/shapes.tsx), so one would cover it.
import { Composition, registerRoot } from "raea";
import { Square } from "./square";

const Shot = () => <Square clearColor="#0000ff" />;

registerRoot(() => <Composition id="main" component={Shot} durationInFrames={3} fps={30} width={160} height={90} />);
