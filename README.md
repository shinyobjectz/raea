<p align="center">
  <a href="https://renderanything.ai"><img src=".github/readme/banner.webp" width="100%" alt="Render Anything. Make more. Learn faster. Videos, graphics and games, with your AI agent."></a>
</p>

<p align="center">
  <a href="https://trendoday.com/github/repo/shinyobjectz/raea"><picture><source media="(prefers-color-scheme: dark)" srcset="https://trendoday.com/badge/github/repo/shinyobjectz/raea.svg?source=github-lang-typescript&amp;date=2026-12-30&amp;theme=dark"><img src="https://trendoday.com/badge/github/repo/shinyobjectz/raea.svg?source=github-lang-typescript&amp;date=2026-12-30" width="342" height="54" alt="#1 on GitHub Trending for TypeScript, 30 December 2026"></picture></a>
  <a href="https://trendoday.com/github/repo/shinyobjectz/raea"><picture><source media="(prefers-color-scheme: dark)" srcset="https://trendoday.com/badge/github/repo/shinyobjectz/raea.svg?source=github-trending&amp;date=2026-12-29&amp;theme=dark"><img src="https://trendoday.com/badge/github/repo/shinyobjectz/raea.svg?source=github-trending&amp;date=2026-12-29" width="249" height="54" alt="#5 on GitHub Trending, 29 December 2026"></picture></a>
  <br>
  <a href="https://trendshift.io/repositories/338946"><picture><source media="(prefers-color-scheme: dark)" srcset="https://trendshift.io/api/badge/trendshift/repositories/338946/daily?language=TypeScript&amp;theme=dark"><img src="https://trendshift.io/api/badge/trendshift/repositories/338946/daily?language=TypeScript" width="250" height="55" alt="#1 TypeScript repository of the day on Trendshift"></picture></a>
  <a href="https://trendshift.io/repositories/338946"><picture><source media="(prefers-color-scheme: dark)" srcset="https://trendshift.io/api/badge/trendshift/repositories/338946/daily?theme=dark"><img src="https://trendshift.io/api/badge/trendshift/repositories/338946/daily" width="250" height="55" alt="#4 repository of the day on Trendshift"></picture></a>
</p>

<p align="center">
  <a href="#get-it"><b>Install</b></a> ·
  <a href="https://renderanything.ai">Website</a> ·
  <a href="https://renderanything.ai/docs">Guide</a> ·
  <a href="https://renderanything.ai/4k-render-benchmark">Benchmark</a> ·
  <a href="https://github.com/shinyobjectz/raea/releases">Releases</a>
</p>

**Render Anything makes videos, ads, motion graphics and games on your own computer.** Your AI agent does the editing, and you say what to change. The engine and its command are called `raea`.

The picture above is a film it drew: 180 frames in 0.8 seconds, from [one file of code](.github/readme/banner.tsx).

## Get it

Mac (Apple silicon) and Linux (x86_64):

```sh
curl -fsSL https://raea.io/install | sh
```

Windows 10 and 11, in PowerShell:

```powershell
irm https://raea.io/install.ps1 | iex
```

It's free and needs no account. Claude Code, Codex and other agents that can run a command learn how to use it from the skill that comes with it. Then ask for something:

> Cut these clips into a 15-second ad with captions. Try three openings, in 9:16 and 1:1.

On Linux, sandboxed renders and scene checks can use NVIDIA card, control and UVM device nodes. Set `RAEA_NVIDIA=0` to hide them in Bubblewrap. Hosted workspaces require an explicit `RAEA_NVIDIA=1`. The driver and its Vulkan libraries must already be installed. If VAAPI encoding fails its probe, raea tries NVENC and then software encoding.

Linux uses the system's FFmpeg, and its sound for music: `sudo apt install ffmpeg libasound2t64 libpipewire-0.3-0`. Used raea before? [See what changed](#coming-from-02).

## Every version, in one place

<p align="center"><img src=".github/readme/app.webp" width="100%" alt="24 versions of an ad for a made-up drink in one grid: four openings, two lengths and three shapes, with one playing and a comment beside it"></p>

