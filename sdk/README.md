# How raea is made

What's in each folder, and the ideas it all rests on. To use raea, read [the README](../README.md); an agent reads [its skill](../skills/raea/SKILL.md).

Footage is cut by its words. `raea add` reads a file once into the space's library; `raea keep 212-240` and the other commands add edits to a log that is never rewritten; and where everything falls in the finished video is worked out from those two each time, so nothing stores it and nothing can drift. `<Cut>` plays the result, and `<Captions>` and `<During of="230-240">` follow its words. `skills/raea/SKILL.md` is all an agent needs to use it.

Everything in the log may be for some videos only, by factors people name (`opening=price`, `size=1080x1080`). A video is what's for it and what's for all of them, so ten videos are one list of picks. A note takes the factors of the video it was left on, and one said again keeps only what the two have in common. That is how it reaches other work in the same space.

A space is a folder with a `raea.db`, and a `space.md` that says who it's for. Its footage is there for all its projects, and a word put right is right for all of them. Each folder in it with a `brief.md` is a project, with a cut of its own; with none, the space is one project. A factor is any name with any value, and there's no list of them: the brief may name some (`type: interview`) or give a choice (`opening: [price, vet]`), and the rest are there because someone used them.

A game is the same thing with no length: `game({ width, height, view })`. `onFrame` moves it, `useKey`, `usePointer`, `onKey` and `onClick` hear the player, and `<model>` shows a `.glb`. Music and effects are files or Tone.js code: `music(8, (Tone) => …)`. `tests/unit/films/crates.tsx` has all of it.

The [audio SDK](AUDIO.md) covers the Tone.js player, sampled instruments, Foley, timing, mixing and MIDI. Extend a score or an effects palette with `--library` or write a player with `sampleBank` from `raea/audio`.

```
raea render FILE.tsx OUT.mp4               a film to a video
raea render FILE.tsx OUT.png --at 0:14     one moment of it
raea play FILE.tsx --record KEYS           a film or a game in a window, keeping what the player did
raea render GAME.tsx OUT.mp4 --input KEYS  the game as it was played
raea help score                            an editable scene with an eight-bar score
raea audio FILE --out FOLDER --stems       print the mix, MIDI and parts of a score
raea foley --library ./props --list        browse a project library alongside the bundled sounds
raea cues FILE --json                      motion changes and cuts in video, or attacks in a sound effect
raea sample FILE --at TIME --seconds S     extract a local audio or video excerpt and compare light voice cleanup
raea foley [SOUND...] --out FOLDER         compare effects, with optional generation and picture preview
raea help sound                            a film and playable example of sound driven by motion
raea help                                  everything that edits a cut
```

`raea serve` answers for a workspace, in the cloud and on a computer of your own alike. A workspace is a folder: each space is a folder in it, and `identities/NAME/identity.md` is who work is for or who and what is in it: its `kind` is brand, person, product or place. A brand is put on work in any space as the factor `identity=NAME` and read in a scene with `useIdentity()`. Any other factor can name one too: with `who: [mara, joe]`, `useIdentity("who")` is whose turn it is. An identity only carries what it's given; spaces are what learn.

| Asked | What it gives |
|---|---|
| `GET /api` | The spaces and their projects, the identities, the jobs |
| `POST /api/SPACE/COMMAND` | Any raea command: `{ "project": "may", "args": ["212-240"], "in": "opening=price" }` |
| `POST /api/stop/N` | Stops a job |
| `GET /api/events` | What changed, as it changes |
| `GET`, `PUT` `/files/SPACE/...` | A file. Writing `space.md`, `brief.md` or `identity.md` is what makes a space, a project or an identity |

On somebody's own computer, `raea generate` is what any script or program calls, with their own keys and nothing of raea's in between. In the cloud a client's own programs ask at `/v1`, with a key made in Settings: [`clouds/api.md`](../clouds/api.md) is all of it, and the door shows it at `/api.md`.

`add` and `render` are jobs: each runs in a process of its own, so one that fails takes nothing with it, and they wait their turn. Turns are the computer's, so a render typed in a terminal waits in the same line. `RAEA_AT_ONCE` says how many go at once. On a computer of your own it only answers that computer.

| Folder | What it holds |
|---|---|
| `sdk/` | The engine, what films are written with, and the `raea` command |
| `skills/` | What an agent reads: `skills/raea/SKILL.md` |
| `zoo/` | Every model, where it comes from and how it's run |
| `ui/` | The one interface, for the cloud and for a computer of your own |
| `deploy/` | What goes where: `cloud/` and `local/` |
| `tests/` | `unit/`, `evals/` (a real job, done by an agent that has only the skill), and `scratch/`, which is never committed |

A folder is made when there's something to go in it.

