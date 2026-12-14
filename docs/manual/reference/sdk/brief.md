---
title: "raea/brief"
summary: "The specs an agent writes as data: brief, script, taste and an object's parts, checked against raea's schemas."
order: 4
sources: ["sdk/raea/src/brief.ts"]
---

The specs an agent writes as data: brief, script, taste and an object's parts. A spec is a module whose default export is one of these values; it renders nothing and imports nothing that renders. The types are generated from the Rust schemas (engine/core/facts/src/brief) into brief.gen.ts, so what tsc checks is what raea reads: `raea context` evaluates the module and Rust validates its default export again.

<!-- generated:begin by tools/manual-ref/sdk.ts from the SDK's exports and doc comments; edit outside this block -->

```ts
import { brief, cut, DEFAULTS, goal } from "raea/brief"
```

`raea/brief` exports 18 functions, 2 values, 44 types. Source: [sdk/raea/src/brief.ts](https://github.com/shinyobjectz/raea/blob/main/sdk/raea/src/brief.ts).

## Functions

### `brief`

A project's brief (brief.ts): what to make, for whom, the one thing to believe and its deliverables; its `goal`
(one, or a workflow of several) and its `plan` (tasks, inline or a module it imports). The one registered root:
raea runs it, and every raea file in the project is reached from it.

```ts
function brief(b: Brief): Brief
```

### `cut`

cuts of footage from a client's brief: the brief as rules (`cut: {...}`)

```ts
function cut(m: Kindless): Contract
```

### `goal`

a goal as written

```ts
function goal(m: Contract): Contract
```

### `goalsOf`

brief.ts's `goal` (or a workflow's steps) as a list, in order

```ts
function goalsOf(g: Workflow | Goals | (Contract | Workflow)[] | null | undefined): Contract[]
```

### `kit`

a kit: a set of props that belong together, from style references

```ts
function kit(m: Kindless): Contract
```

### `momentsOf`

the moments a check runs at: its own, else done alone

```ts
function momentsOf(c: Check): Moment[]
```

### `nameOf`

a goal's name: its own, else its kind's

```ts
function nameOf(c: Contract): string
```

### `packsOf`

the packs that hold a goal: its kind's, its rules' (any goal with rules is held to them), then its switches

```ts
function packsOf(c: Contract | null): ("never" | "open" | "playable" | "floor" | "words" | "captions" | "voice" | "hook" | "airgaps" | "reading" | "sound" | "frames" | "place" | "naming" | "sizes" | "quotes" | "count" | "say" | "cta" | "shape" | "run" | "deliverables" | "render" | "rebuilt")[]
```

### `parts`

An object's parts (NAME.parts.ts), written before any geometry: each by name, its level, count and material.

```ts
function parts(p: Parts): Parts
```

### `plan`

A plan's value, typed: `plan({ tasks: [...] })`, the brief's `plan` (inline, or a module it imports).

```ts
function plan(p: PlanFile): PlanFile
```

### `playable`

a game exported as a playable ad: `playable({ aim, playable: { game: "playable.tsx" } })`, both orientations and
every network unless it names them

```ts
function playable(m: Kindless): Contract
```

### `rules`

any other work, held only to its rules: `rules({ aim: "the person's words", rules: [...] })`

```ts
function rules(m: Kindless): Contract
```

### `scene`

a scene: a dressed, lit place from references or a brief

```ts
function scene(m: Kindless): Contract
```

### `script`

A storyboard or a screenplay (script.ts): scenes, beats, lines, camera and cut.

```ts
function script(s: Script): Script
```

### `shot`

shots: stills or camera moves of a built scene

```ts
function shot(m: Kindless): Contract
```

### `taste`

Taste (taste.ts): standing rules, the person's, a workspace's or a project's. A rule raea can hold the work to
carries a check: one of six measured forms (`{ form: "text-above", value: 75 }`), one of raea's checks by name
(`"loudness"`), or the project's own by its path from this file (`"../checks/clear.ts"`), with its `values`.
`raea check` runs every one that applies.

```ts
function taste(t: Taste): Taste
```

### `unknownPacks`

what the packs that need it can't run without, said by doctor: a name `packs` gives that raea hasn't

```ts
function unknownPacks(c: Contract): string[]
```

### `workflow`

a shared workflow: its steps in order, each a goal (`after` orders them past it)

```ts
function workflow(w: Workflow): Workflow
```

## Values

### `DEFAULTS`

each kind's packs, on unless the brief switches them off. Only rules that catch a real fault in that kind of work,
each run once on a deliverable after its render (12-04, Shane: "fix how every agent checks its work"; round 26's
checks gave 183 findings on 10 cuts, about 10 of them real faults, and the agents spent their 20 minutes on the
rest). The others stay a brief's to switch on (`packs: { voice: true }`),
never an agent's loop: voice, reading, quotes. Nothing asks a model's opinion of the work. The montage pack is gone
(12-06): a cut's beats are the agent's own plan, and a plan graded against itself catches no fault. The hook and
airgaps packs hold every cut since 12-14 (Shane: a round of street-interview cuts passed with seconds of dead air
left in, "just a rough cut"): take() makes a clip tight on its own, so what they find is a real pause left in.

