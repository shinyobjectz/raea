// A scene that's drawn, with no footage: shapes, words, somebody who acts, places, sound. It's type-checked, so it's always right.
import { easeInOut, easeOut, film, mix, music, Part, ramp, spring, useFrame } from "raea";
import { createMemo, For } from "solid-js";

const FPS = 30;
// Everything is drawn from the frame alone, so any frame can be drawn by itself. Read signals and props where they're used
// (`f()` in the JSX or in a function), never once at the top of a component. This is Solid 2: <For keyed={false}> for what was Index. Math.random() in one gives the same each time it's drawn.

// Shapes are SVG by its own names, with any path, gradient, clipPath or mask. pathLength={1} lets a line draw itself. Words go in a
// <div> over it: there's no <text>. A character is parts that turn about their joints, each a little after the one it hangs from.
function Walker(props: { x: number; look: number; sad: number }) {
  const f = useFrame(),
    step = () => Math.sin(f() / 4),
    up = () => Math.abs(Math.cos(f() / 4)) * 8;
  return (
    <g transform={`translate(${props.x} ${700 - up()}) scale(${1 + up() / 200} ${1 - up() / 200})`}>
      <For each={[-1, 1]}>
        {(side) => (
          <path
            d="M0 0v70h18"
            transform={`translate(${side * 14} 40) rotate(${step() * side * 28})`}
            fill="none"
            stroke="#222"
            stroke-width={12}
            stroke-linecap="round"
          />
        )}
      </For>
      <rect x={-45} y={-70} width={90} height={120} rx={40} fill="#e5533d" />
      <g transform={`translate(0 ${props.sad * 14}) rotate(${props.sad * 12})`}>
        <circle cx={props.look * 14 - 12} cy={-30} r={6} fill="#222" />
        <circle cx={props.look * 14 + 16} cy={-30} r={6} fill="#222" />
      </g>
    </g>
  );
}
function Street() {
  const f = useFrame(),
    t = () => f() / FPS,
    drops = Array.from({ length: 60 }, () => ({ x: Math.random() * 1080, y: Math.random() })),
    x = createMemo(() => mix(-100, 760, easeInOut(ramp(t(), 0, 2.5)))),
    camera = () => mix(0, -300, easeInOut(ramp(t(), 0.4, 3))); // a camera is the whole drawing moved, what's far off moved less
  return (
    <svg viewBox="0 0 1080 1080" style={{ position: "absolute", inset: 0 }}>
      <rect width={1080} height={1080} fill="#f3e9d8" />
      <g transform={`translate(${camera() * 0.4} 0)`}>
        <circle cx={900} cy={300} r={110} fill="#f7b538" />
      </g>
      <g transform={`translate(${camera()} 0)`}>
        <path d="M0 800H1600" stroke="#222" stroke-width={6} />
        <Walker x={x()} look={1 - 2 * ramp(t(), 2.6, 2.8)} sad={easeOut(ramp(t(), 2.9, 3.5))} />
      </g>
      <For each={drops}>
        {(d) => <rect x={d.x} y={((d.y + t()) % 1) * 1080} width={3} height={26} fill="#5b8def" />}
      </For>
    </svg>
  );
}
function Title() {
  const f = useFrame(); // counts from 0 when its <Part> comes on
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        "align-items": "center",
        "justify-content": "center",
        background: "#222",
        color: "#fff",
        "font-size": "120px",
      }}
    >
      <For each={"Home".split("")}>
        {(letter, i) => (
          <div style={{ translate: `0px ${mix(200, 0, spring(f() / FPS - i() * 0.05))}px` }}>
            {letter}
          </div>
        )}
      </For>
    </div>
  );
}
// Sound is a file or Tone.js, written in code: <sound src={…} />, or <music src={…} />, which goes under a voice. In a <Part> it starts with it.
const tune = music(6, (T) => {
  const s = new T.Synth({ volume: -12 }).toDestination();
  for (const [i, n] of ["C4", "E4", "G4", "B3"].entries()) s.triggerAttackRelease(n, 0.4, i);
});

// A film with no footage says how long it is. Fonts are files: import face from "./Inter.woff2", and fonts: [face] beside width; without
// one, words are in raea's own. Pictures too: import dog from "./dog.png", and <img src={dog} />. <effect shader={…} />, a TSL shader on
// the whole picture, is in `raea help cut`. width, height and fps can come from useFactors(), for many versions of one scene.
export default film({
  width: 1080,
  height: 1080,
  fps: FPS,
  frames: 6 * FPS,
  view: () => (
    <>
      <Part frames={4 * FPS}>
        <Street />
      </Part>
      <Part from={4 * FPS} frames={2 * FPS}>
        <Title />
      </Part>
      <music src={tune} />
    </>
  ),
});