`raea serve` opens your work in the browser.

- **Cut by the words.** raea hears who says what. Your agent picks lines, not timecodes, and captions follow when the cut changes.
- **One cut, every version.** Openings, offers, lengths and sizes share it, so one change reaches them all.
- **Comment on the picture.** Pause, point and write. Your agent answers with what it was and what it is now.
- **See what works.** Find what the best posts in your field have in common, and put it in the next brief.

## Fast where campaigns are slow

<p align="center"><img src=".github/readme/speed.png" width="100%" alt="Making all 12 ads: Render Anything 36.5 seconds, Remotion 12 minutes 8, HyperFrames 14 minutes 22. Changing the price in all 12: 7.9 seconds, 12 minutes 9 and 13 minutes 33."></p>

Campaigns repeat themselves: the same footage under a different opening or price. Render Anything makes each part once and uses it in every ad that has it, so it draws 2,062 of the campaign's 12,084 frames. You don't set anything up.

These are each tool's own render command on an M5 Pro. A script made for one campaign could have the others share parts too. [The benchmark](https://renderanything.ai/4k-render-benchmark) says how it was measured and where it won't help.

## A film is code

<p align="center"><a href=".github/readme/flight.tsx"><img src=".github/readme/flight.webp" width="100%" alt="Pip, a black cat in flying goggles, winks and rolls a little red plane upside down through the clouds."></a></p>

Pip gives you a wink. Now watch the wingtips. As the plane rolls, the camera pulls back to keep them in frame. Both moves follow the same number, `progress`, which goes from 0 to 1 between frames 14 and 82.

```tsx
const progress = roll === "off" ? 0 : ramp(frame, 14, 82);
const wide = sin(PI * progress) ** 2;
camera.position.set(0, 2.3, 12.8 + 10 * wide);
plane.rotateX(-2 * PI * easeInOut(progress));
```

**Try it yourself.** Save [flight.tsx](.github/readme/flight.tsx). That one file draws everything from Pip’s goggles to the clouds. Run these commands in the same folder to make the film above, then a second take that keeps the wink and skips the roll.

```sh
raea render flight.tsx flight.mp4 --in rays=on
raea render flight.tsx cruise.mp4 --in rays=on,roll=off
```

