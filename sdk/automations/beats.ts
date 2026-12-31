// Every shot ends on a beat of the song: what's over is taken off its end. A word is never cut into for it, so a shot that
// ends too soon after one ends where it did, and the next finds the beat again. By its energy, shots end on any beat where the
// song is full, and only on a bar where it's calm.
import { automation, remove } from "raea/automation";
export default automation(({ shots, words, song }, { every = "beat" }) => {
  if (!song) throw new Error("which song? raea use beats --set song=song.mp3");
  const full = (b: number) => song.energy[song.at.indexOf(b)] >= 0.5,
    ends =
      every === "energy"
        ? song.at.filter((b) => full(b) || song.bars.includes(b))
        : every === "bar"
          ? song.bars
          : song.at;
  const out = [];
  let now = 0;
  for (const s of shots) {
    const said =
        Math.max(s.from, ...words.filter((w) => w.pick === s.pick).map((w) => w.to + 0.05)) -
        s.from,
      end = now + s.to - s.from,
      beat = ends.findLast((b) => b <= end + 0.001 && b > now + 0.1 && b >= now + said);
    if (beat !== undefined && end - beat > 0.001)
      out.push(
        remove(
          { from: s.from + beat - now, to: s.to },
          { why: `to end on a ${every === "energy" ? "beat, by the song's energy" : every}` },
        ),
      );
    now = beat ?? end;
  }
  return out;
});
