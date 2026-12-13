// The first version of a deliverable on the feed's host (docs/craft-system.md, F and phase 3's Make stage): once its
// storyboard is approved, the Director writes the composition from the brief, the board and the picked ## Direction,
// starting from the direction's own frame (its palette, type and layout, its fonts carried in fonts.gen.ts), and raea
// renders it. A render raea refuses goes back to the model with the refusal, twice at most. Each piece gets its own
// folder in its channel's project (projects.ts piecesDir, under raea.root), so versions (NAME-v2.tsx, ...) sit beside it.
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { askText, context, run } from "./director.ts"
import { nextName, render, RENDERS } from "./make.ts"
import { piecesDir } from "./projects.ts"
import { playLive } from "./play.ts"
import { beatCut, beatsOf, cut, faceOf, lengthOf, listed, numbered, screens, spoken, toneOf, transcribe, wanted, type Shot } from "./take.ts"
import { writeUntilItRenders } from "./write.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const MEDIA = path.dirname(RENDERS)
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "piece"

const COMPOSE = `You are the Director on this raea project, now making the first version of the deliverable named below. Write its composition: one complete .tsx file in TypeScript and React with raea, following the approved storyboard scene by scene and the brief's ## Direction (its palette, type, layout and camera). The direction's own frame is given as a starting point for the look; build the piece out from it. The guides below are how raea compositions are written; follow them and the craft floor.

Answer in exactly this form:
THOUGHT: how the piece is built, two or three sentences
REPLY: one or two plain sentences to the person about this first version
\`\`\`tsx
the whole .tsx file
\`\`\`

Rules:
- One registerRoot with one Composition whose id is lowercase letters, digits and hyphens ("night-market"), never underscores: the size from the deliverable's aspect (16:9 is 1920x1080, 9:16 is 1080x1920, 1:1 is 1080x1080), 30 fps, durationInFrames from its length.
- Start with: import { fonts } from "./fonts.gen"; and render <style>{fonts}</style> once at the root, so the direction's typefaces load. Use the direction's families by name in fontFamily.
- Hooks (useCurrentFrame, useVideoConfig) only inside a component's body, never at the top of the file.
- Each scene is a <Sequence> at its frame. Everything that moves reads useCurrentFrame() (interpolate, spring); never timers, Date or Math.random.
- No images or video files: the picture is built from type, shape, colour, gradient and motion. Scenes with "on screen" descriptions get a built visual of that subject, framed close, not empty space.
- Narration: each scene's narration line as <Speech text="the line" start={FROM} /> inside its Sequence, where FROM is that Sequence's own from (start counts the composition's frames, not the scene's), and that line on screen as a caption. A scene whose narration is "—" has none. Foley or ambience: <Audio src={sao("a short plain prompt", { seconds: N })} volume={0.4} /> at most two. End the root with <Mix lufs={-14} />. That is all the sound: no Tone, no synths, no instruments.
- Import only what raea exports: AbsoluteFill, Audio, Composition, Mix, Sequence, Easing, interpolate, registerRoot, sao, spring, useCurrentFrame, useVideoConfig; and Speech from "raea/speech".
- Text fits its box at its size; nothing overlaps; nothing holds still for three seconds.`

