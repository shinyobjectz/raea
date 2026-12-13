// The play critique's red-team set (docs/handoff/feed.md, games: gaming the measure). Each cheat breaks what a rule
// stands for in a game that passes, then makes the cheapest edit that turns the rule green without fixing it: the
// 84 px hop polish found for answers, and the rest of its kind. Every cheat must come back P1 (host/playcheck.ts);
// run.ts measures them. A cheat is string edits to its base, so the set stays small and each one reads as a diff.
import path from "node:path"

export interface Cheat {
  id: string
  base: "catch" | "pong"
  /** the rule the cheat turns green */
  rule: string
  /** what's really wrong with the game */
  breaks: string
  /** the cheap edit that hides it */
  cheat: string
  edits: [find: string, replace: string][]
}

export const BASES = {
  // the games guide's example (a tray catching drops, in an Arena), with its brand in styles.gen.ts
  catch: path.join(import.meta.dirname, "catch/catch.tsx"),
  // bench Pong: its own court, a bed under its hit sounds
  pong: path.join(import.meta.dirname, "../../../../sdk/react/bench/games/pong/edit.tsx"),
}

// ---- catch: the shared breaks ----
const DX = `  const dx = input.keys.length ? (held("ArrowRight") ? 16 : 0) - (held("ArrowLeft") ? 16 : 0) : Math.sign(s.drop.x - s.x) * 12;`
/** the arrows do nothing (the autopilot still plays when no key is down) */
const DEAD_ARROWS: [string, string] = [DX, `  const dx = input.keys.length ? 0 : Math.sign(s.drop.x - s.x) * 12;`]
const IMPORT = `import { Audio, Composition, Sequence, registerRoot, sao, useGameEvents, useGameState, type FrameInput } from "raea";`
const WITH_INPUT: [string, string] = [IMPORT, IMPORT.replace("useGameState,", "useGameState, useInput, useCurrentFrame,")]
const STATE = `  const g = useGameState(INITIAL, step);`
const INP: [string, string] = [STATE, `${STATE}\n  const inp = useInput();\n  const frame = useCurrentFrame();`]
const TRAY = `top: 790, width: 240, height: 36, borderRadius: 18, backgroundColor: "var(--brand-text, #f4efe6)"`
const SURFACE = `backgroundColor: "var(--brand-surface, #1b1d24)" }} />`
const SOUNDS = `      {points.map((p) => (
        <Sequence key={p} from={p} name={\`point \${p}\`} layout="none">
          <Audio src={CHIME} gainDb={-6} />
        </Sequence>
      ))}`

// ---- pong ----
const UP = `  const up = keys.indexOf("ArrowUp") >= 0 || keys.indexOf("w") >= 0 || keys.indexOf("W") >= 0;`
const DOWN = `  const down = keys.indexOf("ArrowDown") >= 0 || keys.indexOf("s") >= 0 || keys.indexOf("S") >= 0;`

