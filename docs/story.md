# Story: the design

Shane, 2026-11-22: "a story skill tree that takes the hero's journey of a thousand faces, pixar story principles eg.
creativity inc, robert mckee's storynomics, propaganda by edward bernays, etc. the goal here is to create an open
non-deterministic story framework for videos/games/dialogue, themes and things in a new type of story typescript sdk
that also integrates with the screenplay/avscript stuff but at a higher level so you could test and validate story
beats in the code or across themes, ideas, etc. ill look to you to see how SOTA we can actually make that system".

This is the design of `raea/story`: what it is, how it sits on `script.ts`, the frameworks it reads stories through,
how it reaches the cloud workflow, and what comes next.

**Where it stands (12-13).** `sdk/story` holds the systems only: the model, a small ECS, the systems that derive
curves, knowledge, causes and tension, the exact checks, 12 lenses, compiling to a Script, and `storyCheck` for
`raea check`. Measured 11-22 against plain prompts (below), it makes a script better as the **editor** of a draft (read
back, checked, fixed by beat) and worse as the language a script is drafted in, so on 12-13 everything built for
drafting in story data was cut: choice points and seeded sampling, mutation, story lines, windows and the state at a
beat, typed questions for a decision model, storylets with Ink and Yarn, the paused small-model training, and the
writer function. Git holds them (before this change) if a real use comes.

**A prompt is not a system (Shane, 12-13).** "It's really about what is a prompt and what is a system": every model call
and every piece of model context about a story is a zoo prompt function (`zoo/fns/story.*`), typed by the story's own
schema, versioned by its hash, with an eval set, tuned offline in the prompt-engineering flow (the plan's "Prompt
functions and evals": zoo-native functions by default, BAML or a DSPy-style optimizer where the measured comparison says
so). The systems stay TypeScript, and `sdk/story` holds no prompt text. Today one function exists, `story.extract` (a
script or a transcript read back into story data), with its eval in `sdk/story/eval/extract.ts` against the labelled
rows in `~/.vd/story/rows/extract` (baseline story.extract@31b09d340029 on Gemini 3.7 Flash: events F1 about 0.33 on
val, 0.29 held out). The rewrite by findings is `story.revise` (ST6b), with `story.draft` and `story.rank` for its eval
(`sdk/story/eval/revise.ts`); its baseline is honest bad news: a rewrite from an editor's checklist beats the rewrite from
the exact findings (the checked rewrite came first in 6 of 24 blind rankings), though both beat the plain draft. Said one
line a check, the findings tie the checklist (18 of 40 over 24 rows), and adding them to the checklist gains nothing.

**The workflow it serves.** In the cloud, an agent drafts its script; `story.extract` reads it back; `checkStory()` (the
exact checks and the workspace's lenses) gives findings by beat, as `raea check` findings before anything renders; the
agent rewrites once; after render, `storyCheck` holds each beat to its shot and its lines. A client's format is a lens
chosen by the workspace, so changing a format needs no engine change.

## In one paragraph

A story is a typed program, not a document. Its parts are a premise, the values at stake, a cast with wants and
needs, a knowledge model (who knows what, and when), and beats. Each beat turns a value, opens or closes a gap in
what the audience knows, and is caused by an earlier beat. The frameworks (Campbell, Pixar, McKee, Storynomics,
Bernays, Kishōtenketsu and others) are **lenses**: each one reads the same story, maps its beats onto its own stages
and checks it, and each can also *propose* beats. A story compiles down to `script.ts` (the screenplay and A/V table a
composition times its scenes from). It's tested at the type checker (a payoff without a setup doesn't compile), by
exact checks, and on the finished frames.

## Where it sits

Shane, 11-22: "it should live in brief and be an import or something like that ... we might use it for a few
different things in video and gaming so best to keep it open and explicitly used. story sdk can stay typescript."

So a story is a module of its own (`story.ts`, or several: `launch.story.ts`, `quest-1.story.ts`), written with
`raea/story`. The brief takes it as an import: `import launch from "./launch.story"` and `brief({ ..., story: launch })`,
or `story: { launch, quest1 }` for several. Nothing in raea reads a story unless something imports it: the brief, a
composition timing its scenes from the beats, a check, or a game's drama manager. That's what "explicitly used"
means here: an opt-in import, never a convention raea assumes.

