// The films test.mjs measures, one for each CASE. Their media is made by the test.
import { film, music, Part } from "raea";

const M = process.env.MEDIA!,
  steady = music(6, (T) =>
    new T.Oscillator({ frequency: 1000, volume: -24 }).toDestination().start(0),
  );
const pair = (voice: boolean) => ({
  frames: voice ? 105 : 120,
  lufs: -16,
  view: () => (
    <>
      <Part from={0} frames={45}>
        <sound voice={voice} src={`${M}/line.wav`} />
      </Part>
      <Part from={60} frames={45}>
        <sound voice={voice} src={`${M}/line.wav`} />
      </Part>
      {!voice && (
        <Part from={108} frames={12}>
          <sound voice src={`${M}/voice.wav`} />
        </Part>
      )}
    </>
  ),
});
const cases = {
  aligned: {
    frames: 65,
    view: () => (
      <>
        <Part frames={14}>
          <sound src={`${M}/tick.wav`} align={{ at: 17321, accent: 24000 }} />
        </Part>
        <Part from={20} frames={16}>
          <sound src={`${M}/tick.wav`} start={0.4} align={{ at: 20391, accent: 4800 }} />
        </Part>
        <Part from={45} frames={10}>
          <sound src={`${M}/tick.wav`} start={0.5} align={{ at: 2501 }} />
        </Part>
      </>
    ),
  },
  // ticks and flashes every half second of the file, from a sound, a clip and a clip cut late
  timing: {
    frames: 120,
    view: () => (
      <>
        <Part from={10} frames={9}>
          <sound src={`${M}/tick.wav`} start={0.4} />
        </Part>
        <Part from={40} frames={15}>
          <video src={`${M}/tick.mp4`} start={43 / 30} voice={false} />
        </Part>
        <Part from={77} frames={6}>
          <video src={`${M}/tick.mp4`} start={2.9} voice={false} />
        </Part>
      </>
    ),
  },
  dips: {
    frames: 180,
    view: () => (
      <>
        <music src={steady} />
        <Part from={60} frames={60}>
          <sound voice src={`${M}/voice.wav`} />
        </Part>
      </>
    ),
  },
  room: pair(true),
  effects: pair(false),
};
export default film({
  lufs: undefined,
  width: 320,
  height: 320,
  ...cases[process.env.CASE as keyof typeof cases],
});
