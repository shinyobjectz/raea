# A game that listens (raea/hear) and words by meaning (raea/meaning)

docs/hear.feature has the scenarios; Death Pitch (Raea/death-pitch) is the worked example.

## Hearing

```tsx
import { heard, mic, said } from "raea/hear";

function step(s: S, input: FrameInput, frame: number): S {
  for (const phrase of heard(input)) s = judge(s, phrase); // the phrases whose turn ended on this frame
  if (said(input, "next slide")) s = next(s);              // words in order, any case, any punctuation
  const quiet = !mic(input).speaking;                       // {ready, speaking, level?, off?}
  return s;
}
```

Importing raea/hear is what asks for the microphone. When the game plays live, raea starts `raea voice` beside it
(Silero for the turns, Parakeet for the words, on this computer; about 800 MB of models fetched the first time) and
each frame gets what it heard as marked keys, the way gamepads arrive:

| key | means | on |
|---|---|---|
| `Heard:WORDS` | a phrase, its turn over | the frame it arrived |
| `Mic:ready` | models loaded, microphone open | every frame from then |
| `Mic:speaking` | the person is speaking | every frame until their turn ends |
| `Mic:-37.5` | loudness in dBFS, as it last came | every frame once known |
| `Mic:off` | the listener ended | every frame from then |

They go into `raea play --input-log`, so `raea render --input LOG` replays the same words on the same frames. A
scripted input does the same with no microphone: `{"300": {"keys": ["Mic:ready", "Heard:we sell to ghosts"]}}`.

- `RAEA_HEAR_FROM=FILE.wav`: a recording in the microphone's place, read at the pace it was spoken (checks).
- `RAEA_HEAR_PAUSE=MS`: the silence that ends a turn. `RAEA_HEAR=0`: never listen. `RAEA_BIN`: the raea that listens.
- A turn's words arrive when the turn ends (a pause), so a phrase lands half a second or so after it's said. Fold
  `mic(input).speaking` in for anything that reacts while the person talks.
- A game that speaks (raea/speech) through speakers hears itself: drop what's heard while its own line plays, or ask
  for headphones.

## Meaning

```tsx
import { similar } from "raea/meaning";
const [[cfo, planet]] = similar(["we cut costs in half"], ["unit economics", "the environment"]);
```

EmbeddingGemma 2 (q8, CPU) through the `text.similar` and `text.embed` native calls. The same words always give the
same numbers, so a step may use them; each text's vector is kept for the process. The cosines don't span 0-1:
unrelated short phrases sit around 0.55-0.68, related ones 0.73-0.9 (docs/hear.feature HR5). Map a hit from the
range you measure, per kind of target.

## Under the hood

- runtime/live/src/hear.rs: the listener (a `raea voice` child) and the frame's marked keys; lib.rs adds them beside
  the gamepads in `step_inner`, so `played_keys` logs them.
- sdk/app/src/games.ts `wireKeys`: the keys made `heard` and `mic`; sdk/app/src/clock.tsx `FrameInput` types them.
- runtime/calls/src/text.rs: `text.embed`, `text.similar` (EmbeddingGemma 2 through raea-sys-columns' gemma.rs).
- sdk/raea/src/hear.ts, sdk/raea/src/meaning.ts: the SDK.