### `PACKS`

raea's packs by name (packs/index.ts): what each holds a job to

## Types

### `Agent`

```ts
type Agent = { name: string, role?: string, }
```

### `Beat`

```ts
type Beat = { /** * what's seen (a screenplay's action) */ onScreen: string, /** * the move ("push in on the knife", "orbit left, keeps moving through the cut") */ camera?: string, /** * how this beat is cut into ("match on motion", "hard cut") */ cut?: string, lines?: Array<Line>, /** * sound and music cues…
```

### `Brief`

```ts
type Brief = { title: string, logline?: string, /** * who the work is for (a person or a client) */ for?: string, /** * YYYY-MM-DD */ due?: string, /** * who watches or plays it, and where */ audience?: string, /** * the one thing they should think afterwards */ believe?: string, /** * pitch, explain, story, …
```

### `Check`

```ts
type Check = { "form": "text-hold", "value": number } | { "form": "text-above", "value": number } | { "form": "text-below", "value": number } | { "form": "text-margin", "value": number } | { "form": "loudness", "value": number } | { "form": "still-max", "value": number }
```

### `Concept`

```ts
type Concept = { /** * what it is ("flight feather", "toy rocking horse") */ what: string, style: string, /** * its largest extent, in metres */ size: number, /** * how close it's seen, in metres: sets how much detail up close must hold */ seenFrom: number, material?: string, use?: string, }
```

### `Contract`

a goal: one of brief.ts's `goal`, with its own checks as functions (Rust reads only their declarations)

```ts
type Contract = Omit<Data, "checks"> & { checks?: CheckFn[] }
```

### `Count`

```ts
type Count = number | { min: number, max: number, }
```

### `Cta`

```ts
type Cta = { text: string, from: string, /** * the other lines a brief rotates (two host lines, a paid take's): any one lands it, each found in the brief */ also?: Array<string>, /** * how near the end it must land, in seconds (8 when left out) */ within?: number, }
```

### `CutBeat`

```ts
type CutBeat = { /** * where it starts, in seconds from the cut's start (0 for the first) */ at: number, /** * what the viewer feels here, in the person's words ("the itch of a chore left undone") */ feel: string, /** * what the viewer understands by its end ("the app does the reminding") */ story?: string, /**…
```

### `CutGoal`

```ts
type CutGoal = { /** * the brief as text, relative to brief.ts (`pdftotext -layout brief.pdf media/brief.txt`): every `from` is found in it */ brief: string, /** * how many cuts the brief asks for; fewer planned is held open until an answered `open` item about "count" says why */ count?: Quoted<number>, /** * a…
```

### `CutOpen`

```ts
type CutOpen = { question: string, from: string, /** * what it decides: "count", "cta", "offer", a cut's id... */ about?: string, /** * the person's answer, as they gave it, and who gave it: until then the job can't be done */ answer?: string, by?: string, }
```

### `CutPlan`

```ts
type CutPlan = { /** * [a-z0-9_], unique: each format lands as out/cuts/<id>_<W>x<H>.mp4 ("a1_s1_9x16.mp4") */ id: string, angle?: string, /** * solo or mashup */ kind?: string, /** * one of the brief's hook types ("Direct Problem", "Reaction") */ hook?: string, /** * captions, hook (a text hook) or none */ tex…
```

### `Deliverable`

```ts
type Deliverable = { name: string, /** * "90 s", "16:9", "with sound" */ specs?: Array<string>, /** * the feed item it lands as */ item?: string, /** * its own brief module, when it differs from the project in mode, look or audience */ brief?: string, /** * its script module (storyboard or screenplay) */ script?: s…
```

### `Goal`

```ts
type Goal = { kind: GoalKind, /** * how the plan, the report and other goals' `after` name it ([a-z0-9_]); the kind when left out */ name?: string, /** * the workflow step it serves, by the workflow's name for it (`edit`, `deliver`) */ step?: string, /** * the goals that must be done before this one starts, …
```

### `GoalDial`

```ts
type GoalDial = GoalDialValue | { value: GoalDialValue, source?: GoalSource, /** * what the value meant for this job, in one line */ means?: string, }
```

### `GoalDialValue`

```ts
type GoalDialValue = number | string
```

### `GoalKind`

```ts
type GoalKind = "scene" | "kit" | "shot" | "cut" | "rules" | "playable"
```

### `GoalObject`

```ts
type GoalObject = { /** * snake_case, unique in the job */ id: string, label: string, /** * real height in metres */ h?: number, /** * [width, depth, height] in metres, for boxy things (generators invent depth) */ dims?: [number, number, number], /** * largest extent in metres, for things that lie flat (tools, pap…
```

