// The picture at the top of the README, which raea draws: raea render banner.tsx banner.mp4
import { film, mix, ramp, useFrame } from "raea";
import { Color } from "three";
import geist from "../../ui/geist.woff2";
import serif from "./instrument-serif.ttf";
import pip from "./pip.svg";

const FRAMES = 180,
  RINGS = 150,
  TAU = Math.PI * 2,
  INK = "#121213",
  /** round the ribbon and back to where it began */
  COLOURS = ["#ff5a1f", "#ff9a1f", "#ff6f91", "#f59ad2", "#7c4dff", "#6f3df4", "#ff5a1f"].map(
    (c) => new Color(c),
  );
const colour = (u: number) => {
  const at = (((u % 1) + 1) % 1) * (COLOURS.length - 1),
    i = Math.floor(at);
  return COLOURS[i].clone().lerp(COLOURS[i + 1], at - i);
};

/** One of the rings that make the ribbon: where it is on its way round, how it's turned, and how large. */
function Ring(p: { i: number }) {
  const frame = useFrame(),
    u = p.i / RINGS,
    t = () => (frame() / FRAMES) * TAU,
    a = u * TAU,
    face = colour(u),
    edge = face.clone().lerp(new Color("#fff"), 0.45);
  const at = (): [number, number, number] => [
    1.95 * Math.sin(a) + 0.1 * Math.sin(2 * a + t()),
    0.98 * Math.sin(2 * a + 0.5) + 0.12 * Math.cos(a - t()),
    0.9 * Math.cos(a),
  ];
  const size = () => 0.55 + 0.18 * Math.sin(3 * a + t());
  return (
    <group
      position={at()}
      rotation={[0.5 * Math.sin(a + t()), 0.9 * Math.cos(a), a]}
      scale={size()}
    >
      <mesh scale={[0.62, 1, 1]}>
        <circleGeometry args={[1, 72]} />
        <meshBasicMaterial color={face} side={2} />
      </mesh>
      <mesh scale={[0.62, 1, 1]} position={[0, 0, 0.004]}>
        <ringGeometry args={[0.985, 1.005, 72]} />
        <meshBasicMaterial color={edge} side={2} />
      </mesh>
    </group>
  );
}

/** Pip watches the ribbon go by, and blinks twice. */
function Pip(p: { left: number; top: number; size: number }) {
  const frame = useFrame(),
    t = () => (frame() / FRAMES) * TAU,
    part = p.size / 48,
    shut = () =>
      Math.max(
        ...[40, 128].map((b) => Math.min(ramp(frame(), b, b + 3), 1 - ramp(frame(), b + 4, b + 8))),
      );
  return (
    <div
      style={{ position: "absolute", left: p.left, top: p.top, width: p.size, height: part * 44 }}
    >
      <img src={pip} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
      {[16, 32].map((x) => (
        <div
          style={{
            position: "absolute",
            left: (x - 5.8) * part,
            top: (28 - 7.2 * mix(1, 0.08, shut())) * part,
            width: 11.6 * part,
            height: 14.4 * part * mix(1, 0.08, shut()),
            borderRadius: "50%",
            background: "#fff",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              position: "absolute",
              left: (3.2 + 1.9 * Math.sin(t())) * part,
              top: (2.7 + 1.6 * Math.sin(2 * t() + 0.5) * -1) * part,
              width: 5.2 * part,
              height: 9 * part,
              borderRadius: "50%",
              background: INK,
            }}
          />
        </div>
      ))}
    </div>
  );
}

const line = { position: "absolute", left: 96, whiteSpace: "nowrap", color: INK } as const;
export default film({
  width: 1600,
  height: 760,
  fps: 30,
  frames: FRAMES,
  fonts: [geist, serif],
  view: () => (
    <>
      <div style={{ position: "absolute", inset: 0, background: "#faf9f5" }} />
      <perspectiveCamera position={[-2.5, 0, 8]} lookAt={[-2.5, 0, 0]} args={[36]} />
      {Array.from({ length: RINGS }, (_, i) => (
        <Ring i={i} />
      ))}
      <Pip left={1046} top={276} size={230} />
      <div
        style={{
          ...line,
          top: 112,
          fontFamily: "Geist",
          fontWeight: 600,
          fontSize: 36,
          letterSpacing: "-0.035em",
        }}
      >
        Render Anything
      </div>
      <div
        style={{
          ...line,
          top: 218,
          fontFamily: "Geist",
          fontWeight: 600,
          fontSize: 122,
          letterSpacing: "-0.055em",
        }}
      >
        Make more.
      </div>
      <div
        style={{
          ...line,
          top: 334,
          fontFamily: "Instrument Serif",
          fontStyle: "italic",
          fontSize: 140,
          letterSpacing: "-0.03em",
        }}
      >
        Learn faster.
      </div>
      <div
        style={{
          ...line,
          top: 530,
          fontFamily: "Geist",
          fontSize: 29,
          letterSpacing: "-0.02em",
          color: "#5d5e63",
        }}
      >
        Videos, graphics and games, with your AI agent.
      </div>
    </>
  ),
});
