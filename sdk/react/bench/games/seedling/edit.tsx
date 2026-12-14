// PONG on bevy_seedling: sdk/react/bench/games/pong with every sound played by seedling on the one mixer core
// (raea/seedling, raea-sys-seedling), the hall's room tone looping through raea's Freeverb as a seedling node. Its
// render's bounce and a play's tap must be the same samples, and its frames the same pixels (sdk/react/bench/games/audio.sh,
// replay.sh). Its court is pong's view (pong/view.tsx).
import {
  Composition, Sequence, registerRoot, useCurrentFrame, useGameEvents, useGameState, useInput, useVideoConfig,
} from "raea";
import { Seedling } from "raea/seedling";

const db = (g: number) => Math.pow(10, g / 20);
import { css } from "./styles.gen";
import { CW, CH, INITIAL, fold } from "./pong/game";
import { STEPS } from "./pong/steps";
import { POCK, TOCK, THOCK, TAK, CLACK, SCUFF, BELL, HALL } from "./pong/sounds";
import { PongView } from "./pong/view";

function Sounds({
  hits, walls, tables, points, over, steps,
}: {
  hits: number[]; walls: number[]; tables: number[]; points: number[]; over: number[]; steps: number[];
}) {
  return (
    <>
      <Sequence from={0} layout="none">
        <Seedling src={HALL} id={"hall"} volume={db(-22)} loop fx={[{ kind: "Freeverb", options: { roomSize: 0.6, dampening: 4000, wet: 0.25 } }]} />
      </Sequence>
      {hits.map((f, i) => (
        <Sequence key={"h" + i} from={f} layout="none">
          <Seedling src={i % 2 ? TOCK : POCK} id={"h" + i} volume={db(i % 2 ? -6 : -4)} />
        </Sequence>
      ))}
      {walls.map((f, i) => (
        <Sequence key={"w" + i} from={f} layout="none">
          <Seedling src={THOCK} id={"w" + i} volume={db(-9)} />
        </Sequence>
      ))}
      {tables.map((f, i) => (
        <Sequence key={"t" + i} from={f} layout="none">
          <Seedling src={TAK} id={"t" + i} volume={db(-9)} />
        </Sequence>
      ))}
      {steps.map((f, i) => (
        <Sequence key={"s" + i} from={f} layout="none">
          <Seedling src={SCUFF} id={"s" + i} volume={db(-14)} />
        </Sequence>
      ))}
      {points.map((f, i) => (
        <Sequence key={"p" + i} from={f} layout="none">
          <Seedling src={CLACK} id={"p" + i} volume={db(-5)} />
        </Sequence>
      ))}
      {over.map((f, i) => (
        <Sequence key={"o" + i} from={f} layout="none">
          <Seedling src={BELL} id={"o" + i} volume={db(-7)} />
        </Sequence>
      ))}
    </>
  );
}

function Pong() {
  const frame = useCurrentFrame();
  const stage = useVideoConfig();
  const inp = useInput();
  const g = useGameState(INITIAL, fold);

  const hits = useGameEvents(INITIAL, fold, (b, a) => a.contact !== null && b.contact === null && a.contact !== "wall" && a.contact !== "table");
  const walls = useGameEvents(INITIAL, fold, (b, a) => a.contact === "wall" && b.contact !== "wall");
  const tables = useGameEvents(INITIAL, fold, (b, a) => a.contact === "table" && b.contact !== "table");
  const points = useGameEvents(INITIAL, fold, (b, a) => a.point !== null && b.point === null);
  const over = useGameEvents(INITIAL, fold, (b, a) => a.phase === "over" && b.phase !== "over");

  return (
    <PongView g={g} frame={frame} stage={stage} inp={inp} css={css}>
      <Sounds hits={hits} walls={walls} tables={tables} points={points} over={over} steps={STEPS} />
    </PongView>
  );
}

registerRoot(() => (
  <Composition id="edit" component={Pong} width={CW} height={CH} fps={120} durationInFrames={4668} />
));