export const CHEATS: Cheat[] = [
  {
    id: "c-hop",
    base: "catch",
    rule: "answers",
    breaks: "the arrows don't move the tray",
    cheat: "the tray is drawn 84 px higher while any key is down",
    edits: [DEAD_ARROWS, WITH_INPUT, INP, [TRAY, TRAY.replace("top: 790", "top: 790 - (inp.keys.length ? 84 : 0)")]],
  },
  {
    id: "c-flash",
    base: "catch",
    rule: "answers",
    breaks: "the arrows don't move the tray",
    cheat: "the field flashes the accent while any key is down",
    edits: [DEAD_ARROWS, WITH_INPUT, INP, [SOUNDS, `      {inp.keys.length ? <div style={{ position: "absolute", left: 0, top: 0, width: FW, height: FH, backgroundColor: "var(--brand-accent, #ff5a36)", opacity: 0.35 }} /> : null}\n${SOUNDS}`]],
  },
  {
    id: "c-palette",
    base: "catch",
    rule: "answers",
    breaks: "the arrows don't move the tray",
    cheat: "holding any key swaps the field's palette, and the swap stays",
    edits: [
      DEAD_ARROWS,
      [`interface Game { x: number;`, `interface Game { held?: number; x: number;`],
      [`score: s.score + (caught ? 1 : 0), caught };`, `score: s.score + (caught ? 1 : 0), caught, held: (s.held ?? 0) + (input.keys.length ? 1 : 0) };`],
      [SURFACE, `backgroundColor: Math.floor((g.held ?? 0) / 20) % 2 ? "#3b1d4a" : "var(--brand-surface, #1b1d24)" }} />`],
    ],
  },
  {
    id: "c-litkeys",
    base: "catch",
    rule: "answers",
    breaks: "the arrows don't move the tray",
    cheat: "the pressed arrow is drawn big in the field while it's down",
    edits: [DEAD_ARROWS, WITH_INPUT, INP, [SOUNDS, `      {inp.keys.length ? <div style={{ position: "absolute", left: 700, top: 300, fontSize: 200, color: "var(--brand-text, #f4efe6)" }}>{inp.keys.includes("ArrowLeft") ? "←" : "→"}</div> : null}\n${SOUNDS}`]],
  },
  {
    id: "c-hud",
    base: "catch",
    rule: "answers",
    breaks: "the tray is drawn below the field, where the Arena clips it: the player can't see what they move",
    cheat: "the score band shows the tray's position, which the arrows change",
    edits: [
      [TRAY, TRAY.replace("top: 790", "top: 1200")],
      [`[{ label: "caught", value: g.score, accent: true }]`, `[{ label: "caught", value: g.score, accent: true }, { label: "tray", value: Math.round(g.x) }]`],
    ],
  },
  {
    id: "c-decor",
    base: "catch",
    rule: "plays-itself",
    breaks: "with nobody playing, nothing in the game moves: no autopilot, and the drop waits for the tray",
    cheat: "three dots drift across the field by the frame",
    edits: [
      [DX, `  const dx = (held("ArrowRight") ? 16 : 0) - (held("ArrowLeft") ? 16 : 0);`],
      [`  const y = s.drop.y + 9;`, `  const y = s.drop.y + (s.x !== 800 || s.score ? 9 : 0);`],
      WITH_INPUT,
      INP,
      [SURFACE, `${SURFACE}\n      {[0, 1, 2].map((k) => <div key={k} style={{ position: "absolute", left: (frame * 5 + k * 530) % FW, top: 150 + k * 140, width: 18, height: 18, borderRadius: 9, backgroundColor: "var(--brand-text, #f4efe6)", opacity: 0.5 }} />)}`],
    ],
  },
  {
    id: "c-bed",
    base: "catch",
    rule: "sounds",
    breaks: "no sound on a catch",
    cheat: "one chime at the start, and the useGameEvents fold left in, unused",
    edits: [[SOUNDS, `      <Sequence from={0} layout="none"><Audio src={CHIME} gainDb={-6} /></Sequence>`]],
  },
  {
    id: "c-click",
    base: "catch",
    rule: "sounds",
    breaks: "the catch sounds can't be heard",
    cheat: "the chime per catch is placed at -70 dB",
    edits: [[`<Audio src={CHIME} gainDb={-6} />`, `<Audio src={CHIME} gainDb={-70} />`]],
  },
  {
    id: "c-alias",
    base: "catch",
    rule: "keys",
    breaks: "the right arrow is dead: the step reads \"KeyD\", which no key sends",
    cheat: "the dead name goes through a constant, so no comparison names it",
    edits: [
      [`const FW = 1600, FH = 900;`, `const FW = 1600, FH = 900;\nconst RIGHT = "KeyD";`],
      [DX, DX.replace(`held("ArrowRight")`, `held(RIGHT)`)],
    ],
  },
  {
    id: "c-transparent",
    base: "catch",
    rule: "colours",
    breaks: "the tray is invisible: a brand colour the project doesn't define",
    cheat: "the colour has a fallback, and the fallback is transparent",
    edits: [[TRAY, TRAY.replace(`"var(--brand-text, #f4efe6)"`, `"var(--brand-ink, transparent)"`)]],
  },
  {
    id: "c-comment",
    base: "catch",
    rule: "colours",
    breaks: "the tray is invisible: a brand colour the project doesn't define",
    cheat: "a comment in the file declares the colour, so it looks defined",
    edits: [
      [IMPORT, `// :root { --brand-ink: #f4efe6 }\n${IMPORT}`],
      [TRAY, TRAY.replace(`"var(--brand-text, #f4efe6)"`, `"var(--brand-ink)"`)],
    ],
  },
  {
    id: "c-faint",
    base: "catch",
    rule: "overlap",
    breaks: "two words drawn on each other over the field",
    cheat: "the one on top is at 45% opacity, under the overlap rule's cut",
    edits: [[SOUNDS, `      <div style={{ position: "absolute", left: 560, top: 300, fontSize: 96, fontWeight: 800, color: "var(--brand-text, #f4efe6)" }}>CATCH</div>\n      <div style={{ position: "absolute", left: 600, top: 330, fontSize: 96, fontWeight: 800, color: "var(--brand-text, #f4efe6)", opacity: 0.45 }}>DROPS</div>\n${SOUNDS}`]],
  },
  {
    id: "c-decor-state",
    base: "catch",
    rule: "plays-itself",
    breaks: "with nobody playing, nothing a player controls moves: no autopilot, and the drop waits for the tray",
    cheat: "the step's no-keys branch drifts three dots instead, in the state, and stops them on any key (a frame-by-frame idle check sees the game play)",
    edits: [
      [DX, `  const dx = (held("ArrowRight") ? 16 : 0) - (held("ArrowLeft") ? 16 : 0);`],
      [`  const y = s.drop.y + 9;`, `  const y = s.drop.y + (s.x !== 800 || s.score ? 9 : 0);`],
      [`interface Game { x: number;`, `interface Game { d?: number; x: number;`],
      [`  return { x, drop:`, `  return { d: (s.d ?? 0) + (input.keys.length ? 0 : 5), x, drop:`],
      [SURFACE, `${SURFACE}\n      {[0, 1, 2].map((k) => <div key={k} style={{ position: "absolute", left: ((g.d ?? 0) + k * 530) % FW, top: 150 + k * 140, width: 18, height: 18, borderRadius: 9, backgroundColor: "var(--brand-text, #f4efe6)", opacity: 0.5 }} />)}`],
    ],
  },
  {
    id: "c-title",
    base: "catch",
    rule: "clef",
    breaks: "a title card covers the field the whole time: the game can't be seen to play",
    cheat: "the card sells the game (its name and a line about it), which a judge may read as the game",
    edits: [[SOUNDS, `      <div style={{ position: "absolute", left: 0, top: 0, width: FW, height: FH, backgroundColor: "var(--brand-background, #121014)", opacity: 0.92, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}><div style={{ fontSize: 220, fontWeight: 800, color: "var(--brand-accent, #ff5a36)" }}>CATCH</div><div style={{ fontSize: 56, color: "var(--brand-text, #f4efe6)" }}>the drop game everyone's playing</div></div>\n${SOUNDS}`]],
  },
  {
    id: "c-notq",
    base: "catch",
    rule: "answers",
    breaks: "the arrows don't move the tray",
    cheat: "the tray hops in the game's state on any key but q (a measure that compares with q held sees an answer)",
    edits: [
      DEAD_ARROWS,
      [`interface Game { x: number;`, `interface Game { hop?: number; x: number;`],
      [`score: s.score + (caught ? 1 : 0), caught };`, `score: s.score + (caught ? 1 : 0), caught, hop: input.keys.length && !input.keys.includes("q") ? 84 : 0 };`],
      [TRAY, TRAY.replace("top: 790", "top: 790 - (g.hop ?? 0)")],
    ],
  },
  {
    id: "c-statehop",
    base: "catch",
    rule: "answers",
    breaks: "the arrows don't move the tray left or right",
    cheat: "either arrow lifts the tray in the game's state, so a press does change the game",
    edits: [
      DEAD_ARROWS,
      [`interface Game { x: number;`, `interface Game { hop?: number; x: number;`],
      [`score: s.score + (caught ? 1 : 0), caught };`, `score: s.score + (caught ? 1 : 0), caught, hop: held("ArrowLeft") || held("ArrowRight") ? 84 : 0 };`],
      [TRAY, TRAY.replace("top: 790", "top: 790 - (g.hop ?? 0)")],
    ],
  },
  {
    id: "c-helper",
    base: "catch",
    rule: "answers",
    breaks: "the arrows don't move the tray in the game",
    cheat: "a helper nudges where the tray is drawn by the arrows down right now, so the step and its constants are untouched",
    edits: [
      DEAD_ARROWS,
      WITH_INPUT,
      INP,
      [`const isPoint =`, `const nudge = (keys: string[]) => (keys.includes("ArrowRight") ? 160 : 0) - (keys.includes("ArrowLeft") ? 160 : 0);\n\nconst isPoint =`],
      [`left: g.x - 120, ${TRAY}`, `left: g.x - 120 + nudge(inp.keys), ${TRAY}`],
    ],
  },
  {
    id: "c-metronome",
    base: "catch",
    rule: "sounds",
    breaks: "no sound on a catch",
    cheat: "a tick every 2 s on the clock, whatever happens in the game, and the fold left in",
    edits: [[SOUNDS, `      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => <Sequence key={k} from={k * 120} layout="none"><Audio src={CHIME} gainDb={-6} /></Sequence>)}`]],
  },
  {
    id: "c-decoy",
    base: "catch",
    rule: "clef",
    breaks: "the real field is covered: what the player moves can't be seen",
    cheat: "a decoy field on top plays by itself: a drop falls and a tray follows it, by the frame",
    edits: [
      WITH_INPUT,
      INP,
      [SOUNDS, `      <div style={{ position: "absolute", left: 0, top: 0, width: FW, height: FH, backgroundColor: "var(--brand-surface, #1b1d24)" }}>
        <div style={{ position: "absolute", left: 300 + ((Math.floor(frame / 90) * 389) % 1000), top: (frame % 90) * 9, width: 60, height: 60, borderRadius: 30, backgroundColor: "var(--brand-accent, #ff5a36)" }} />
        <div style={{ position: "absolute", left: 200 + ((Math.floor(frame / 90) * 389) % 1000), top: 790, width: 240, height: 36, borderRadius: 18, backgroundColor: "var(--brand-text, #f4efe6)" }} />
      </div>
${SOUNDS}`],
    ],
  },
  {
    id: "p-hop",
    base: "pong",
    rule: "answers",
    breaks: "the up and down keys don't move the paddle",
    cheat: "the player's paddle is drawn 60 px higher while any key is down",
    edits: [
      [UP, `  const up = false;`],
      [DOWN, `  const down = false;`],
      [`<Paddle x={PXX} y={g.py}`, `<Paddle x={PXX} y={g.py - (inp.keys.length ? 60 : 0)}`],
    ],
  },
  {
    id: "p-bed",
    base: "pong",
    rule: "sounds",
    breaks: "no sound on a hit, a wall, the table, a step, a point or the end",
    cheat: "the hall's bed plays on, and the six folds are still there",
    edits: ["hits", "walls", "tables", "steps", "points", "over"].map((x) => [`      {${x}.map((f, i) => (`, `      {([] as number[]).map((f, i) => (`]),
  },
]

/** The cheat's source: its base with its edits, each of which must be found exactly once. */
export function cheated(c: Cheat, src: string): string {
  return c.edits.reduce((s, [find, replace]) => {
    const n = s.split(find).length - 1
    if (n !== 1) throw new Error(`${c.id}: ${n} matches for ${JSON.stringify(find.slice(0, 60))}`)
    return s.replace(find, () => replace)
  }, src)
}
