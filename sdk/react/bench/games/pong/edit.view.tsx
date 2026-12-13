// pong's view alone over one frozen mid-rally state, the frame still advancing: R1/R2's view-alone variant (tools/bench/lightspeed/jsheap.sh, lightspeed Z3)
import { Audio, Composition, Sequence, registerRoot, useCurrentFrame, useInput, useVideoConfig } from "raea";
import { css } from "./styles.gen";
import { CW, CH, INITIAL, fold, type Game } from "./game";
import { STEPS } from "./steps";
import { POCK, TOCK, THOCK, TAK, CLACK, SCUFF, BELL, HALL } from "./sounds";
import { PongView } from "./view";

function Sounds({
  hits, walls, tables, points, over, steps,
}: {
  hits: number[]; walls: number[]; tables: number[]; points: number[]; over: number[]; steps: number[];
}) {
  return (
    <>
      <Sequence from={0} layout="none">
        <Audio src={HALL} gainDb={-22} fadeIn={1.4} fadeOut={2.6} />
      </Sequence>
      {hits.map((f, i) => (
        <Sequence key={"h" + i} from={f} layout="none">
          <Audio src={i % 2 ? TOCK : POCK} gainDb={i % 2 ? -6 : -4} fadeIn={0.012} fadeOut={0.08} />
        </Sequence>
      ))}
      {walls.map((f, i) => (
        <Sequence key={"w" + i} from={f} layout="none">
          <Audio src={THOCK} gainDb={-9} fadeIn={0.012} fadeOut={0.08} />
        </Sequence>
      ))}
      {tables.map((f, i) => (
        <Sequence key={"t" + i} from={f} layout="none">
          <Audio src={TAK} gainDb={-9} fadeIn={0.012} fadeOut={0.08} />
        </Sequence>
      ))}
      {steps.map((f, i) => (
        <Sequence key={"s" + i} from={f} layout="none">
          <Audio src={SCUFF} gainDb={-14} fadeIn={0.012} fadeOut={0.06} />
        </Sequence>
      ))}
      {points.map((f, i) => (
        <Sequence key={"p" + i} from={f} layout="none">
          <Audio src={CLACK} gainDb={-5} fadeIn={0.012} fadeOut={0.12} />
        </Sequence>
      ))}
      {over.map((f, i) => (
        <Sequence key={"o" + i} from={f} layout="none">
          <Audio src={BELL} gainDb={-7} fadeIn={0.012} fadeOut={0.4} />
        </Sequence>
      ))}
    </>
  );
}

// one mid-rally state, folded once at load: the view alone redraws it every frame (lightspeed Z3's view-alone variant)
const FROZEN: Game = (() => {
  let s = INITIAL;
  for (let f = 0; f < 600; f++) s = fold(s, {}, f);
  return s;
})();
const NONE: number[] = [];

function Pong() {
  const frame = useCurrentFrame();
  const stage = useVideoConfig();
  const inp = useInput();
  const g = FROZEN;

  const hits = NONE;
  const walls = NONE;
  const tables = NONE;
  const points = NONE;
  const over = NONE;

  return (
    <PongView g={g} frame={frame} stage={stage} inp={inp} css={css}>
      <Sounds hits={hits} walls={walls} tables={tables} points={points} over={over} steps={STEPS} />
    </PongView>
  );
}

registerRoot(() => (
  <Composition id="edit" component={Pong} width={CW} height={CH} fps={120} durationInFrames={4668} />
));
