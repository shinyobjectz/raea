// Every shot ends on a beat of the song: what's over is taken off its end. A word is never cut into for it, so a shot that
// ends too soon after one ends where it did, and the next finds the beat again.
import { automation, remove } from "raea/automation";
export default automation(({ shots, words, song }, { every = "beat" }) => {
  if (!song) throw new Error("which song? raea use beats --set song=song.mp3");
  const out = [];
  let now = 0;
  for (const s of shots) {
    const said =
        Math.max(s.from, ...words.filter((w) => w.pick === s.pick).map((w) => w.to + 0.05)) -
        s.from,
      end = now + s.to - s.from,
      beat = (every === "bar" ? song.bars : song.at).findLast(
        (b) => b <= end + 0.001 && b > now + 0.1 && b >= now + said,
      );
    if (beat !== undefined && end - beat > 0.001)
      out.push(remove({ from: s.from + beat - now, to: s.to }, { why: `to end on a ${every}` }));
    now = beat ?? end;
  }
  return out;
});
