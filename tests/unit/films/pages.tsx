// Footage as films have it: whole, cut in twice, moving under a lens, held close, begun late, under a page, a shape in 3D and
// an effect that changes, and with a shader of its own.
import { film, grade, Part, useFrame } from "raea";
import clip from "./clip.mp4";
import other from "./other.mp4";

const full = { position: "absolute", inset: 0, width: 640, height: 368 } as const;
const Moving = () => {
  const f = useFrame();
  return (
    <div
      style={{
        position: "absolute",
        left: 40,
        top: 200,
        width: 200,
        height: 60,
        background: "#ff2040",
        translate: `${f() * 5.3} 0`,
        opacity: Math.min(1, f() / 10),
      }}
    />
  );
};
const Near = () => {
  const f = useFrame();
  return <video src={clip} start={1} zoom={1 + f() / 40} style={full} />;
};
const Shape = () => {
  const f = useFrame();
  return (
    <>
      <ambientLight intensity={2} />
      <mesh rotation={[f() / 20, 0.4, 0]} position={[1, 0.5, 0]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#38bdf8" />
      </mesh>
    </>
  );
};
const Fade = () => {
  const f = useFrame();
  return <effect values={{ k: f() / 30 }} shader={(p, v) => p.rgb.mul(v.k.oneMinus())} />;
};
export default film({
  width: 640,
  height: 368,
  fps: 30,
  frames: 180,
  view: () => (
    <>
      <Part from={0} frames={40}>
        <video src={clip} style={full} />
        <Moving />
      </Part>
      <Part from={40} frames={30}>
        <video src={clip} start={2} style={full} />
      </Part>
      <Part from={70} frames={30}>
        <Near />
      </Part>
      <Part from={100} frames={20}>
        <video src={clip} zoom={3} style={full} />
      </Part>
      <Part from={120} frames={30}>
        <video
          src={other}
          start={0.5}
          style={full}
          shader={(p) => grade(p.rgb, { saturation: -0.5 })}
        />
        <Shape />
      </Part>
      <Part from={150} frames={30}>
        <video src={other} start={2} style={full} />
        <Fade />
      </Part>
    </>
  ),
});
