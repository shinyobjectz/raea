// A game you can play: catch the drops with ← and →. A raea game is a video that listens: `step` below is the whole
// game, one frame of its rules at a time, and the picture is drawn from the state it returns. Change the speeds or the
// sizes here, or ask your AI for a new rule ("a red drop costs a point"), and play it again.
import { Composition, registerRoot, useGameState, type FrameInput } from "raea";
import { Arena, Banner, Hint, Score } from "raea/arena";

// the field's own units: every position below is in these, and the Arena scales them to fit the stage
const FW = 1600, FH = 900;

// try changing these
const TRAY_SPEED = 16;
const DROP_SPEED = 9;
const TRAY_WIDTH = 240;

interface Game { x: number; drop: { x: number; y: number }; score: number; caught: boolean }
const INITIAL: Game = { x: 800, drop: { x: 400, y: 0 }, score: 0, caught: false };

/** One frame of the rules: move the tray, let the drop fall, catch it or start a new one. */
function step(s: Game, input: FrameInput, frame: number): Game {
  const held = (k: string) => input.keys.includes(k);
  // nobody playing: the tray follows the drop by itself, so the game shows itself off
  const dx = input.keys.length ? (held("ArrowRight") ? TRAY_SPEED : 0) - (held("ArrowLeft") ? TRAY_SPEED : 0) : Math.sign(s.drop.x - s.x) * 12;
  const x = Math.min(FW - TRAY_WIDTH / 2, Math.max(TRAY_WIDTH / 2, s.x + dx));
  const y = s.drop.y + DROP_SPEED;
  const caught = y >= 780 && y < 780 + DROP_SPEED && Math.abs(s.drop.x - x) < TRAY_WIDTH / 2 + 20;
  const again = caught || y > FH;
  // where the next drop falls: worked out from the frame, so every play of the same keys is the same game
  const nextX = 160 + ((frame * 389) % (FW - 320));
  return { x, drop: again ? { x: nextX, y: 0 } : { x: s.drop.x, y }, score: s.score + (caught ? 1 : 0), caught };
}

export default function Catch() {
  const g = useGameState(INITIAL, step);
  return (
    <Arena width={FW} height={FH}
      score={<Score items={[{ label: "caught", value: g.score, accent: true }]} />}
      banner={g.score === 0 && g.drop.y < 300 ? <Banner text="catch the drops" /> : null}
      hint={<Hint keys={[{ keys: "← →", does: "move the tray" }]} />}>
      <div style={{ position: "absolute", left: 0, top: 0, width: FW, height: FH, borderRadius: 24, backgroundColor: "#1b1d24" }} />
      <div style={{ position: "absolute", left: g.drop.x - 30, top: g.drop.y, width: 60, height: 60, borderRadius: 30, backgroundColor: "#ff5a36" }} />
      <div style={{ position: "absolute", left: g.x - TRAY_WIDTH / 2, top: 790, width: TRAY_WIDTH, height: 36, borderRadius: 18, backgroundColor: "#f4efe6", transform: `scale(${g.caught ? 1.08 : 1})` }} />
    </Arena>
  );
}

// a minute at 60 frames a second
registerRoot(() => <Composition id="catch" component={Catch} width={1920} height={1080} fps={60} durationInFrames={3600} />);
