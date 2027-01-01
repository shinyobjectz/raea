// raea help score > score.tsx
// raea audio score.tsx --out session --stems    or    raea render score.tsx score.mp4
import { film, For, useFrame } from "raea";
import { scoreMusic, type Note, type Score } from "raea/audio";
import { kit } from "raea/audio/kit";

// An original eight-bar cue. Every shape below reads the performed notes.
// To use your own sample, import hit from "./hit.flac" and sampleBank from
// raea/audio. Pass sampleBank({ snare: hit }, kit) in place of kit.
const bpm = 120,
  fps = 30,
  bar = 4,
  seconds = (8 * bar * 60) / bpm;
const beats = (count: number) => Array.from({ length: count }, (_, i) => i);
const changes = [
  [50, 57, 60, 64],
  [46, 53, 57, 62],
  [48, 55, 59, 64],
  [43, 53, 57, 62],
];
const drums: Note[] = [
  ...beats(4).map((at) => ({ at, key: 36, velocity: at === 0 ? 1 : 0.84 })),
  ...[1, 3].map((at) => ({ at, key: 38, velocity: 0.7 })),
  ...beats(8).map((i) => ({ at: 0.25 + i * 0.5, key: 42, velocity: i % 2 ? 0.4 : 0.2 })),
];
const score: Score = {
  bpm,
  seconds,
  bar,
  markers: [
    { at: 0, name: "Pocket" },
    { at: 8, name: "Lift" },
    { at: 14, name: "Turn" },
  ],
  parts: [
    {
      id: "Drums",
      drums: true,
      phrases: [
        { at: 0, notes: drums, repeat: 7 },
        { at: 16, notes: [{ at: 0, key: 49, velocity: 0.42 }] },
        { at: 28, notes: drums.filter((n) => n.at < 2.5) },
      ],
    },
    {
      id: "Bass",
      voice: "bass",
      program: 38,
      level: 0.82,
      phrases: beats(8).map((i) => ({
        at: i * bar,
        transpose: changes[i % 4][0] - 12,
        notes: [
          { at: 0, key: 0, length: 0.69 },
          { at: 1.5, key: 7, length: 0.29, velocity: 0.62 },
          { at: 1.875, key: 12, length: 0.46, velocity: 0.73 },
          { at: 2.75, key: i % 2 ? 7 : 0, length: 0.42, velocity: 0.81 },
        ],
      })),
    },
    {
      id: "Felt",
      voice: "felt",
      bus: "Room",
      program: 0,
      pan: -0.18,
      level: 0.82,
      phrases: changes.map((keys, i) => ({
        at: i * bar,
        repeat: 2,
        every: 16,
        notes: keys.flatMap((key, j) => [
          { at: 0.5 + j * 0.011, key, length: 0.64, velocity: 0.72 },
          { at: i % 2 ? 2.25 : 2.5, key, length: 0.36, velocity: 0.46 },
        ]),
      })),
    },
    {
      id: "Glass",
      voice: "glass",
      program: 11,
      pan: 0.24,
      bus: "Room",
      level: 0.68,
      phrases: [
        {
          at: 8,
          repeat: 3,
          every: 8,
          notes: [
            { at: 0, key: 76, length: 0.6 },
            { at: 0.75, key: 79, length: 0.45, velocity: 0.7 },
            { at: 1.5, key: 71, length: 0.78 },
            { at: 3, key: 74, length: 1.4, velocity: 0.84 },
            { at: 5.75, key: 69, length: 0.43 },
            { at: 6.5, key: 72, length: 0.73, velocity: 0.67 },
          ],
        },
      ],
    },
    {
      id: "Viola",
      voice: "bow",
      program: 48,
      bus: "Room",
      level: 0.57,
      envelope: [
        [0, 0],
        [16, 0.2],
        [26, 1],
        [32, 0],
      ],
      phrases: [
        {
          at: 16,
          notes: [62, 65, 64, 60, 57].map((key, i) => ({
            at: i * 3,
            key,
            length: 2.88,
            velocity: 0.76,
          })),
        },
      ],
    },
  ],
  mix: [
    { target: "Room", effect: "reverb", amount: 0.23 },
    {
      target: "Glass",
      effect: "echo",
      points: [
        [8, 0],
        [15, 0.36],
        [16, 0.13],
        [29, 0.5],
        [32, 0.08],
      ],
    },
    { target: "Drums", effect: "drive", amount: 0.19 },
    {
      target: "master",
      effect: "lowpass",
      shape: "smooth",
      points: [
        [0, 0.6],
        [4, 0],
        [15, 0],
        [15.7, 0.7],
        [16, 0],
      ],
    },
    {
      target: "master",
      effect: "dip",
      points: [
        [30, 0],
        [32, 1],
      ],
    },
  ],
};
export const track = scoreMusic(score, kit, ({ key, index, repeat }) =>
  key === 42 ? { shift: index % 2 ? 0.017 : 0, strength: repeat % 2 ? 0.92 : 1 } : undefined,
);

export default film({
  width: 1080,
  height: 640,
  frames: seconds * fps,
  fps,
  view: () => {
    const frame = useFrame();
    const now = () => frame() / fps;
    const colors = ["#ff7247", "#d9ceff", "#f8d565", "#73ddd5", "#c6ef76"];
    return (
      <>
        <div
          style={{ position: "absolute", inset: 0, backgroundColor: "#191922", color: "#faf6ea" }}
        >
          <div style={{ position: "absolute", top: 50, left: 60, fontWeight: 700, fontSize: 48 }}>
            Pocket study
          </div>
          <div style={{ position: "absolute", top: 65, right: 60, fontSize: 24 }}>
            {bpm} BPM · BAR {() => 1 + Math.floor((now() * bpm) / 60 / bar)} / 8
          </div>
          <For each={track.performance}>
            {(notes, i) => (
              <div
                style={{
                  position: "absolute",
                  top: 169 + i() * 82,
                  left: 60,
                  fontSize: 23,
                  color: colors[i()],
                }}
              >
                {score.parts[i()].id}
              </div>
            )}
          </For>
        </div>
        <svg width={1080} height={640} style={{ position: "absolute", inset: 0 }}>
          <For each={beats(33)}>
            {(i) => (
              <path
                d={"M" + (204 + i * 25) + " 142v410"}
                stroke={i % 4 ? "#2b2b36" : "#4b4a59"}
                stroke-width={1}
              />
            )}
          </For>
          <For each={track.performance}>
            {(notes, i) => (
              <For each={notes}>
                {(n) => (
                  <rect
                    x={204 + n.hit * 50}
                    y={162 + i() * 82 - ((n.key ?? 60) - 55) * 0.62}
                    width={score.parts[i()].drums ? 5 : Math.max(5, n.length * 50 - 2)}
                    height={12}
                    rx={3}
                    fill={colors[i()]}
                    opacity={now() < n.hit ? 0.32 : now() < n.hit + 0.13 ? 1 : 0.7}
                  />
                )}
              </For>
            )}
          </For>
          <path d={"M" + (204 + now() * 50) + " 137v420"} stroke="#fff9e9" stroke-width={3} />
        </svg>
        <music src={track} />
      </>
    );
  },
});
