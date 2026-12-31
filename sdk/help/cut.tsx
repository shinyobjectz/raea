// Footage is cut by its words, on the command line, and this scene draws what's over it. It's type-checked, so it's always right.
//
// raea add clips/*.mp4      hears what's said and who says it. A transcript goes beside its clip first, as clip.words.json:
//                           [{ text, from, to }] in seconds
// raea find                 gives every word a number, and they're what you cut by. raea find --seen gives what's in the picture, and
//                           raea alike "someone laughing" --on footage finds a moment by what's meant
// raea keep 212-240         puts words in the cut; raea remove 218 takes one out. A stretch is also s2:1.5-4 or a pick, p7
// raea cut                  shows what there is so far, and raea why 0:14 why it's so: what a person decided stays
// raea use fillers          tidies it once what's said is picked, then repeats, retakes and pauses. An ad is tighter than a talk:
//                           raea use pauses --set longest=0.2 --set leave=0.08. A laugh or a bark in a pause stays
// raea picture p2 --late 0.2            holds the shot before over the start of p2, for when raea check finds a flash of another shot
//                           there. Keep whole words: a pick that starts inside one is heard as a mistake
// raea keep 12-40 --in opening=price    only in those videos. What has no --in is in all of them
//
// Tie things to words, never to a time: <During of="230-240">. They move with the edit, and raea check says when their words are cut.
import {
  Captions,
  Cut,
  During,
  easeOut,
  film,
  grade,
  mix,
  type Now,
  ramp,
  type Shader,
  spring,
  useFactors,
  useFrame,
  useLoudness,
} from "raea";

// It's as long as its <Cut>. One with no footage says so itself: film({ fps: 30, frames: 120, ... }) is four seconds.
// <Cut> frames the footage on whoever is talking. To frame it another way, say so once or for each moment: on: "dog" is a thing raea find --seen
// shows, and follow: true stays on it as it moves; position is what part of
// a picture larger than the frame shows (0 is left or top, 1 right or bottom), and zoom, 1 or more, goes in on the face, or on
// origin, two numbers from 0 to 1. Footage fills the frame, cropped where its shape differs. Leave it so and choose what's kept with
// position: shrunk to show whole, it leaves empty bands and a small face. Words go over it, clear of the face.
// It's asked with { pick (its number in `raea cut`: p4 is 4), source, seconds (of the source), jump (cuts so far in this pick) }
const frame = (now: Now) => ({
  zoom: now.jump % 2 ? 1.12 : 1,
  ...(now.pick === 4 && { position: [0.3, 0.5] as [number, number] }),
});

function Card() {
  const f = useFrame(),
    up = () => spring(f() / 30, { stiffness: 170, damping: 20 }); // f() counts from 0 when it comes on
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "#123",
        color: "#fff",
        fontSize: 90,
        opacity: ramp(f(), 0, 5),
        translate: `0px ${mix(60, 0, up())}px`,
      }}
    >
      Half price
    </div>
  );
}
function Meter() {
  const loud = useLoudness();
  return (
    <div
      style={{
        position: "absolute",
        left: 60,
        top: 60,
        width: 300,
        height: 12,
        background: "#fff",
        scale: `${loud()} 1`,
      }}
    />
  );
}
const Tag = () => {
  const f = useFrame();
  return (
    <div style={{ position: "absolute", top: 150, right: 60, opacity: easeOut(f() / 8) }}>New</div>
  );
};

// Shaders are TSL, Three.js's own, from "three/tsl". On <Cut>, <video> or a material's <video> one is on the footage alone;
// <effect shader={...} /> is on the whole picture. `picture` has rgb, uv (0,0 is the top left) and sample(uv).
// grade() is for footage put right shot by shot, or given a feel; lut(file) reads the colours of a .cube.
const shader: Shader = (picture, values) => grade(picture.rgb, values);
const values = (now: Now) =>
  now.source === 2
    ? { exposure: 0.4, temperature: -0.1, contrast: 0 }
    : { exposure: 0, temperature: 0, contrast: 0.08 };

// 3D is Three.js in tags: <perspectiveCamera>, lights, <mesh><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial /></mesh>, and
// <model src={robot} play="walk" /> of an imported .glb. `rays: true` beside width follows its light instead: real reflections,
// glass (<meshPhysicalMaterial transmission={1} ior={1.5} />), soft shadows and colour that spills. It's slower, so try one frame
// first; `raea help 3d` has more. Footage on something in 3D and shaders on materials can't be in it. In a game too.

// a song: const song = await beats(file), and <music src={file} start={song.start} />. Then song.at (every beat) and song.bars are in
// seconds of the film, to move things by. song.energy is how full it is at each beat, 0 to 1, and song.parts is where it lifts or
// drops, as { from, to, energy }: big moves and quick cuts where it's high, stillness where it's low. `raea use beats --set
// song=song.mp3` ends every shot on a beat, and `--set every=energy` cuts faster where the song is fuller.

// what the video being made is: { opening: "price", size: "1080x1080" }
const Badge = () =>
  useFactors().opening === "price" ? (
    <div style={{ position: "absolute", left: 60, bottom: 60 }}>From $9</div>
  ) : null;

// fonts are files: import face from "./Inter.woff2", and fonts: [face] beside width
// Words are read on a phone, over a moving picture: break a long line in two or three rather than shrink it to fit one, and see that
// each stands out from every shot it's over. Look at a frame just before and just after each cut: that's where a caption goes missing.
// as long as the cut and `tail` seconds more of the last shot, silent: when a length is asked for, set `tail` so the two come to it.
// `lufs` is how loud it all is (-14 unless said)
export default film({
  width: 1080,
  height: 1920,
  fps: 30,
  tail: 0.3,
  lufs: -14,
  view: () => (
    <>
      <Cut frame={frame} shader={shader} values={values} />
      {/* up to 4 words a line, 0.25 s after the last; line.words has each word's own frames, line.source where it's from */}
      <Captions words={4} after={0.25}>
        {(line) => (
          <div
            style={{
              position: "absolute",
              bottom: 680,
              width: 1080,
              textAlign: "center",
              fontSize: 64,
              color: "#fff",
            }}
          >
            {line.text}
          </div>
        )}
      </Captions>
      {/* words 12 to 20; "12-" is from 12 until its pick ends, and through `tail` if that's the last, "p3" all of a pick; add optional if it may be cut */}
      <During of="12-">
        <Tag />
      </During>
      {/* on 0.1 s before its words and 2 s after them */}
      <During of="30-38" before={0.1} after={2}>
        <Card />
      </During>
      <Meter />
      <Badge />
    </>
  ),
});
