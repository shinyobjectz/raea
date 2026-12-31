// A game: a scene with no length. This one also plays itself, which is how you try it and film it with nobody there.
import { film, game, music, onFrame, onKey, useFactors, useKey, usePointer } from "raea";
import { createSignal, For, Show } from "solid-js";

const ping = music(0.4, (T) => new T.Synth().toDestination().triggerAttackRelease("E5", 0.1, 0));

function Play(props: { itself?: boolean }) {
  const [x, setX] = createSignal(400),
    [goal, setGoal] = createSignal(650),
    [score, setScore] = createSignal(0),
    [left, setLeft] = createSignal(20 * 60),
    [pings, setPings] = createSignal<number[]>([]);
  // keys are "left", "right", "up", "down", "space", "enter", "a"; usePointer()() has x, y and down; a mesh or an element takes onClick
  const back = useKey("left"),
    on = useKey("right"),
    pointer = usePointer();
  const again = () => {
    setScore(0);
    setLeft(20 * 60);
  };
  onKey((key) => {
    if (key === "space" && !left()) again();
  });
  // once a frame, 60 a second: the only place anything moves. Physics is @dimforge/rapier3d-deterministic-compat, which is here
  onFrame((frame) => {
    if (!left()) return;
    setLeft((n) => n - 1);
    const to = props.itself || pointer().down ? (props.itself ? goal() : pointer().x) - x() : 0;
    setX((v) => Math.min(Math.max(v + (+on() - +back() || Math.sign(to)) * 7, 30), 770));
    setPings((all) => all.filter((p) => frame - p < 30));
    if (Math.abs(x() - goal()) < 40) {
      setScore((n) => n + 1);
      setGoal(60 + Math.random() * 680);
      setPings((all) => [...all, frame]);
    }
  });
  return (
    <>
      <svg viewBox="0 0 800 600" style={{ position: "absolute", inset: 0 }}>
        <rect width={800} height={600} fill="#f3e9d8" />
        <circle cx={goal()} cy={420} r={14} fill="#3a7d44" />
        <circle cx={x()} cy={420} r={30} fill="#d1495b" />
      </svg>
      <div style={{ position: "absolute", left: 30, top: 20, "font-size": "48px" }}>{score()}</div>
      <Show when={!left()}>
        <div
          onClick={again}
          style={{ position: "absolute", left: 300, top: 250, "font-size": "48px" }}
        >
          Again?
        </div>
      </Show>
      <For each={pings()}>{() => <sound src={ping} />}</For>
    </>
  );
}
// raea render game.tsx play.mp4 --in film=yes   the film of it, and --at 0:01,0:05 a look at it
// raea page game.tsx FOLDER                     the game as a web page; raea play game.tsx is a window
export default useFactors().film
  ? film({ width: 800, height: 600, fps: 60, frames: 600, view: () => <Play itself /> })
  : game({ width: 800, height: 600, view: () => <Play /> });
