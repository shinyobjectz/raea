owner: the notes raea writes into a project for its agent: raea init's AGENTS.md (apps/cli/src/index.ts; layout.ts for --layout feature), raea project new's (engine/io/workspace) and raea brand's BRAND.md (apps/cli/src/brand.ts); reader: the agent working in that project

## agents_md.footage
# This project

A video edit as a React + TypeScript project, rendered by raea.

- edit.tsx: the composition. Change anything: layout, timing, which component plays when.
- cuts.ts: the clips (`raea cut` writes it, with cuts.json and words.json beside it; re-run it rather than editing
  by hand, or captions and checks lose their timing). It times each clip by its sound: a breath left at every join, long
  pauses, fillers and false starts cut out, each clip's gainDb evening the voices, a jump cut marked for punchIn(i). components/: components you added (`raea make component add`), yours to change.
{{brand}}
{{render}}

## raea (everything there is; import from "raea")

Time: useCurrentFrame() (frames, from 0 inside the nearest Sequence), useVideoConfig() {width, height, fps,
durationInFrames}, interpolate(frame, [in...], [out...], {extrapolateLeft, extrapolateRight: "clamp", easing}),
spring({frame, fps, config}), Easing.bezier(a, b, c, d) / Easing.inOut(...).
Layout: <AbsoluteFill>, <Sequence from durationInFrames>, <Series><Series.Sequence durationInFrames>, <Loop>, <Freeze>.
Media: <Video src startFrom endAt volume playbackRate muted punchIn style>; a take cropped to another shape is placed on its
people: footage/faces.json, when the project has it, says where each face is in each take ({"TAKE": {w, h,
t: [seconds], s: [[[cx, eyeY, faceW, faceH, score], ...] at each t]}, shares of the frame}), else measure it on
the take, never a guess. <Audio src startFrom endAt volume={n | (f) => n} gainDb fadeIn fadeOut>,
<Img src>. Media files import as modules: import take from
"./media/x.mov". Sound: decide what each scene is heard as first (silence, its own sound, effects, music), and make
it as `raea guide sound` says; narration is <Speech text start> from raea/speech. <Mix lufs ceiling> masters the sound.
Words: useWords() -> [{text, from, to}] (frames, the cuts' words), word("phrase") -> the frame it's said,
findPhrase(words, "phrase", {occurrence, edge: "start" | "end"}).
Placement: <Captions said?> (said: each cut's own words) captions in the brand's style; titles go in <Region
name="top" | "bottom" | "center" | "auto" | "full">. Both keep clear of faces and the app's buttons: never type a
text's top or left.
Composition: registerRoot(() => <Composition id component width height fps durationInFrames />).
Not there: React hooks come from "react" (useMemo, useState), not from raea.

## agents_md.code
# This project

A piece made from code and rendered by raea: motion graphics, a 3D scene or a game. There is no footage to cut here.

- The composition is a .tsx of your own (edit.tsx is a starter: replace it). Read the guide for the kind before you
  write it: `raea guide motion` for motion graphics, `raea guide 3d` and then `raea guide bevy` for a 3D scene,
  `raea guide playable` for a playable game (it says where its examples are). A playable's file registers one
  composition a shape (portrait, landscape), since the playable plays whichever is nearest the screen's shape. The
  video ad is that game rendered as it plays itself, never a second composition beside it.
- Look before the full render: its first, middle and last frames (at 0,MID,LAST, drawn as the render line below
  says) take seconds. Look at each one. The subject is whole, in frame and in front of everything; a 3D camera inside
  or behind the set, an edge across the product, or a hard shadow from something out of shot is a fault. Text is
  readable, in the brand's colours.
{{brand}}
{{render}}

## agents_md.brand
- brand/brand.css: the brand's tokens (`raea brand DOMAIN` reads them from its site), loaded with the project's
  Tailwind: `<style>{css}</style>`, css from "./styles.gen". Its colours and faces are the palette, as classes
  (text-brand-accent, bg-brand-surface, text-brand-on-accent, text-brand-ink, brand-1/2/3, font-brand,
  font-brand-body) or --brand-* variables; never a colour from outside it. Size, weight, layout and motion are yours,
  chosen against the brand's own best work.

## agents_md.checked
Each export is checked once as it ends (`raea check`: real faults only, each ERROR with its fix; nothing runs it
  again): fix the ERRORs; a warning is a note for the person. `raea guide` has the craft (`raea guide motion` for
  writing the TSX); `raea help` lists the rest.

## agents_md.render_local
- `raea render edit.tsx -o final.mp4 --manifest render.json` renders (its check kept as final.check.json), and
  `raea render edit.tsx --at 105 -o review/stills/` gives frame 105 to look at.
  {{checked}}

## agents_md.render_farm
- The render tool renders, on the GPU farm: every cut's id in one call (compositions), and its `at` (frame numbers)
  draws frames to look at.
  {{checked}}
- Type is the brand's faces, their files in media/fonts/ and each named in an `@font-face`. A family that isn't
  carried so or on this computer (`fc-list : family`) is drawn in DejaVu Sans: no Mac or Windows fonts here.
- Music and sound effects come only from the `mcp__raea__generate` tool (that full name). When it refuses (no
  credit), the piece has none: never a tone, chord, pad or drone made with ffmpeg or a synth. Say so in your report.

## agents_md.feature
# This project

A video, laid out by feature as a Bevy project is (raea init --layout feature):

- space.json: its name and kind. package.json: raea.plugins, the Bevy, Blitz and raea plugins it uses.
- assets/: its files. `staticFile("x.png")` reads assets/x.png (a media/ folder beside it is read first).
- src/main.tsx: the App, rendered with `raea render src/main.tsx`. It registers the Composition.
- src/<feature>.tsx: one feature each (title, captions, music), its components together; one with work in the App
  each frame also exports its plugin (definePlugin from "raea/app").
- src/shots/: the shots, each a scene component placed in a Sequence. src/screens/: one file per top-level state.
  src/ui/: page parts shared between features.

Never a components/ folder: a feature file holds a feature's components by name.

## agents_md.workspace
# Agents

Run `raea context .` here before any work: the taste, this project's brief.ts and script.ts, its look and the guides
its modes need, in the order to read them. Specs are TypeScript (`export default brief({...})` from "raea/brief").

Where files go (docs/layout.feature):

- compositions/: what renders, a registerRoot <Composition> or a default export; versions are NAME-v2.tsx
- components/: what compositions import; every prop is a component whose props animate it
- assets/: media in (footage, stills, audio, models, fonts) and the brand kit in assets/brand/
- artifacts/: the small React apps posted to the feed
- out/: renders

The workspace's shared/ holds the same five folders for every project: import them as
`@shared/components/desk`, never by a relative path out of this folder.

## brand_md.thin
## The fetch was thin: check this kit in a browser

raea read {{domain}}'s HTML and CSS without running its scripts, and: {{thin}}.
Before styling anything from this kit, open the site in your browser tool (a fetch or browser tool, devtools, a browser MCP), read the live page's computed styles (body background and colour, the h1 and body fonts and sizes, the main button's colours and radius), screenshot the hero, and correct brand/brand.json and brand/brand.css. Mark each value you set by hand in brand.json's `source.by_hand` (e.g. `{"palette.accent": "computed style of the hero button"}`).

## brand_md.thin_said
WARNING: the fetch was thin ({{thin}}). Don't trust this kit as is: read the live site in your browser tool and fix brand/brand.json and brand/brand.css (BRAND.md says how).
