# Render Anything Audio

Use `raea/audio` in a film, a game or a standalone score. It ships inside the Render Anything 0.3.2 SDK. The default instruments use Tone.js. The optional `raea/audio/kit` import adds recordings. The CLI uses the same JavaScript and TypeScript code, a native Web Audio host and FFmpeg. Neither a Python environment nor a model download is needed for these examples.

```sh
raea help score > score.tsx
raea audio score.tsx --out session --stems
raea render score.tsx film.mp4
raea page score.tsx page
raea help sound > motion.tsx
raea render motion.tsx effects.mp4
```

The [score scene](help/score.tsx) draws the actual performance of an eight-bar cue. [Motion](help/sound.tsx) includes an interactive tear. Try `raea play motion.tsx --in play=paper`. `raea help audio` gives a shorter working guide anywhere the CLI is installed.

For a smaller example, [hear one phrase with two voices](https://renderanything.ai/docs/audio) or [download the editable starter project](https://renderanything.ai/docs/listen/starter.zip). It includes a harp sample, two door effects and a decoder for raw PCM. Replace the files and update `props/library.json` to try your own recordings.

In a browser, Play keeps the opening frame in place while an audible film prepares its mix. You can still scrub or choose Mute to watch right away. Games mix as they run.

## What ships

| Source | Contents | How to use it |
| --- | --- | --- |
| `raea/audio` | Six pitched synth patches, synthesized percussion, an editable score, a mixer, MIDI export, a sampler and procedural materials | Import only what you need. The main `raea` module also exports these helpers. |
| `raea/audio/kit` | 115 individual performances in 20 recorded voices, about 2.56 MB including indexes and credits | Pass `kit` as the player or build a variation from `recordings`. Only pages that import the kit carry these files. |
| `raea foley` | 769 named effects using 2,591 cuts, descriptions and compact timing and material data in about 22 MB | `raea foley --list` lists names, actions and variations, and `raea foley --list door wood` those nearest to some words. Use a finished take or an extracted material in a scene. The palette stays off the page. |

These are starting sounds. Each project can expand or replace them. MIDI exports notes and performance controls. A receiving DAW supplies the actual instruments. The kit is not a complete General MIDI sound set.

## Write one score for picture, audio and MIDI

Save this as `phrase.ts`. Run `raea audio phrase.ts --out phrase --stems`.

```ts
import { scoreMusic, type Score } from "raea/audio";

const score: Score = {
  bpm: 120, seconds: 4,
  markers: [{ at: 2, name: "Reveal" }],
  parts: [
    { id: "Low", voice: "bass", program: 38, level: 0.75,
      phrases: [{ at: 0, repeat: 2, every: 4, notes: [
        { at: 0, key: 38, length: 1.2 },
        { at: 1.5, key: 45, length: 0.3, velocity: 0.72 },
        { at: 2.75, key: 41, length: 0.55 }
      ] }] },
    { id: "Air", voice: "pad", bus: "Room", level: 0.6,
      phrases: [{ at: 2, notes: [57, 60, 64].map(key => ({ at: 0, key, length: 4 })) }] },
    { id: "Kit", drums: true, phrases: [
      { at: 0, repeat: 8, every: 1, notes: [
        { at: 0, key: 36 }, { at: 0.5, key: 42, velocity: 0.48 }
      ] }
    ] }
  ],
  mix: [
    { target: "Room", effect: "reverb", amount: 0.22 },
    { target: "master", effect: "dip", points: [[6, 0], [8, 1]] }
  ]
};

export default scoreMusic(score, undefined, ({ key, repeat }) =>
  key === 42 ? { shift: 0.012, strength: repeat % 2 ? 0.8 : 1 } : undefined
);
```

- `Score` describes the written notes. Position and length default to beats. Set `clock: "seconds"` on a part for picture time. `bar` is in quarter notes and defaults to four. Score duration and marker positions are seconds. A phrase can repeat, transpose or name a take.
- `performPart(score, part, take)` expands the phrases. The optional take sees the original note, phrase, repeat, tags and clock. It can shift a hit in seconds, scale strength and gate, or supply a color to a custom player. `track.performance` holds the result. `mute`, `solo`, `level`, `pan` and an optional level `envelope` belong to each part.
- In a `.tsx` scene, use `export const track = scoreMusic(...)` next to the default film. Mount `<music src={track} />` to sit under speech or `<sound src={track} />` for an independent layer. `raea audio scene.tsx` prints the track itself. A film can add speech, effects and its own loudness target afterward.
- `raea audio` also accepts a default `Score`, JSON score or `music(seconds, write)`. It writes a 48 kHz stereo `mix.wav` and `audio.json` with loudness and sample peak. By default it limits peaks. `--lufs=-16` requests a target. A nonempty destination gets a new subfolder.
- A score adds `score.json` and `score.mid`. `--stems` adds 32-bit float WAVs after part inserts, level and pan, before shared buses and mastering. Stems use the same resolved notes. For repeatable custom instruments keep any random variation in the take or seed it per part. Shared effects and limiting can change the sum.
- `scoreMidi(track)` preserves the resolved performance. `scoreMidi(score, take)` interprets the written notes. Either call produces a Type 1 file at 960 ticks per quarter note. A conductor track carries tempo, meter and markers. Each audible part with keys has a track. Program numbers are zero-based. Percussion shares channel 10. After 15 melodic channels new parts share channels. Unpitched gestures, recordings, synth settings, bus effects and JavaScript stay in the original project. Keep your source files alongside the exported score.

## Add instruments and samples

```ts
import { sampleBank, scoreMusic } from "raea/audio";
import { kit, recordings } from "raea/audio/kit";
import low from "./keys/low.flac";
import high from "./keys/high.wav";
import tap from "./desk.wav";

const play = sampleBank({
  reed: [
    { src: low, root: 48, tune: -4, release: 0.2 },
    { src: high, root: 60 }
  ],
  desk: tap,
  snare: [tap, ...recordings.rim]
}, kit);

export default scoreMusic({
  bpm: 104, seconds: 2,
  parts: [
    { id: "reed", phrases: [{ at: 0, notes: [{ at: 0, key: 55 }, { at: 1, key: 62 }] }] },
    { id: "desk", clock: "seconds", phrases: [{ at: 0, notes: [{ at: 0.9 }] }] }
  ]
}, play);
```

You can also pass `--library ./props` to `raea audio` with a JSON score or any scored track. It reads the same [folders and maps](#expand-the-effects-library) as Foley. A map entry may include `root`, `tune`, `oneShot` and `release` for pitched playback. For example, `{"reed":{"files":["key.wav"],"root":60}}` maps one recording across a keyboard. Used credits are written with the mix. In code, `track.withSamples({ reed: { src: low, root: 48 } })` overlays a new player on an existing performance without choosing a new take.

A note’s `voice` wins over the part’s voice. Otherwise a drum part uses common MIDI key mappings and a melodic part uses its id. The first bank handles names it knows and passes other notes to the next player. The last fallback is `synth`, which plays a keys patch for an unfamiliar name. Supply a different `Instrument` to choose your own behavior.

| Family | Voice names |
| --- | --- |
| Tone synths | `keys`, `bass`, `sub`, `lead`, `pad`, `pluck` |
| Recorded notes | `felt`, `pluck`, `glass`, `tick`, `bow`, `cello`, `solo`, `pizzicato` |
| Recorded drums | `kick`, `body` (also `snare`), `edge`, `tap`, `rim`, `closed` (also `hat`), `open`, `ride`, `crash`, `china`, `rack`, `floor` |

A plain file plays once. Give a zone a MIDI `root` to follow pitch and note length. Set `oneShot` explicitly to change that. The closest root wins, then the nearest `velocity` layer. Equivalent takes rotate. `tune` is a correction in cents, `level` a linear gain and `release` in seconds. `attack` on a zone specifies seconds of lead-in at the original pitch. A `region` holds `from`, `to` and `accent` in decoded frames. A pitched sample’s lead-in changes with its playback speed. The bank places the accent on the hit, skipping the part before time zero.

Import WAV, MP3, M4A, Ogg, Opus, FLAC or AAC directly. Browser support depends on the codec. For another format, append `?audio` to import it as an asset. A JavaScript decoder can return a mono 48 kHz `Float32Array` or `{ channels: [left, right], sampleRate }`. For example, a little-endian mono float recording can be loaded on a little-endian device like this.

```ts
import { sampleBank, sampleBytes } from "raea/audio";
import data from "./gesture.f32?audio";

const play = sampleBank({
  gesture: { src: async () => new Float32Array((await sampleBytes(data)).buffer) }
});
```

`music(seconds, Tone => …)` gives you the full Tone.js graph. For a score, an `Instrument` receives `(Tone, out, notes, part)` once per audible part. Connect to `out` to keep automation, routing and panning. Use `hit` and `length` in seconds, or `start` and `skip` for a recording with an authored `attack`. A polyphonic instrument can play chords at a single instant.

## Shape a mix

A lane targets a part id, a shared `bus` or `master`. Keep those names distinct. Inserts run in written order within each stage. Points are `[time, depth]`, in beats unless the lane specifies `clock: "seconds"`. Choose `linear`, `smooth` or `hold`. `amount` scales the curve. `enabled: false` gives zero depth.

- `highpass` and `lowpass` change the band of sound. `drive` adds saturation and `width` changes the stereo image.
- `echo` and `reverb` mix in delayed or reflected sound. `gate` pulses with the music and `dip` lowers the level. Leave room in the score for a tail.
- `mixAmount(lane, seconds, bpm)` reads the same curve for a visual. `mixRack(context, output, lanes, time, inserts)` exposes `input(bus, part)`, `edit`, `bypass` and `dispose` for custom players. The fourth argument of `scoreMusic` takes a map of custom insert names to functions, each given the input, output, automation helper and mix clock.

## Direct Foley from a picture or a sentence

```sh
raea foley --list
raea foley --note "ceramic cup set down on a wooden table" --at 0.65 --takes 3 --out cups
raea cues shot.mp4 --json
raea foley --on shot.mp4 --note "soft coat brushing a sleeve" --set distance=2 --set panEnd=0.5 --takes 2 --stems --out coat
raea foley --replay coat/foley.json --take 2 --out revision
```

`cues` reports cuts and local motion changes from the picture, or attacks in a sound file. A reversal may be a bounce or just camera motion. Use a known event in your scene when that gives a better time. `--on` takes silent motion into account. `--note` and repeatable `--set key=value` describe whatever matters to the scene. Choices, labels, references and timing estimates are suggestions. An agent can keep working without a review or a score threshold.

Try `--set sound=Rain` for a named sound, `--set avoid=squeak` to disambiguate a bounce or `--set bed=none` to leave space. Weight and force are separate. `pan`, `distance` in metres, `width`, `travel`, `panEnd` and `distanceEnd` shape perspective. `--layer "0.8s Key press"` adds a separate event. `--set scene=solo` isolates the foreground. `--set scene=manual` keeps layers you specify. A plan or StoryDB can supply other readings of a moment through `--story plan.json` or `--story story.db --work ID`.

The output includes a listening page, WAVs, source credits and an editable `foley.json`. A full-shot draft already starts at the picture origin. Replay the plan without the picture. `--stems` adds the separate voices. A different `--palette palette.json` replaces the core bank. `RAEA_SA3` can point to an independently installed compatible generator. `--palette builtin` selects the included renderer explicitly.

### Expand the effects library

```sh
raea foley --library ./props --library ./outdoors --list
raea foley --library ./props --set sound=Latch --takes 2 --out locks
raea foley --library ./props --replay locks/foley.json --out locks-edit
```

Use a folder of recordings, a single file or a JSON map. A folder is scanned recursively by filename unless it has a `library.json`. Give the same flags in the same order on replay. New names extend the palette, and a later entry can replace an existing name. Keep library paths and names stable for existing plans. Only selected recordings decode. A map can point to any sound or video the local FFmpeg understands. Paths are relative to the map.

```json
{
  "Latch": {
    "files": ["latch-light.wav", "latch-heavy.flac"],
    "tags": ["metal", "door", "closing"],
    "action": "shut",
    "gainDb": -3,
    "credit": "Field recordings by the production team"
  },
  "Night air": { "files": ["wind.wav"], "action": "bed" },
  "Soft button": "button.wav"
}
```

The optional `action` selects a performance such as `hit`, `shut`, `step`, `roll`, `rub`, `flow`, `sweep` or `bed`. Names and tags are open. An `attack` in seconds can replace onset detection. Add a per-sound `credit` or place `CREDITS.txt` next to the map.

## Fit recordings or drive a material

```sh
raea sample take.mov --at 0:14.5 --seconds 2 --out excerpt
raea foley a.wav b.wav --with reference.wav --out audition
raea foley fabric.wav --fragments --out fabric
```

`sample` keeps the raw excerpt, a lightly cleaned voice alternative, a matched listening page and `sample.json`. The voice treatment reduces rumble and steady noise. It cannot isolate a speaker from every background. `suggestRegion`, `cleanVoice`, `matchSamples` and `sampleSlice` also work on PCM. `sampleSlice` resamples a mono region in semitones and returns its adjusted accent.

For a recording, compare `accent`, `peakAt` and `attacks` and listen for the intended action. `--with` can guide the choice of takes within a material. Cached YAMNet labels add another clue. `--seen` opts into downloading the listener. `--material` suggests a recipe. `--texture` suggests tone controls. `--fragments` and `--contacts` embed portions of the original recording in a reusable material.

```tsx
<sound src={hit} align={{ at: 36000, accent: 2400 }} />
<sound src={foley("cloth")} drive={{ motion: speed(), pressure: grip() }}
       space={{ pan: x(), distance: metres(), occlusion: 0.2 }} />
```

`align`, cue times and excerpt regions use 48,000 samples per second. In the first line the audible accent lands 0.75 seconds after mounting, even with 50 ms of lead-in. Use `start` in seconds to skip into a file. For moving materials keep the source mounted. `drive` controls motion, pressure, flex, pitch, detail and progress. `space` controls pan, distance, room, occlusion and optional travel delay. Try `cloth`, `roll`, `tear`, `impact`, `rain`, `siren` or your own `Material`. For tearing, advance `progress` only as new fibres break.

## Recording credits

The instrument notes and hits are CC0 recordings. See [VCSL](audio/kit/SOURCES.txt), [VSCO 2 Community Edition](audio/kit/STRINGS.txt) and [Virtuosity Drums](audio/kit/DRUMS.txt). The [Foley credits](audio/foley/CREDITS.txt) include edited excerpts from *365 Sound Actions v2.1* by Alexander Refsum Jensenius and Jinyue Guo, fourMs Lab, University of Oslo, under CC BY 4.0, and CC0 Freesound recordings. Preserve the relevant attribution with a published result. For added libraries, use recordings you have rights to use and keep their credits with the project.
