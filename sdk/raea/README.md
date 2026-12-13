# raea

raea's TypeScript SDK for video, motion and games: React components and hooks for time, rendered by raea's engine
(Bevy, with a JavaScript runtime inside it) instead of a browser. Its API is familiar to anyone who has written React
video, so agents write it fluently, and it is raea's own work, built from its own written spec.

```tsx
import { AbsoluteFill, Composition, interpolate, registerRoot, useCurrentFrame } from "raea";

function Title() {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ background: "#000", color: "#fff", fontSize: 120, opacity }}>Hello</AbsoluteFill>;
}

registerRoot(() => <Composition id="title" component={Title} width={1920} height={1080} fps={30} durationInFrames={90} />);
```

```sh
raea render title.tsx -o title.mp4
```

## What raea adds

- Time anchored to words in a transcript (`word()`, `findPhrase()`), so cues follow the speech when the cut moves.
- Games as a pure step from input to state (`useGameState`, `useInput`, `useGameEvents`): played live, rendered from a
  logged play, the same pixels.
- 3D and an ECS world in the same tree, drawn by Bevy (`raea/3d`, `/ecs`); see the raea skill's 3D guide (skills/raea/3d.md).
- Sound made on your Mac as values: `Tone.tokensynth()` instruments for music and `sao()` foley, cached by prompt,
  seed and settings; `raea make sounds` fetches open sample libraries for a Tone.js `Sampler`.
- The same code renders on the Mac and the iPhone.

## Layout

- `spec/motion.feature`: the behavioural spec.
- `conformance/`: tests written from the spec (`bun test conformance`); `raea test FILE...` runs them on the
  engine's own runtime.
- `src/`: the umbrella. `prelude.ts` is `raea`; each other file is a `raea/<module>` entry point re-exporting the
  package that holds its code (sdk/tsconfig.base.json maps each name); `native-calls.ts` is generated.
- `bench/`: fixtures and their checks (`bench/bevy/` holds the 3D fixtures and their render-against-play check).
- `library/components/`: the component library `raea make component` searches and copies.
- `docs/`: notes on the plugin catalog (`bevy-plugins.md`), speech, ML, views, clips and grasp guides. What of Bevy a
  composition reaches is docs/sdk-coverage.md, made by `tools/sdk-coverage`.
- `tools/`: golden-frame checks (`golden.sh`, `golden-av.sh`) and `media-vs-ffmpeg.sh`.

The raea app's agent learns the SDK from `skills/raea/motion.md` and `motion/*.md`, its guide for writing compositions.