### `GoalOrigin`

```ts
type GoalOrigin = "reference" | "invented"
```

### `GoalPick`

```ts
type GoalPick = { /** * "tripo-h31", "meshy", ... */ generator: string, /** * one line: why this one ("sharper dial numerals; Tripo fused the handset to the cradle") */ why: string, }
```

### `GoalRoute`

```ts
type GoalRoute = "solid" | "rule" | "gen" | "library" | "picture"
```

### `GoalRule`

```ts
type GoalRule = { /** * a short name: [a-z0-9_], how status and NOTES.md name it */ id: string, /** * a command that must exit 0, run in the brief's folder (`bun test`, `raea check edit.tsx`) */ run?: string, /** * the seconds `run` gets before it counts as failed (300 when left out) */ timeout?: number, /** * a…
```

### `Goals`

brief.ts's `goal`: one, or several in order

```ts
type Goals = Contract | Contract[]
```

### `GoalShot`

```ts
type GoalShot = { /** * [a-z0-9_]: the file it lands as (out/shots/<name>.png or .mp4) */ name: string, /** * in a crew's words: "slow push along the counter, rack focus to the register" */ description?: string, /** * static, dolly, truck, pedestal, crane, pan, tilt, orbit, dollyZoom, path */ move?: string, seco…
```

### `GoalSource`

```ts
type GoalSource = "customer" | "reference"
```

### `Level`

```ts
type Level = "primary" | "secondary" | "tertiary"
```

### `Line`

```ts
type Line = { /** * a character, or "narrator" */ who: string, says: string, /** * a screenplay's parenthetical ("quietly") */ how?: string, }
```

### `PackName`

```ts
type PackName = keyof typeof PACKS
```

### `Part`

```ts
type Part = { /** * the label it carries into the world ("seat", "leaf", "gem") */ role: string, level: Level, /** * the part it sits on or in; none for the root */ parent?: string, count?: Count, /** * its own, else its parent's, else the concept's */ material?: string, style?: string, /** * what a near cro…
```

### `Parts`

```ts
type Parts = { concept: Concept, /** * by name; the build's parts are typed from these keys, so a planned part the build skips is a tsc error */ parts: { [key in string]: Part }, }
```

### `Phrase`

```ts
type Phrase = { /** * as it's said or shown; compared in lower case, by letters and digits ("24/7" and "24-7" are the same) */ text: string, from: string, /** * `say` only: false when one cut saying it is enough */ every?: boolean, }
```

### `PlayableGoal`

```ts
type PlayableGoal = { /** * the game's TSX, relative to the brief: it renders as the video ad and exports as the playable */ game: string, /** * the files' name ([a-z0-9_], `NAME-NETWORK.html`); the game's file name when left out */ name?: string, /** * the networks it ships to (applovin, unity, google, meta, moloco…
```

### `PlayableOrientation`

```ts
type PlayableOrientation = "both" | "portrait" | "landscape"
```

### `Quoted`

```ts
type Quoted = { value: T, /** * the brief's own words, as they are in its text */ from: string, }
```

### `Reference`

```ts
type Reference = { target: string, note?: string, }
```

### `Rule`

```ts
type Rule = { text: string, check?: RuleCheck, /** * what a named or a .ts check is held to (`{ band: 0.8 }`); a form carries its own value */ values?: Record<string, number | string | boolean>, /** * how bad what its check finds is: error, warn or note (unset: a form's findings are errors, another check's k…
```

### `RuleCheck`

```ts
type RuleCheck = Check | string
```

### `RuleLevel`

```ts
type RuleLevel = "error" | "warn" | "note"
```

### `Scene`

```ts
type Scene = { /** * where and when ("INT. SENATE - NIGHT", or "The brief page") */ heading?: string, beats: Array<Beat>, /** * what the scene must land */ payoff?: string, /** * the story beat it plays, by its id (raea/story's compileScript writes it; docs/story.feature ST0c) */ beat?: string, }
```

### `Script`

```ts
type Script = { title: string, logline?: string, scenes: Array<Scene>, }
```

### `Section`

```ts
type Section = { heading: string, text: string, }
```

### `Taste`

```ts
type Taste = { title: string, /** * when this file is read ("Read for pitch, explain and story") */ note?: string, for?: string, /** * the kinds of work with their own taste file (motion, games, sound, ui) */ kinds?: Array<string>, sections: Array<TasteSection>, }
```

### `TasteSection`

```ts
type TasteSection = { /** * "Always", "Never", "Camera" */ heading: string, rules: Array<Rule>, }
```

### `Workflow`

a shared workflow: its steps, each a goal; a brief imports it as its `goal`, or as the goals one step of it holds

| Field | Type | What it is |
| --- | --- | --- |
| `name` (required) | `string` | what a brief's goals and the record call it |
| `steps` (required) | `Contract[]` | its goals, in order (`after` orders one past another) |

<!-- generated:end -->
