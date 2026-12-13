import { Audio, Composition, Sequence, registerRoot, sao, useGameEvents, useGameState, type FrameInput } from "raea";
import { Arena, Banner, Hint, Score } from "raea/arena";
import { css } from "./styles.gen";

// the field's own units: every position below is in these, and the Arena scales them to the stage
const FW = 1600, FH = 900;
const CHIME = sao("bright short arcade coin chime, dry", { seconds: 0.5 });

interface Game { x: number; drop: { x: number; y: number }; score: number; caught: boolean }
const INITIAL: Game = { x: 800, drop: { x: 400, y: 0 }, score: 0, caught: false };

/** One frame of the rules: move the tray, let the drop fall, catch or respawn it. Pure: returns a new state. */
function step(s: Game, input: FrameInput, frame: number): Game {
  const held = (k: string) => input.keys.includes(k);
  // nobody playing: the tray follows the drop by itself, so the stage is never idle
  const dx = input.keys.length ? (held("ArrowRight") ? 16 : 0) - (held("ArrowLeft") ? 16 : 0) : Math.sign(s.drop.x - s.x) * 12;
  const x = Math.min(FW - 120, Math.max(120, s.x + dx));
  const y = s.drop.y + 9;
  const caught = y >= 780 && y < 789 && Math.abs(s.drop.x - x) < 140;
  const respawn = caught || y > FH;
  const nextX = 160 + ((frame * 389) % (FW - 320)); // a seeded column, the same every render
  return { x, drop: respawn ? { x: nextX, y: 0 } : { x: s.drop.x, y }, score: s.score + (caught ? 1 : 0), caught };
}

const isPoint = (before: Game, after: Game) => after.score > before.score;

export default function Catch() {
  const g = useGameState(INITIAL, step);
  const points = useGameEvents(INITIAL, step, isPoint);
  return (
    <Arena width={FW} height={FH}
      score={<Score items={[{ label: "caught", value: g.score, accent: true }]} />}
      banner={g.score === 0 && g.drop.y < 300 ? <Banner text="catch the drops" /> : null}
      hint={<Hint keys={[{ keys: "← →", does: "move the tray" }]} />}>
      <style>{css}</style>
      <div style={{ position: "absolute", left: 0, top: 0, width: FW, height: FH, borderRadius: 24, backgroundColor: "var(--brand-surface, #1b1d24)" }} />
      <div style={{ position: "absolute", left: g.drop.x - 30, top: g.drop.y, width: 60, height: 60, borderRadius: 30, backgroundColor: "var(--brand-accent, #ff5a36)" }} />
      <div style={{ position: "absolute", left: g.x - 120, top: 790, width: 240, height: 36, borderRadius: 18, backgroundColor: "var(--brand-text, #f4efe6)", transform: `scale(${g.caught ? 1.08 : 1})` }} />
      {points.map((p) => (
        <Sequence key={p} from={p} name={`point ${p}`} layout="none">
          <Audio src={CHIME} gainDb={-6} />
        </Sequence>
      ))}
    </Arena>
  );
}

registerRoot(() => <Composition id="catch" component={Catch} width={1920} height={1080} fps={60} durationInFrames={3600} />);