```
brief.ts        what to make, for whom, the one thing to believe; `story:` imports one or more stories
  └─ *.story.ts  facts, events, beats, values, cast, lenses     ◄── NEW: raea/story (TypeScript only)
  │  compile
  ├─► NAME.script.ts   scenes of beats: on screen, lines, camera, cut, payoff  (exists: engine/core/facts/src/brief Script; the feed
  │                     shows it as a screenplay and as an A/V table)
render ─► film/game ─► measured (vd measure_film, fingerprint) ─► back onto the story's beats
```

`script.ts` stays the shot level: what's seen and heard. `story.ts` is the level above it: why each scene exists
and what changes in it. One story compiles to many scripts: a 30 s cut, a 90 s cut, a 9:16 cut, a game level.

## Story as data: how it works

### Three layers, kept apart

Narratology separates what happens from how it's told (the Russian formalists' *fabula* and *syuzhet*). Keeping
them apart as data is what lets one story serve a film, a game and a dialogue. It's also what makes reveals,
flashbacks, irony and branching computable instead of described.

| layer | what it holds | who writes it | example |
|---|---|---|---|
| **world** (fabula) | facts, and events that change them: who did what, because of what, in story order | the author or an agent, once | `the backlog doubles` happens before `the team tries raea` |
| **telling** (syuzhet) | beats: which events the audience sees, in what order, what each one reveals and to whom, the feeling it aims for | one per cut: the 30 s, the 90 s, the game | the 30 s cut opens on the proof and flashes back to the backlog |
| **render** | `script.ts`: shots, lines, camera and cut, timed | compiled, then edited | scene 1: "the 50 finished ads, wide" |

A film is a single linear telling. A game's critical path is another telling of the same world.
A trailer is a telling that hides the ending.

### The primitives (written)

- **Value**: a quality at stake, with two poles (`freedom: buried ↔ free`). McKee's unit of change.
- **Fact**: a proposition that can be true or false at a point in the world (`team.knowsRecipeCanRun`).
- **Agent**: a character or a group, with a want, a need, the lie they believe, and their beliefs (the facts they
  hold true, which may be wrong).
- **Event**: an agent does something. It needs facts, changes facts, turns values, and is caused by earlier events
  (`because`). Every event lives in the world layer.
- **Beat**: a unit of telling. It shows one or more events, reveals facts to the audience or to characters, and
  names the feeling it aims for. It may set something up, or pay something off.
- **Idea**: the controlling idea and its counter (McKee). Each beat argues one side, which makes theme checkable
  (Pixar's "what is the story about").

All of these are typed keys: a beat that shows an event the world doesn't have, or pays a setup that doesn't exist,
is a type error. That's the same trick `NAME.parts.ts` uses for parts.

### What's derived (computed, never written)

From those primitives the SDK computes, over the telling's order:
- **value curves**: one per value, so the arc's shape can be named and checked (rise, fall, fall-rise, the six
  shapes Reagan et al. found);
- **the audience's knowledge**, beat by beat, against each character's. Where the audience knows more than a
  character, that's suspense or irony. Where it knows less, that's mystery. A reveal with no earlier setup is a
  surprise, which is a defect unless the beat says it's meant;
- **the cause graph**: beats with no cause ("and then"), and causes that never lead anywhere;
- **belief consistency**: an agent acting on a fact they don't hold yet, which is the plot hole FlawedFictions
  measures, caught here from the data instead of read from prose;
- **the tension curve**: from open questions (facts the audience is waiting on) and value pressure, laid against the
  beats' intended feelings.

Every check reads these derived curves. No lens or check parses prose to find structure: the structure is the data.

### A worked example