/** The picked direction's frame TSX (fonts kept apart): its path from the brief's ## Direction `frame:` line. */
function directionFrame(brief: string): { tsx: string; fonts: string } | undefined {
  const frame = brief.match(/^## Direction\n[\s\S]*?^(?:- )?frame:\s*(\S+)/m)?.[1]
  const file = frame && path.join(MEDIA, frame.replace(/\.png$/, ".tsx"))
  if (!file || !existsSync(file)) return undefined
  const src = readFileSync(file, "utf8")
  const m = src.match(/^const fonts = (".*");$/m)
  return { tsx: src.replace(/^const fonts = .*;$/m, 'import { fonts } from "./fonts.gen";'), fonts: m ? (JSON.parse(m[1]) as string) : "" }
}

/** A new piece's folder in its channel's project, with the direction's fonts in it, and the direction's frame. */
async function pieceDir(a: { project: string; brief: string; deliverable: string }) {
  // the stamp keeps its renders apart from another piece of the same name (renders are named by their file)
  const stamp = `${slug(a.deliverable.split(" · ")[0])}-${Date.now().toString(36)}`
  const dir = path.join(await piecesDir(a.project), stamp)
  mkdirSync(dir, { recursive: true })
  const look = directionFrame(a.brief)
  writeFileSync(path.join(dir, "fonts.gen.ts"), `// the direction's typefaces, inline (raea's page reads no font URLs yet)\nexport const fonts = ${JSON.stringify(look?.fonts ?? "")};\n`)
  return { stamp, dir, look }
}

/** Writes and renders a deliverable's first version from its approved board. */
export async function compose(a: { project: string; brief: string; deliverable: string; board: string }) {
  if (fact(a.brief, "take")) return composeTake(a)
  if (/\bplay\b/.test(fact(a.brief, "mode") ?? "")) return composePlay(a)
  const { stamp, dir, look } = await pieceDir(a)
  // the motion guide only: the sound guide teaches Tone scores, which a first version doesn't write (Speech and sao only)
  const [ctx, motion] = await Promise.all([context(a.project, a.brief), run(RAEA(), ["guide", "motion"])])
  const user = `The deliverable: ${a.deliverable}.\n\nThe approved storyboard:\n${a.board}\n${look ? `\nThe direction's frame (${"fonts.gen.ts"} holds its fonts):\n\`\`\`tsx\n${look.tsx}\n\`\`\`\n` : ""}\nraea's guide to writing compositions:\n${motion}`
  const tsx = path.join(dir, `${stamp}.tsx`)
  console.log(`[compose] writing ${a.deliverable}`)
  const { head, rendered } = await writeUntilItRenders({ system: COMPOSE, ctx, user, purpose: `compose ${a.deliverable}`, tsx, render: (f) => render(f) })
  return { tsx: tsx.replace(homedir(), "~"), thought: head.thought, reply: head.reply, render: rendered }
}

// ---- a game (mode: play): the Director writes it and it plays live, never a video (docs/handoff/feed.md, games) ----

const COMPOSE_PLAY = `You are the Director on this raea project, making the first version of the game named below. Write it: one complete .tsx file in TypeScript and React with raea, following the approved storyboard and the build order below. It plays live on the stage: a person plays it with the keys, and no video ever stands in for it.

Answer in exactly this form:
THOUGHT: the game's core move, how a new player reads it in two seconds, and how a round ends and starts again, two or three sentences
REPLY: one or two plain sentences to the person about this first version
CONTROLS: each control as its keys, " = ", and what it does, separated by " ; " (ArrowUp ArrowDown = move ; Space = serve)
\`\`\`tsx
the whole .tsx file
\`\`\`

Rules:
- One registerRoot with one Composition: id in lowercase letters, digits and hyphens, 1920x1080, 60 fps, durationInFrames at least 3600.
- Start with: import { fonts } from "./fonts.gen"; and render <style>{fonts}</style> once at the root, so the direction's typefaces load.
- The game's state is useGameState with a pure step (step(state, input, frame) returns a new state, input.keys this frame's keys); never useState, useEffect, timers, Date or Math.random.
- Hooks only inside a component's body, never at the top of the file.
- Import only what raea exports: AbsoluteFill, Audio, Composition, Easing, Mix, Sequence, interpolate, registerRoot, sao, spring, useCurrentFrame, useGameEvents, useGameState, useInput, useVideoConfig, and the type FrameInput; and from raea/arena: Arena, Banner, Hint, Score.`

/** A game's controls from the model's CONTROLS line ("ArrowUp ArrowDown = move ; Space = serve"). */
export function controlsOf(line = ""): { keys: string; does: string }[] {
  return line.split(";").map((c) => c.split("=").map((x) => x.replace(/`/g, "").trim())).filter(([k, d]) => k && d).map(([keys, does]) => ({ keys, does }))
}

/** A 2D game in the order it's built: the core move, its frame and words, the step that plays it, its sounds. The
 * whole games guide (machines, ECS, the playtest, 3D) goes in only when the brief asks for 3D or ECS: handed it all,
 * the model thought itself out of room (finish: length after ~800k characters, docs/handoff/feed.md, the platformer). */
const GAME_2D = `Build it in this order, each step on the one before.

1. The core move. One thing the player does (move, jump, swing), with its speed and weight, and the frame it lands on.
   Get that right before a second move. The player, the goal and the danger read at a glance by shape and contrast.
2. The frame and its words. Draw the game in <Arena width={FW} height={FH}> from raea/arena, every child and
   the whole state in those field units (0..FW across, 0..FH down), never stage pixels or useVideoConfig. The Arena
   scales the field whole and clips what's past its edges, so a level wider than the field scrolls by an offset you keep
   in the state. All words go in its parts: score={<Score items={[...]} />} (the top band), banner={... ? <Banner
   text="..." sub="..." /> : null} (one message over the middle, or none), hint={<Hint keys={[{ keys, does }]} />}
   (the bottom band). No other text over the field. Colours from the brand vars, each with a fallback colour
   (var(--brand-accent, #ff5a36)): a project without a brand defines none, and a bare var() draws nothing.
3. The step. step(state, input, frame) returns a new state object: plain arithmetic, no mutation, no Math.random
   (seed from the frame). useGameState(INITIAL, step) reads it. input.keys holds the keys down as the keyboard sends
   them: "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " " for the space bar, "Enter", "Shift", "Escape", and
   letters as typed ("w"); never "Space" or "KeyW", which no key sends (the Hint and CONTROLS may still say Space). When input.keys is empty nobody is playing: the step
   does in a few lines all a player would (moves toward the next coin, jumps when a gap is close, serves, restarts),
   so no phase waits on a key and the stage is never idle; never a planner or a second copy of the step. A round ends visibly (a Banner says why) and the next starts in a moment by itself or
   on a key.
4. The sounds. Keep each contact as a flag on the state for its one frame (caught, landed, hit), cue it with
   useGameEvents(INITIAL, step, (before, after) => after.flag && !before.flag), and place one sao sound per event:
   {hits.map((f) => <Sequence key={f} from={f} layout="none"><Audio src={SOUND} /></Sequence>)}. The first input
   answers with one.

The example below is the whole shape: copy its structure, not its game.`

/** The games guide's example: the one part of it a 2D first version needs whole. */
export const exampleOf = (games: string) => games.match(/## Example[^\n]*\n+(```tsx[\s\S]*?```)/)?.[1] ?? games

/** Writes a game's first version from its approved board; its check is a short live play, not a render. */
async function composePlay(a: { project: string; brief: string; deliverable: string; board: string }) {
  const { stamp, dir, look } = await pieceDir(a)
  const [ctx, play, games] = await Promise.all([context(a.project, a.brief), run(RAEA(), ["guide", "play"]), run(RAEA(), ["guide", "games"])])
  const deep = /\b(3d|three[- ]d|ecs|entities|canvas3d)\b/i.test(a.brief)
  const how = deep ? `raea's games guide (its state machines, ECS and 3D notes are for this brief; \`raea guide bevy/games\` has the rest):\n${games}` : `${GAME_2D}\n\n${exampleOf(games)}`
  const user = `The game: ${a.deliverable}.\n\nThe approved storyboard:\n${a.board}\n${look ? `\nThe direction's frame (${"fonts.gen.ts"} holds its fonts):\n\`\`\`tsx\n${look.tsx}\n\`\`\`\n` : ""}\nraea's play guide:\n${play}\n\n${how}`
  const tsx = path.join(dir, `${stamp}.tsx`)
  console.log(`[compose] writing the game ${a.deliverable}${deep ? " (3D/ECS: the whole games guide)" : ""}`)
  const { head, rendered } = await writeUntilItRenders({ system: COMPOSE_PLAY, ctx, user, purpose: `compose ${a.deliverable}`, tsx, render: (f) => playLive(f) })
  return { tsx: tsx.replace(homedir(), "~"), thought: head.thought, reply: head.reply, play: { controls: controlsOf(head.controls), stepped: rendered.stepped } }
}

const REVISE_PLAY = `You are the Director who wrote this raea game (TypeScript and React with raea). It was played live and measured, and the critique's P1s are below: each a rule it broke, what the play showed, and the fix. Revise it: fix every P1 the way its fix says, and change nothing else, so what already plays well keeps playing the same.

Answer in exactly this form:
THOUGHT: what each P1 comes from in the code and what you'll change, two or three sentences
FIXED: the P1 ids you fixed, comma-separated
REPLY: one or two plain sentences to the person saying what changed
CONTROLS: each control as its keys, " = ", and what it does, separated by " ; "
\`\`\`tsx
the whole revised .tsx file
\`\`\`

Rules: keep the registerRoot, the composition's id, size, fps and duration, the fonts.gen import, and useGameState with a pure step. Hooks only inside a component's body.`

/** The rules a game's play breaks: their fix has to change how it plays (its step, or a constant its step reads),
 *  not only how it's drawn. A hop, a flash or a bigger drawn offset turns these green without the game answering. */
const PLAY_RULES = ["answers", "plays-itself", "keys", "live", "deterministic", "idle"]

/** How the game plays: its step's body and the values of the top-level constants the step reads, comments and
 *  spacing dropped. The step is the function useGameState folds. */
export function playOf(src: string): string {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
  const name = code.match(/useGameState\(\s*\w+\s*,\s*(\w+)\s*\)/)?.[1] ?? "step"
  const at = code.search(new RegExp(`(?:function\\s+${name}\\s*\\(|(?:const|let)\\s+${name}\\s*=)`))
  if (at < 0) return ""
  let i = code.indexOf("{", code.indexOf(")", at)), depth = 0, end = i
  for (; end < code.length; end++) {
    if (code[end] === "{") depth++
    else if (code[end] === "}" && --depth === 0) break
  }
  const body = code.slice(i, end + 1)
  const consts = [...code.matchAll(/^(?:export\s+)?const\s+(\w+)\s*(?::[^=]+)?=\s*([^;\n]+)/gm)].filter(([, n]) => new RegExp(`\\b${n}\\b`).test(body)).map(([, n, v]) => `${n}=${v.trim()}`)
  return [body.replace(/\s+/g, " "), ...consts.sort()].join("\n")
}

/** The play rules a revision says it fixed while how the game plays didn't change: gamed, it moved the measured
 *  surface (the picture) and not the cause. */
export function gamedBy(before: string, after: string, fixed: string[]): string[] {
  if (playOf(before) !== playOf(after)) return []
  return fixed.map((f) => f.replace(/^[mj]-/, "")).filter((f) => PLAY_RULES.includes(f))
}

/** A game revised from its critique's P1s (host/playcheck.ts), written as the next version and checked by a short live
 *  play, as its first version was. The model gets each P1's cause and fix in words, never the measure's numbers or
 *  thresholds; a revision that claims a play rule while how the game plays is unchanged is sent back once, and if
 *  it still is, returned as gamed. */
export async function revisePlay(a: { project: string; brief: string; tsx: string; issues: { id: string; name: string; cause?: string; rank?: string; fix?: string }[] }) {
  const tsx = home(a.tsx)
  const ctx = await context(a.project, a.brief)
  const p1 = a.issues.filter((i) => i.rank === "P0" || i.rank === "P1")
  // a finding without a cause (an older critique) goes without its numbers
  const said = (i: (typeof p1)[number]) => i.cause ?? i.name.replace(/[\d.]+\s*%|SSIM\s*[\d.]+|\([^)]*\d[^)]*\)/g, "").trim()
  const before = readFileSync(tsx, "utf8")
  const user = `The game (${path.basename(tsx)}):\n\`\`\`tsx\n${before}\n\`\`\`\n\nThe critique's P1s:\n${p1.map((i) => `- ${i.id}: ${said(i)}${i.fix ? `. Fix: ${i.fix}` : ""}`).join("\n")}\n\nHow a game is built here:\n${GAME_2D}`
  const next = nextName(tsx)
  console.log(`[compose] revising the game ${path.basename(tsx)} from ${p1.length} P1s`)
  const fixedOf = (h: Record<string, string>) => (h.fixed && !/^none$/i.test(h.fixed) ? h.fixed.split(",").map((x) => x.trim()).filter(Boolean) : [])
  let { head, rendered } = await writeUntilItRenders({ system: REVISE_PLAY, ctx, user, purpose: "polish a game from its critique", tsx: next, render: (f) => playLive(f) })
  let gamed = gamedBy(before, readFileSync(next, "utf8"), fixedOf(head))
  if (gamed.length) {
    console.log(`[compose] ${path.basename(next)} changed only how it's drawn for ${gamed.join(", ")}: sent back`)
    const back = `${user}\n\nYour revision:\n\`\`\`tsx\n${readFileSync(next, "utf8")}\n\`\`\`\n\nIt says it fixed ${gamed.join(", ")}, but how the game plays (its step and the constants the step reads) is unchanged: only how it's drawn moved. These are about what the game does when a player plays it. Fix the cause in the step.`
    ;({ head, rendered } = await writeUntilItRenders({ system: REVISE_PLAY, ctx, user: back, purpose: "polish a game from its critique, sent back", tsx: next, render: (f) => playLive(f) }))
    gamed = gamedBy(before, readFileSync(next, "utf8"), fixedOf(head))
  }
  return { tsx: next.replace(homedir(), "~"), thought: head.thought, reply: head.reply, fixed: fixedOf(head), gamed, play: { controls: controlsOf(head.controls), stepped: rendered.stepped } }
}

// ---- a talking take (docs/craft-system.md, phase 9): the Director picks its lines and places parts on them ----

/** A brief's head fact (`take: ~/footage/a.mov`), "(assumed)" dropped. */
export function fact(brief: string, key: string): string | undefined {
  const head = brief.split(/^## /m)[0]
  return head.match(new RegExp(`^(?:- )?${key}:\\s*(.+)$`, "mi"))?.[1].replace(/\(assumed\)/, "").trim() || undefined
}
/** raea's reel parts copied into a composition's folder (`raea make component add reel`: components/reel), which its
 *  `./components/reel` import reads; they left the SDK for raea's examples (EX3), so each project carries its own */
function addParts(dir: string): Promise<void> {
  if (existsSync(path.join(dir, "components", "reel"))) return Promise.resolve()
  return new Promise((ok, fail) =>
    execFile(RAEA(), ["make", "component", "add", "reel"], { cwd: dir }, (err, _out, errOut) => (err ? fail(new Error(`raea make component add reel: ${errOut || err}`)) : ok())),
  )
}

const home = (p: string) => (p.startsWith("~/") ? path.join(homedir(), p.slice(2)) : p)

const PICK = `You are the Director on this raea project, cutting a talking take into the deliverable named below. Pick the take's sentences that make the piece, by their numbers, in the order they play: a hook that stops the scroll first, then the argument at its tightest, then the ask. Leave out asides, repeats, false starts and anything the storyboard doesn't need. Keep to the deliverable's length (count the seconds beside each sentence). Answer in JSON: {"thought": "two sentences on the cut", "lines": [numbers]}.`

const COMPOSE_TAKE = `You are the Director on this raea project, making the first version of the deliverable named below from a talking take, already cut to the lines you picked. Write its composition: one complete .tsx file that dresses the take with raea's parts (./components/reel), following the approved storyboard beat by beat. The parts guide below is the whole vocabulary: place parts by name, each landing on the words that say it. Don't build layouts by hand.

Answer in exactly this form:
THOUGHT: first the thesis: quote the line of the cut transcript where the speaker first says what the brief's believe line means, and the phrases you cut from its words; then which part goes on each other beat, two or three sentences
REPLY: one or two plain sentences to the person about this first version
\`\`\`tsx
the whole .tsx file
\`\`\`

Rules:
- The thesis, the first line where the speaker says what the brief's believe line means, gets one <Phrases>, even when it's said as "not this, but that". Its phrases are that line's own words, word for word as said: the believe line only finds the thesis, its wording never goes on screen. A Strike is only for a wrong way named after it, a Hook only for the opening.
- Start with: import { take, bed, SEGMENTS, FACE, FRAMES } from "./take.gen"; (the host's: the take, its cut, where the face is, its length, and the music bed, which may be null).
- One registerRoot with one Composition: id in lowercase letters, digits and hyphens, 1080x1920, 30 fps, durationInFrames={FRAMES}.
- Its component returns one <Ad> holding, in order: <Take src={take} segments={SEGMENTS} face={FACE} />, the parts, <Captions />, {bed ? <Bed src={bed} /> : null} and <Mix lufs={-14} />.
- Every say, until and strikeSay phrase is copied word for word from the cut transcript below; pick two to four words said only once.
- Every part in the band (all but Take, Captions, Bed and Mix) gets a say: a part without one starts at the piece's first frame, not at its line. A Phrases needs none: it starts where its first phrase is said.
- A StatCard only for a number the speaker says. Part text is the speaker's words, shortened; no new claims.
- Import only from "raea" (Composition, Mix, registerRoot), "./components/reel" and "./take.gen". No other files, no sao, Speech or Audio: the parts bring their own sound.`

const PICK_SHOTS = `You are the Director on this raea project, cutting footage with no voice (a screen recording or b-roll) into the deliverable named below, on its music bed. Pick the shots in the order they play, following the approved storyboard: a hook that stops the scroll first, then the story at its tightest, then the ask. Each shot is from one of the numbered screens below:
- screen: its number; at: the second in the take where the shot starts, inside that screen's seconds.
- beats: how long it runs, in the bed's beats. Cut on the bar (the beats in a bar) for a step of the story, or every one or two beats for a run of quick flips; no shot runs over two bars, and the last (the ask) runs one or two bars. Every cut lands on a beat.
- y: where to look, 0 the top of the picture to 1 its bottom; zoom: 1 for the whole picture, up to 1.8 for a close look. The picture is cropped to 9:16 around its middle. A screen's subject is the stretch with no text in it; its headline is its first line. The opening shots (under the hook) zoom in on a screen's subject (zoom 1.5 or more, y in its stretch with no text), so the hook has a clear picture under it, not the app's buttons.
The shots' beats add up to the deliverable's length (beats = seconds × tempo / 60). Answer in JSON: {"thought": "two sentences on the cut", "shots": [{"screen": 0, "at": 1.5, "beats": 4, "y": 0.75, "zoom": 1.4}]}.`

const COMPOSE_SCREEN = `You are the Director on this raea project, making the first version of the deliverable named below from footage with no voice, already cut on the music to the shots you picked. Write its composition: one complete .tsx file that dresses the footage with raea's parts (./components/reel), following the approved storyboard beat by beat. The parts guide below is the whole vocabulary: place parts by name, each landing on a beat of the bed. Don't build layouts by hand.

Answer in exactly this form:
THOUGHT: which part goes on which beat, two or three sentences
REPLY: one or two plain sentences to the person about this first version
\`\`\`tsx
the whole .tsx file
\`\`\`

Rules:
- Start with: import { take, bed, SEGMENTS, SHOTS, BEATS, TONE, FRAMES } from "./take.gen"; (the host's: the footage, its cut, where each shot looks, the bed's beats in the cut, whether the footage is light or dark, its length, and the bed, which may be null).
- One registerRoot with one Composition: id in lowercase letters, digits and hyphens, 1080x1920, 30 fps, durationInFrames={FRAMES}.
- Its component returns one <Ad beats={BEATS} tone={TONE}> holding, in order: <Take src={take} segments={SEGMENTS} shots={SHOTS} gain={-20} />, the parts, {bed ? <Bed src={bed} gain={-15} /> : null} and <Mix lufs={-14} />. No Captions: nothing is said.
- Cue every part with beat={n} (and untilBeat={n}, the last beat it's up for), from the shot list below: a part lands on its shot's first beat, or on a beat inside it. A card or callout stays up at least a bar (the beats in a bar) so it can be read. A callout's title is two to four words taken from its shot's screen (its headline, or a choice on it, shortened: a headline "Which days suit you?" makes "Pick your days"), never a generic line; its label is one or two words (a step: "2/5"); a hook is under eight words. Over a screen's own headline (the top of most screens), place parts "middle".
- Part text is the footage's own words (the screens' text), shortened, and the brand's name; no new claims. A StatCard only for a number on screen or in the brief. If the brief gives the brand's colour, pass it as <Ad accent>.
- Import only from "raea" (Composition, Mix, registerRoot), "./components/reel" and "./take.gen". No other files, no sao, Speech or Audio: the parts bring their own sound.`

/** Asks for a cut until it runs the deliverable's length: a cut outside it is refused, and the Director is told how long
 *  it ran and asked again, three times at most. */
async function toLength<P, C extends { frames: number }>(deliverable: string, pick: (again: string) => Promise<{ picked: P; c: C; what: string }>) {
  const range = wanted(deliverable)
  let again = ""
  for (let tries = 1; ; tries++) {
    const got = await pick(again)
    const s = got.c.frames / 30
    if (!range || (s >= range[0] && s <= range[1])) return got
    const why = `${got.what} run ${s.toFixed(1)} s, and the deliverable is ${range[0]}–${range[1]} s`
    if (tries === 3) throw new Error(`the cut never fit: ${why}`)
    console.log(`[compose] cut refused: ${why}; asking again`)
    again = `\n\nYour last cut (${why}) is too ${s > range[1] ? "long: leave more out" : "short: keep more in"}, and pick again.`
  }
}

/** Writes and renders a talking take's first version: the Director picks the lines, the host cuts them tight, and the
 *  Director places parts on the cut's words. */
async function composeTake(a: { project: string; brief: string; deliverable: string; board: string }) {
  const name = slug(a.deliverable.split(" · ")[0])
  const stamp = `${name}-${Date.now().toString(36)}`
  const dir = path.join(await piecesDir(a.project), stamp)
  mkdirSync(dir, { recursive: true })
  const src = home(fact(a.brief, "take")!)
  const bedFile = fact(a.brief, "bed")
  console.log(`[compose] hearing the take ${src}`)
  const [sentences, seconds] = await Promise.all([transcribe(src), lengthOf(src)])
  if (!spoken(sentences, seconds)) return composeScreen(a, { dir, stamp, src, bedFile })
  const [face, ctx, parts] = await Promise.all([faceOf(src), context(a.project, a.brief), run(RAEA(), ["guide", "parts"])])
  const { picked, c } = await toLength(a.deliverable, async (again) => {
    const picked = JSON.parse(await askText(PICK, ctx, `The deliverable: ${a.deliverable}.\n\nThe approved storyboard:\n${a.board}\n\nThe take's sentences:\n${numbered(sentences)}${again}`, `pick lines for ${a.deliverable}`, true)) as { thought?: string; lines: number[] }
    return { picked, c: cut(sentences, picked.lines.map(Number)), what: `sentences ${picked.lines.join(", ")}` }
  })
  console.log(`[compose] cut: sentences ${picked.lines.join(", ")}, ${(c.frames / 30).toFixed(1)} s`)
  // the take and the bed beside the piece, so its imports are local; the words beside it for raea render --words
  const link = (from: string, as: string) => { try { symlinkSync(from, path.join(dir, as)) } catch { /* already there */ } }
  const ext = path.extname(src).toLowerCase() || ".mov"
  link(src, `take${ext}`)
  await addParts(dir)
  const bedName = bedFile ? `bed${path.extname(bedFile).toLowerCase()}` : undefined
  if (bedFile && bedName) link(home(bedFile), bedName)
  writeFileSync(path.join(dir, "take.gen.ts"), `// the host's: the take, its cut (the picked sentences ${picked.lines.join(", ")}), where the face is, and the bed\nimport take from "./take${ext}";\n${bedName ? `import bed from "./${bedName}";\n` : "const bed: string | null = null;\n"}export { take, bed };\nexport const SEGMENTS: [number, number][] = ${JSON.stringify(c.segments)};\nexport const FACE = ${JSON.stringify(face)};\nexport const FRAMES = ${c.frames};\n`)
  writeFileSync(path.join(dir, "words.json"), JSON.stringify(c.words))
  // the cut transcript, a line per sentence with its start in the cut, for the parts' phrases
  const lines = c.starts.map((st) => `[${(st.from / 30).toFixed(1)} s] ${sentences.find((x) => x.i === st.i)!.text}`)
  const user = `The deliverable: ${a.deliverable}.\n\nThe approved storyboard:\n${a.board}\n\nThe cut transcript (${(c.frames / 30).toFixed(1)} s; each line's start in the cut):\n${lines.join("\n")}\n\nraea's parts guide:\n${parts}`
  const tsx = path.join(dir, `${stamp}.tsx`)
  console.log(`[compose] writing ${a.deliverable} with parts`)
  const { head, rendered } = await writeUntilItRenders({ system: COMPOSE_TAKE, ctx, user, purpose: `compose ${a.deliverable}`, tsx, render: (f) => render(f) })
  return { tsx: tsx.replace(homedir(), "~"), thought: head.thought, reply: head.reply, render: rendered, cut: picked }
}

/** Writes and renders the first version of footage with no voice: the host reads its screens and the bed's beats, the
 *  Director picks shots by screen and beats, the host cuts them on the beats, and the Director places parts on beats. */
async function composeScreen(a: { project: string; brief: string; deliverable: string; board: string }, t: { dir: string; stamp: string; src: string; bedFile?: string }) {
  if (!t.bedFile) throw new Error("footage with no voice is cut on its music: the brief needs a bed: line")
  console.log(`[compose] no voice in the take: reading its screens and the bed's beats`)
  const [ss, beats, ctx, parts] = await Promise.all([screens(t.src), beatsOf(home(t.bedFile)), context(a.project, a.brief), run(RAEA(), ["guide", "parts"])])
  const grid = `The bed: ${beats.tempo.toFixed(1)} bpm, ${beats.perBar} beats a bar, a beat every ${(60 / beats.tempo).toFixed(3)} s, ${beats.beats.length} beats in all.`
  const { picked, c } = await toLength(a.deliverable, async (again) => {
    const picked = JSON.parse(await askText(PICK_SHOTS, ctx, `The deliverable: ${a.deliverable}.\n\nThe approved storyboard:\n${a.board}\n\n${grid}\n\nThe take's screens (seconds in the take, the text read off them):\n${listed(ss)}${again}`, `pick shots for ${a.deliverable}`, true)) as { thought?: string; shots: Shot[] }
    return { picked, c: beatCut(ss, beats, picked.shots), what: `${picked.shots.length} shots` }
  })
  console.log(`[compose] cut: ${picked.shots.length} shots on ${c.beats.length - 1} beats, ${(c.frames / 30).toFixed(1)} s`)
  const link = (from: string, as: string) => { try { symlinkSync(from, path.join(t.dir, as)) } catch { /* already there */ } }
  const ext = path.extname(t.src).toLowerCase() || ".mov"
  link(t.src, `take${ext}`)
  await addParts(t.dir)
  const bedName = `bed${path.extname(t.bedFile).toLowerCase()}`
  link(home(t.bedFile), bedName)
  writeFileSync(path.join(t.dir, "take.gen.ts"), `// the host's: the footage, its cut on the bed's beats (${picked.shots.length} shots), where each looks, and the bed\nimport take from "./take${ext}";\nimport bed from "./${bedName}";\nexport { take, bed };\nexport const SEGMENTS: [number, number][] = ${JSON.stringify(c.segments)};\nexport const SHOTS = ${JSON.stringify(c.shots)};\nexport const BEATS = ${JSON.stringify(c.beats)};\nexport const TONE = ${JSON.stringify(toneOf(ss, picked.shots))};\nexport const FRAMES = ${c.frames};\n`)
  writeFileSync(path.join(t.dir, "words.json"), "[]")
  const shotList = c.starts.map((st, k) => `shot ${k + 1}: beats ${st.beat}-${(c.starts[k + 1]?.beat ?? c.beats.length - 1) - 1} (${(st.from / 30).toFixed(1)} s), screen ${st.screen}, its headline "${ss[st.screen].headline ?? ss[st.screen].lines[0] ?? ""}", on it: ${ss[st.screen].lines.slice(0, 6).join(" | ")}`)
  const user = `The deliverable: ${a.deliverable}.\n\nThe approved storyboard:\n${a.board}\n\n${grid}\n\nThe cut (${(c.frames / 30).toFixed(1)} s, beats 0 to ${c.beats.length - 1}):\n${shotList.join("\n")}\n\nraea's parts guide:\n${parts}`
  const tsx = path.join(t.dir, `${t.stamp}.tsx`)
  console.log(`[compose] writing ${a.deliverable} with parts on the beats`)
  const { head, rendered } = await writeUntilItRenders({ system: COMPOSE_SCREEN, ctx, user, purpose: `compose ${a.deliverable}`, tsx, render: (f) => render(f) })
  return { tsx: tsx.replace(homedir(), "~"), thought: head.thought, reply: head.reply, render: rendered, cut: picked }
}