| Part | What it does |
|---|---|
| `sdk/scene.ts` | Solid to one Three.js scene |
| `sdk/paint.ts` | Boxes, text and pictures to pixels, by Takumi |
| `sdk/water/` | `raea/water`: three-waterworks for seas, coasts, rivers and pools, and our own for water that comes loose, is poured and carries Rapier's bodies (`loose.ts`, its shaders in `loose.wgsl.ts`). Both draw through `onChip` and `onDraw` |
| `sdk/footage.ts`, `sdk/model.ts` | Video and models in |
| `sdk/serve.ts`, `sdk/turns.ts` | `raea serve`, and the turns heavy work waits for |
| `sdk/makers.ts`, `sdk/keys.ts` | Models, whoever has them: made.app, fal.ai, OpenRouter or any address that answers as OpenAI's does, each saying the same four things (what it has, what one would cost, make it, how it's going). And whose key it's asked with: `MADE_API_KEY`, `FAL_KEY`, `OPENROUTER_API_KEY`, or `RAEA_MAKER_AT` and `RAEA_MAKER_KEY`. Behind the door only those in `RAEA_MAKERS` are on raea's account, and a workspace's own go before them |
| `sdk/generate.ts`, `sdk/cast.ts`, `sdk/api.ts` | `raea generate`: which model, priced, made and written down; the identities it goes by; and the same for a client's programs |
| `sdk/ffmpeg.ts` | The only place FFmpeg is called: every file read or written goes through it |
| `sdk/audio/`, `sdk/score.ts`, `sdk/midi.ts`, `sdk/mixer.ts` | Public audio exports, recordings, instruments, performance, MIDI and mix automation |
| `sdk/edit/cues.ts`, `sdk/edit/foley/`, `sdk/edit/library.ts` | Motion and attack cues, editable sound plans and project libraries |
| `sdk/sound.ts`, `sdk/music.ts` | The mixer and its loudness, and Tone.js without a browser |
| `sdk/foley.ts`, `sdk/texture.ts`, `sdk/fragments.ts` | Stateful sound synthesis, listener perspective and optional fitted textures and recorded fragments |
| `sdk/sampler.ts`, `sdk/edit/sample.ts` | Local excerpts, optional speech cleanup, matched listening and pitch-aware accent placement |
| `sdk/edit/cut.ts` | Sources and edits to a timeline: a calculation, with no files |
| `sdk/edit/project.ts`, `sdk/edit/read.ts` | `raea.db`, and what is read into it |
| `sdk/edit/{look,things}.ts` | Shot changes, people and their joints, things, writing and places, seen once per file; `<Cut>` frames on people, checks can ask for all of it |
| `sdk/edit/{listen,tiny,beats}.ts` | Words (Groq where there's a key, TinyASR on this computer where there isn't), whose voice says them, and what else is heard; a song's beats when they're asked for |
| `sdk/edit/automate.ts`, `sdk/automations/` | Small files that take things out, or say what to look at |
| `sdk/edit/review.ts` | What was made and said about it: renders, notes with their before and after, and what they teach the space's next job |
| `sdk/shader.ts` | Shaders written in TSL, on the footage alone or on everything, and what grading is made of |
| `sdk/layout.ts` | Where words land: off the picture, over a face, wrapped unlike the rest |
| `sdk/edit/commands.ts`, `sdk/edit/timeline.tsx` | The same cut for the command line, and for a scene |
| `sdk/stage.ts`, `sdk/input.ts` | One frame at a time, with what the player did in it |
| `sdk/render.ts`, `sdk/play.ts` | The same stage to a file, or to a window and a speaker |
| `sdk/gpu.ts` | The graphics chip |
| `sdk/rays.ts`, `sdk/rays/`, `deploy/engine/rays*` | Light that's followed: `rays.slang` is the one source. `deploy/engine/rays/rays.cpp` runs it on a chip's own ray tracing through [slang-rhi](https://github.com/shader-slang/slang-rhi), by Metal on a Mac and Vulkan elsewhere; where there's none, WebGPU runs what `rays.sh code` made of it. The render's first line says which, and why. Then `clean.slang` cleans a film's light with the network of Intel's [Open Image Denoise 3](https://github.com/RenderKit/oidn), whose numbers are `clean.tza` (Apache-2.0), by WebGPU. On a Mac with a Neural Engine, from macOS 15, the engine runs the network while the graphics chip follows the next frame's light, and the picture never leaves the chip (`deploy/engine/rays/neural.mm`; `neural.py` makes its network). `RAEA_RAYS=chip` leaves the engine out, and `any` the chip's own ray tracing too. `blur` puts what moves in eight places over the time the shutter's open, and each way of light sees one of them; what bends, as a skinned body does, isn't blurred by its bending. Lines are hairs: `pack.ts` makes each a thin tube. A game's light is smoothed instead |
| `sdk/pieces.ts`, `sdk/told.ts` | A film in pieces, each made once, and how two pieces with an effect are known to be the same |
| `sdk/frames.ts`, `deploy/engine/frames.cpp` | Footage and the finished film stay on the chip: Three.js draws straight on the video decoder's and encoder's own frames |

raea runs on [Bun](https://bun.sh). `bun install` is the whole setup, with FFmpeg on the path; `bun run check` checks the format, the types and every test, and `bun run format` puts the format right. A server needs no screen or speaker; `RAEA_VIDEO_DEVICE=/dev/dri/renderD128` reads and writes video on an Intel chip, with `intel-media-va-driver-non-free` and `libmfx-gen1.2` installed.