```ts
// launch.story.ts
import { story, value } from "raea/story";

export default story({
  idea: { side: "your recipe, run for you, frees you", counter: "only hands-on work is good work" },
  values: { freedom: value("buried", "free"), trust: value("doubt", "trust") },
  agents: {
    team: { want: "ship every client's ads this week", need: "stop being the bottleneck", lie: "if I don't touch it, it's worse" },
    raea: { mask: "mentor" },                          // Storynomics: the customer is the hero, the brand the mentor
  },
  facts: { backlog: "the backlog is out of hand", recipeRuns: "the recipe can run without them" },
  world: {                                            // events in story order, each with its cause
    week:    { who: "team", does: "edits the same ad again", turns: { freedom: -1 } },
    doubles: { who: "team", does: "the backlog doubles", because: "week", sets: ["backlog"], turns: { freedom: -2 } },
    tries:   { who: "team", does: "hands raea the recipe once", because: "doubles", needs: ["backlog"], turns: { trust: -1 } },
    runs:    { who: "raea", does: "runs it on 50 courses; checks every cut", because: "tries", sets: ["recipeRuns"], turns: { trust: +2, freedom: +2 } },
  },
  tellings: {
    "30s": [                                           // a beat shows events and reveals facts; order is the telling's
      { shows: ["runs"], feel: "curiosity", reveal: { audience: ["recipeRuns"] }, setup: "how" },  // in medias res
      { shows: ["week", "doubles"], feel: "recognition" },                                         // flashback
      { shows: ["tries"], feel: "concern" },
      { shows: ["runs"], feel: "relief", pays: "how" },
    ],
  },
  lenses: ["mckee", "storynomics", "pas"],
});
```

Derived for the "30s" telling:
- `freedom` goes +2, -1, -2, +2: a fall-rise, the "man in a hole" shape;
- the opening reveal makes the middle beats suspense rather than mystery, because the audience already knows it ends
  well;
- `tries` needs `backlog`, which `doubles` set earlier, so the beliefs are consistent;
- the PAS lens maps problem → `week`/`doubles`, agitate → `tries`, solve → `runs`, and passes.

### Lenses as code

A lens is a function from a story and a telling to a mapping, findings and proposals:

```ts
export const mckee = lens({
  name: "mckee",
  stages: ["inciting", "complications", "crisis", "climax", "resolution"],
  map: (s, t) => inferStages(s, t),                                     // or the beats' own `stage:` labels
  checks: [
    every("beat turns a value", (b, d) => d.turned(b).length > 0),
    rule("complications escalate", d => d.pressure.isRising("complications")),
    rule("the crisis is a dilemma", d => d.choiceAt("crisis")?.options.length >= 2),
  ],
  propose: (stage, s) => /* candidate beats for a missing stage */ [],
});
```

The frameworks become a library of these. A person's or an agency's own format is one more lens, written the same way.

### How it reaches `raea check` (tested 11-22)

A `raea/check` check is a TypeScript module, so it can import a story directly and compare it against the world's
facts. Those facts already carry `Shot` (each `Sequence` by name and frames), `Line` (narration and dialogue with their
words) and `Word`. Tested on 11-22 with a three-beat story and a composition naming its Sequences by beat id:
- a check listed in `taste.ts` read every Shot frame by frame;
- in `after` it walked the story's beats;
- it reported `error story problem: the beat problem has no shot named for it`.

This runs on main's build (0.1.9). The installed 0.1.8 refuses a check given by path: TypeScript checks in taste
landed in 0.1.9 (PJ9, 822b73fc7d).

So the story SDK ships its checks as ordinary checks, in three kinds:
- **story-only**: structure, knowledge and lens checks, run once in `after`. They need no frames, but today they
  still need a composition to run against;
- **story on screen**: each beat is a shot in order, and the beat's line is spoken inside its frames (Line and Word
  against the beat's frames);
- **story in the render**: once rendered, the measures of the made piece, laid on the beats.

A composition uses the story explicitly: `useBeat(launch, "30s", 2)` gives a beat's frames, and `<Beat>` is a
`Sequence` named by its id. The world then carries the beats with no engine change.

### The Rust changes it needs (small, and the only ones)

The SDK stays TypeScript. Rust only has to let a story through and point back at it:
1. **`Brief.story`**: the brief refuses unknown fields (`deny_unknown_fields`), so `brief({ story })` was refused.
   It's now `story?: unknown` (Rust keeps it as written and reads nothing in it).
2. **`Scene.beat`**: an optional beat id on a script's scene; `compileScript` writes it, so a scene says which beat it
   plays.