A scene can mix text, footage, sound and 3D using [Solid](https://www.solidjs.com) and [Three.js](https://threejs.org). Run `raea page flight.tsx` to see your changes as you save. Try changing the red paint to `#6236ff`.

<details>
<summary>Web pages, games and video export</summary>

- `raea page flight.tsx site` builds a website that plays the scene directly in the browser.
- Save [the sample game](sdk/help/game.tsx) as `game.tsx` and run `raea play game.tsx` to play it in a window.
- `raea render scene.tsx ad.mp4 --all` renders every version and size in a [project](https://renderanything.ai/docs/versions).

Video export runs on your GPU without a browser. On Macs and on Linux with Intel graphics, video stays on the GPU from the source footage to the finished file. Other systems use FFmpeg, which takes longer.

</details>

### Checking a render

Run `raea check scene.tsx --in rays=on --json` with the same factors you plan to render. If a visible object or material is incompatible with ray tracing, the check reports the first affected frame, object, material and backend. Use a supported material or disable rays in the film. Changing the video encoder cannot fix an unsupported shader.

### Render cache and reproducibility

`--in` selects a variant. `--all` expands the selected combinations and sizes. A PNG with `--at` draws the requested moments directly. For video, raea saves completed pieces of up to two seconds in the space’s `.pieces` folder, or in per-user temporary storage for a standalone scene. Rerun an interrupted command to reuse completed pieces, even with a different output filename. Temporary storage may be cleared.

Identical pages and footage can be shared across variants. A 3D piece also depends on the scene, cut, selected factors, CSV values, identity data and ray setting. Imported files and fonts use their paths, sizes and modification times. Some direct file and environment reads disable reuse. For external inputs or a fresh comparison, use `raea render scene.tsx out.mp4 --no-cache`. It works with `--all` and leaves saved pieces alone. Compare decoded frames on the same hardware. GPU drivers and the hardware or FFmpeg encoder can affect output.

### Real light, when you want it

Park the plane and look under the wheels. On the left, the floor is plain blue. On the right, the wheels cast soft shadows and the propeller reflects in the floor.

<p align="center"><img src=".github/readme/parked.webp" width="100%" alt="The same parked plane with the same camera and lights. Ray tracing on the right adds shadows and reflections of the wheels, wings and propeller on the blue floor."></p>

The camera, lights and materials stay put. The second command sets `rays: true` in [the same scene](.github/readme/flight.tsx), so raea traces the light as it bounces between surfaces.

```sh
raea render flight.tsx standard.png --at 0:00 --in parked=yes
raea render flight.tsx traced.png   --at 0:00 --in parked=yes,rays=on
```

Ray tracing takes longer, so try a single frame before rendering a whole film. The [ray tracer](sdk/rays/rays.slang) is written in [Slang](https://shader-slang.org). The same source runs on the chip's own ray tracing where it has it, through Metal on a Mac and Vulkan on Windows and Linux, and on WebGPU everywhere else. Then a network from Intel's [Open Image Denoise](https://github.com/RenderKit/oidn), which comes with raea and runs on any of them, cleans each frame.

### Music and Foley

[Render Anything Audio](https://renderanything.ai/docs/audio) comes with the SDK. A score can drive a film, a game or an editable MIDI file. Try an [eight-bar score](sdk/help/score.tsx) with five parts, or [follow motion](sdk/help/sound.tsx) with a continuous sound.

```sh
raea help score > score.tsx
raea audio score.tsx --out session --stems
raea render score.tsx score.mp4
raea foley --note "ceramic cup on a wooden counter" --takes 3 --out cups
```

Bring your own instruments and effects. Add folders with `--library`, map files to voices with `sampleBank`, or write a custom Tone.js player. The [audio SDK guide](sdk/AUDIO.md) covers recording credits, sample-accurate timing and extending the kit.

## Use it with an agent, or in your product

For an agent that speaks MCP:

```sh
claude mcp add raea -- raea mcp     # Claude Code
codex mcp add raea -- raea mcp      # Codex
```

In your own product, call `raea render`. A scene can read its text, prices and sizes from a table, so one file makes them all. Approving, sharing and sending stay with a person.

Teams who want to make, compare and approve together in the cloud can [ask for access](https://renderanything.ai).

### Workspace language

Under Settings → People, open your profile and choose System, English or 简体中文. System follows the first browser language and selects Simplified Chinese for zh, zh-CN or zh-Hans. The choice stays in this browser. Shared project names, posts and comments stay as written.

## Coming from 0.2

Run `raea migrate [FOLDER]` to find old imports, React scenes, commands and project files. The scanner reads source without running or rewriting it. It skips links, build outputs and files over 1 MiB. Use `--json` for file and line numbers. Exit codes are 0 for no findings, 1 for migration work and 2 for a scan error.

The Mac download for 0.3.2 is about 80 MB, including the audio libraries. The same 10-second ad takes 2.1 seconds to render on 0.3 and 5.3 seconds on 0.2.

It can't run projects made with 0.2 or earlier, which are written in React. The installer puts 0.3 in the old one's place and leaves your projects alone. To go back:

```sh
curl -fsSL https://raea.io/install | RAEA_VERSION=0.2.0 sh
```

Some things are only in 0.2: the desktop app, moving parts of a 3D scene by hand, the drag-and-drop timeline, Bevy plugins and Blender, playable ad exports, and searching your own folders and Apple Photos by picture. Its code is on the [`raea-0.2`](https://github.com/shinyobjectz/raea/tree/raea-0.2) branch.

## Work on it

```sh
bun install
bun run check          # the format, the types and every test
bun sdk/cli.mjs help   # the raea command
```

It needs [Bun](https://bun.sh) and FFmpeg. [How raea is made](sdk/README.md) says what's in each folder. Found something wrong? [Tell us](https://github.com/shinyobjectz/raea/issues).

The licence is [FSL-1.1-ALv2](LICENSE): use it for anything but a competing product, and each version becomes Apache 2.0 after two years.