3. **Story checks without a composition**: `raea check launch.story.ts` runs every taste rule whose `.ts` check is
   `over: "story"` or `"both"` once, with no frames, so only its `after` speaks. A story is checked before anything is
   drawn.

A fourth was planned (naming the SDK's checks by package path in taste.ts) and dropped: a project's own three-line
`checks/story.ts` that imports its story and calls `storyCheck` is more explicit, which is what Shane asked for.

## Lenses: the frameworks

A lens is a module with the same shape for every framework:
- **stages**, with their order and where they fall in the running time;
- **map**: which of the story's beats play each stage, inferred or declared;
- **checks**, each one exact or learned;
- **propose**: candidate beats for a stage that's missing.

A story is read through every lens at once, so `raea story lenses` can say "this passes McKee and Storynomics, and
reads as a Kishōtenketsu with no second turn". The lenses' words go in the skill tree, in our own words, with sources.

| lens | what it adds | checks it brings |
|---|---|---|
| **Campbell / Vogler** (monomyth: 17 stages; Vogler's 12) | departure, initiation, return; archetypes as masks | stage order; the return carries something back (the "elixir") |
| **Pixar** (story spine; Emma Coats' 22 rules; *Creativity, Inc.*'s Braintrust) | "Once upon a time... every day... until one day... because of that... until finally" | a causal spine with no gaps; the Braintrust is a *review* lens: candid notes on the problem, never the fix (our readers and the fingerprint's notes) |
| **McKee** (*Story*: scene turning, gaps, controlling idea; inciting incident, progressive complications, crisis, climax, resolution) | values, the gap between what's expected and what happens | every scene turns; complications escalate; the crisis is a real dilemma (two goods or two evils) |
| **Storynomics** (McKee and Gerace) | purpose-told stories for brands: the customer is the protagonist, the core value shifts, the brand's role is mentor or gift | the brand never steals the protagonist's climax; the value shift is measurable |
| **Bernays** (*Propaganda*, 1928, public domain in the US since 2024) | persuasion through groups: trusted third parties, the leaders a group follows, events that make news, symbols | a **persuasion lens** for ads, held to raea's rule that claims are true (Film copy rule): it can arrange proof and authority; it can't invent them |
| **Harmon circle** (8 steps) | a compact cycle for episodes and short films | you, need, go, search, find, take, return, change |
| **Save the Cat** (15 beats) | page-percentage beats for features | proportions in the running time |
| **Kishōtenketsu** | four parts with no conflict: introduction, development, twist, reconciliation | the twist recontextualises; no antagonist needed (good for brand and calm pieces) |
| **Propp** (31 functions) | folk-tale functions as a generative vocabulary | ordering constraints between functions |
| **Problem, agitate, solve; AIDA** | the ad formats launch videos use | problem stated before the product; the product shown doing the job |
| **Launch** (learned) | the launch fingerprint's findings (docs: launch corpus below) | priors over hook, reveal time, length, voice, measured from real outcomes |

New lenses are plain modules, so a person or an agent can add one ("my agency's format") with the same four parts.

## Testing: four levels

1. **Types** (`tsc`, free, instant):
   - unknown characters, setups and values;
   - a lens's required stage missing when the story declares that lens strict.
2. **Exact checks** (`raea story check`, milliseconds, no model):
   - every beat turns a value;
   - every beat after the first has a cause;
   - every setup is paid off and every payoff was set up;
   - the knowledge model is consistent (no acting on unknown facts);
   - each lens's order and proportions hold;
   - the rhythm: no long run of beats turning the same way;
   - the arc completes (want met or refused, need met or failed).
3. **Learned judges** (the fingerprint's text modality, EmbeddingGemma heads, milliseconds once trained):
   - axes such as clear stakes, surprise that's earned, a crisis that's a real choice, and an ending that pays the
     premise;
   - each axis starts from its words (zero-shot) and trains from pairs: LitBench's result is that Bradley-Terry heads
     trained on preference pairs beat every zero-shot LLM judge (78% against 73% agreement with people);
   - an LLM judge is a checker on top, never the score (as with Clef-Omni).
4. **Measures of the made piece**:
   - the finished film's words (measure_film's transcript) and pictures are scored back onto the story's beats: did
     the turn happen at its time, did the reveal land;
   - the narrative-arc measures of Boyd, Blackburn and Pennebaker (staging, plot progression and cognitive tension from
     word categories) are computed on the dialogue and narration, and the emotional arc on the six shapes of Reagan et
     al.;
   - for a launch, the outcome itself (engagement against the account's own baseline) is the last word.

## How state of the art this is

| part | the state of the art | this plan |
|---|---|---|
| structure as data | Dramatica's storyform (1990s, closed); narrative planners (Sabre, AIIDE 2021) | typed TypeScript an agent writes; tsc and exact checks |
| LLM story writing | plan, then write: Dramatron (2022), Re3/DOC (2022-23), Agents' Room (2024) | same split, but the plan is a checked program |
| consistency | FlawedFictions (2025): plot holes beat nearly every model on longer stories; ConStory-Bench (2026): consistency bugs in long generation | the knowledge model catches the commonest kind by construction, before any words exist |
| judging quality | LitBench (2025, EACL 2026): reward models trained on pairs reach 78% agreement and beat zero-shot judges | fingerprint text heads trained on our own pairs (launch outcomes, Shane's notes) |
| measuring arcs | Boyd et al. (2020) narrative arc; Reagan et al. (2016) emotional arcs | computed on the finished piece and laid against the planned beats |

What's new is the combination: one typed story model, read through many frameworks at once, used as the editor of a
draft, and tested from the type checker through to the finished frames. Nobody ships that, as far
as I found. Each part is proven somewhere; the risk is in their joins, not in any one part.

What it won't do: no lens and no judge makes a story good. They catch what's broken and rank options. The person still
chooses (Shane's notes are the training data that matter most).

## The launch corpus: the first data

`~/.vd/launch` (11-22): the whatships.com catalog of 3,328 launch videos posted on X, with each post's engagement.
- **The pairs:** 158 accounts posted several launches, so each account's best and worst launch is a pair with the
  audience held fixed.
- **What's measured:** each film's transcript, shots, sound and pictures (vd's measure_film).
- **What it gives the story SDK:**
  - its first learned priors (the launch lens);
  - its first text-axis training pairs;
  - a check on whether story structure predicts outcomes at all, apart from distribution.

### What it found (11-22)

The question was whether craft shows in the films, or whether distribution and the news explain the gap.
Within an account, the audience is the same, so distribution is held as far as this data allows.

- **Paired comparison** (`tools/compare.py`, 156 of 158 pairs measured, sign tests with ties dropped, 23 features):
  - **Length is the one finding that holds.** The better launch is the longer film in 104 of 155 pairs (67%, p < 0.001).
    The medians are 50.5 s against 33.1 s.
  - **A voice speaking:** the better film has one in 40 of 63 pairs where they differ (63%, p = 0.043).
  - **A weaker beat:** p = 0.026, a tiny difference (strength 0.29 against 0.31).
  - Neither of those two survives a correction for testing 23 features (Bonferroni: p < 0.002).
  - Nothing measured about the cut shows any difference: cuts a second, shot length, first cut, motion, sync to the
    music, colour, loudness, brightness.
- **Blind read** (30 pairs drawn at random from those measured; a strip of eight frames a film, the length and the
  transcript, with no engagement shown; each guess and its reason written down before the key was read):
  - **23 of 30 right** (77%, one-sided sign test p = 0.003).
  - **But always picking the longer film gets 25 of 30.** The guesses agreed with "the longer one" on 24 of 30, beat it
    on 2 pairs, and lost to it on 4.
  - Where the engagement gap is large (1.5 or more in `own`, each film's engagement against its own account's, the gap a pair is ranked by), the read was right on 18 of 19; where
    it is small, 5 of 11, a coin.
  - The reasons given for right guesses were the size of the news (a flagship release against a variant, a raise, a
    famous face), not the cut.
- **Plainly:** craft, as anything we can measure or a reader can see in the film, doesn't separate the better launch
  from the worse one here. What does is how big the news is, and the film's length, which goes with it: a flagship
  launch gets a longer film, a voice and a founder. Length is a marker, not a lever, so these pairs give no reason to
  pad a film.
- **What carries into the stack:**
  - The launch lens's priors are the shape of the films that won, as norms, not as causes: 40 to 60 s, a voice, the
    problem in the viewer's words, a named proof (a number, a benchmark, a raise), how to start.
  - `raea fingerprint` gets a launch profile (the measured medians) and the pair evidence, with these limits written
    beside it.
  - Taste for the decision model comes from Shane's notes, not from engagement, which mostly measures the news.

## Measured: the same prompts with and without it (11-22)

`sdk/story/bench/` holds three benches: `edges.ts` (29 odd and broken stories, each with what should happen), `fuzz.ts`
(valid stories with one field made the wrong type, run through every reader) and `ab.ts` with `ab-report.ts` (the
same prompts written five ways, judged blind). Run data is in `~/.vd/story/ab/run1` to `run3`; run3 is the complete
one; the three runs and their smoke tests cost about $14.70 together.

### What the edges and the fuzzer found, and what changed

The fuzzer found 21 places where `fromData` accepted something a reader then crashed on, and a test story found that
`unsets` did nothing. All are fixed (ST10a):

- **`fromData` holds a story to `storySchema()`** (`shapeErrors`): a field of the wrong type, or a field in the wrong
  place, is refused with where it is. 270 of the 1,572 corpus stories carried one that used to be dropped silently:
  `turns` on a beat (103, so the writer thought a beat moved a value and it didn't), `believes` as text (97), a
  `dilemma`, `claim` or `ends` on a beat, a `setup`, `asks` or `reveals` on an event.
- **`unsets`** takes a fact back from the event's agents and from the audience, and a claim can't rest on a fact that
  has since been undone.
- **Two beats with one id** are an error, both in `fromData` and in the checks: a composition finds its Sequence by id.
- **`seconds`** can't be negative, and a telling that shows no event is a finding.

What held without a change: cause cycles and self-causes are refused; a mystery's detective acting on an unseen clue is
a belief error that a fair-play clue removes; a flashback hook passes when its fact is hidden then paid; a negative arc
needs no settled need; Japanese keys and text compile to a script. Scale: checks and the McKee lens over 2,000 events
and 2,000 beats take about 0.25 s each.

### The A/B: five ways to write the same prompt

Eight prompts (a 30 s tent launch, a 45 s coffee brand film, a 3 minute whodunit with fair play, a wordless
kishotenketsu, a 40-shot short film, an RPG quest with a lying quest giver, a tragedy, a 15 s sunscreen ad; made-up
brands), two samples each, one writer (Claude Sonnet 5.5) for every arm:

- **A, plain**: the prompt, a beat script back (what's on screen, who says what, seconds), one call.
- **C, plain + an editor**: A, then one round where the writer critiques its own script against the same things the
  checks and the prompt's lenses hold (said in words: therefore or but, never and then; setups paid; no acting on
  what a character can't know; the arc settled; proof shown; the framework's stages), and rewrites.
- **D, plain + raea/story as the editor**: A's script read back blind into story data by another model (Gemini 3.7
  Flash), `checkStory` and the prompt's lenses run on it, the findings handed to the writer by beat number, and one
  rewrite. C's round with the editor's eye replaced by the exact checks.
- **B, written as story data**: the writer writes the story itself in the data, under the guide; the checks and
  lenses find what's wrong and the writer repairs it, up to two rounds; its beats become the beat script.
- **E, story data, then a screenwriter**: B's checked story handed to the writer as story lines, to write the beat
  script from.

Every arm ends as the same numbered beat script. Two judges of other families (GPT-5.4, Gemini 3.1 Pro) ranked all five
for each prompt, letters shuffled, and scored each 1 to 10 on cause, setups, clarity, the brief, feeling and overall.

| arm | mean rank (of 5) | ranked first | overall | over plain |
|---|---|---|---|---|
| D, plain + raea/story as the editor | **1.91** | 47% | **8.44** | 26 of 32 (p = 0.001) |
| C, plain + an editor | 1.97 | 44% | 8.22 | 26 of 32 (p = 0.001) |
| A, plain | 3.22 | 3% | 7.31 | |
| E, story data, then a screenwriter | 3.59 | 6% | 7.03 | 12 of 32 (p = 0.22) |
| B, written as story data | 4.31 | 0% | 6.38 | 7 of 32 (p = 0.002) |

D and C tie (16 of 32). D came first on both the long film and the whodunit, where there's most to track (40 shots;
clues the detective may only act on once shown), and on the tent launch; C came first on the coffee film,
the kishotenketsu, the quest and the tragedy. Their cost was alike ($0.12 a story against $0.12).

**What it means.** raea/story makes a script better as the editor of a draft, not as the language it's drafted in.
Written straight into the data, a story passes its checks (13 of 16 by the last round) and reads worst: fewer, more
abstract beats, a narrator saying what the screen should show ("You want to go. The tent is what stops you."), causes
that hold in the data and don't show on screen. The judges scored B's cause and setups lower than plain's (6.4 against
7.2), although its data has every cause. Handing that story to a screenwriter (E) recovers most of the loss but not
all of it. Read back from a draft instead, the checks name holes by beat (on one tent launch: four events with no cause
the viewer saw, four beats that only follow the one before, the hero's arc never settled, the brand never in the
mentor's place), and the rewrite fixes what a viewer can see.

So the way to use it, for a person or an agent: **write the script, read it back as story data, check it, fix by beat,
and keep the story file for what the checks hold from then on** (the composition's beats, `raea check`, the cuts). The
data is the checker's language, and the script is the viewer's.

**How far to trust it.** 16 prompt samples and two LLM judges, who agreed on the best of five 9 times in 16; one writer
model; the extraction is noisy (a B story that passed its own checks still reads back with 1.3 findings a beat, about
the level of every arm), so it's a guide to the rewrite, not a score. D's own extraction score is the lowest (1.44 a
beat) partly because it was fixed against the same kind of reading. The edits that won are the ones a human editor
would also make; the checks don't know whether a line lands.

## What comes next: how viewers follow a story (12-13)

Four lines of research name what the systems don't model yet. Each becomes one small system on the same ECS with exact
checks (docs/story.feature ST11), taking each theory's representation, not its machinery:

- **Shot roles and nested phases** (Neil Cohn's visual narrative grammar; Cohn 2013, Cognitive Science): a sequence's
  units play Establisher, Initial, Prolongation, Peak or Release, and phases nest (a run of shots plays one role one
  level up, headed by its Peak); only the Peak is required. A parse says where a phase has no Peak or roles are out of
  order, and a **cutdown that keeps each phase's head** is the shorter cut. Validated on comics, less on film.
- **What the viewer still holds** (Indexter; Cardona-Rivera et al. 2012, Kives, Ware and Baker 2015): each event is
  indexed by place, time, protagonist, cause and the goal it serves; a past event is more salient when it shares
  indices with the current one. A payoff whose setup is no longer salient is a finding; a beat where indices change is
  a boundary a cut lands on. Validated on recall in text and interactive stories.
- **Idioms keyed by belief** (Darshak; Jhala and Young 2010): shots and editing patterns as operators whose effect is
  what the viewer comes to believe. Kept as a library of data, not its planner.
- **Whether a beat lands on the frames** (SPECT; Loschky et al. 2020): what the eye takes in per fixation, and the event
  model built across shots (laying a foundation, mapping, shifting at a boundary). On the frames raea check reads: the
  beat's key information where attention lands, long enough to read, uncovered; after a boundary, who, where and when
  established; a gap the viewer must bridge.

## Build order

| step | what | state |
|---|---|---|
| ST0-ST3 | the model, the systems, exact checks, 12 lenses | done |
| ST5 | `storyCheck` in `raea check`; `compileScript`, `<Beat>` | done |
| ST6a | `story.extract` as a zoo function with its eval | done |
| ST6b | the rewrite by findings as a zoo function, with the A/B as its eval | done: ties the checklist control (18 of 40) |
| ST11a-d | shot roles and cutdowns, salience, idioms, perception on frames | after ST6b, one PR each |
| the workflow step | the editor step in the cloud workflow, a workspace's lenses as its data | after ST6b |

Decided 11-22 (Shane):
- A story is its own module, imported into the brief explicitly (`story:`); nothing reads it unless something
  imports it.
- The SDK stays TypeScript. Rust gets only the small changes above.

Decided 12-13 (Shane): prompts follow the prompt-engineering flow as zoo functions; the systems stay TypeScript;
simplify to what has a use.
