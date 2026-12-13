# The .brief format

A project is defined and started by its brief: one plain-text file, `brief.brief`, at the root of the project's repo.
It reads as Markdown anywhere (GitHub, an editor, a terminal), diffs line by line, and is written by people and agents
alike: an agent reads it first when it joins a project and may edit it over ACP. the feed compiles it into the project's
**Brief** page. What you do on that page (check a task off, add one) is written back into the file, so the file stays
the one source.

```
# The Ides of March
> A ninety-second trailer for a Roman drama, ending on the Forum the night before the knives.

for: Shane
due: 2026-11-07
audience: people who love a big historical film and have never read the play
believe: this is a thriller, not homework
mode: story
voice: one low, unhurried narrator (assumed)

## Goal
Make someone who has never heard of the play want to see it.

## Look
Painted 3D. Fire is the only warm thing in any frame; stone, sky and skin stay cool.

## Deliver
- Trailer · 90 s · 16:9 · with sound · trailer.board → i-hero
- Key still · the Forum · 4K → i-forum-1

## References
- ./refs/forum-sketch.jpg — fire is the only warm thing in frame

## Tasks
### Act one
- [x] Lock the act structure @raea
- [ ] The Forum, key still @grade → i-forum-1
- [ ] Senate theme, final mix @score → i-theme-1 due 11-01 #gate

## Agents
- @raea — plans and asks
- @grade — colour
```

## The parts

| Part | Written as | Means |
|---|---|---|
| Title | `# Name` | The project's name. One per brief, first. |
| Logline | `> one line` under the title | What it is and who it's for. Agents read it first. |
| Facts | `key: value` under the title | Anything worth a glance: `for`, `due` (shown as days left), `sound`, `feel`... Four shape the work (below): `audience`, `believe`, `mode`, `voice`. |
| Look | `## Look` | The project's committed world: palette by what each colour means, type, camera, light. Points at `brand/brand.css` when there is one. One per brief. |
| Direction | `## Direction` | The direction picked for the work while its look was open: `Name: the idea`, then a list of `- palette:`, `- type:`, `- layout:`, `- camera:` and the `- frame:` it was shown as. It replaces the starter's placeholder `## Look`. raea writes it from the pick card; storyboards and renders follow it. A brief whose `## Look` is settled (anything but the starter's placeholder) skips the deal. |
| Prose | `## Any heading` | Free text, shown as written: `## Goal`, `## Notes`, `## Not doing`. |
| Deliver | `## Deliver`, `- Name · spec · spec → item` | What the project hands over. A link shows the newest version's status. A `name.brief` token links the deliverable's own brief (its mode if it differs, its direction); a `name.board` token links its storyboard. |
| References | `## References`, `- path-or-url — what to take from it` | Files in the repo or URLs, each with why it's there. |
| Tasks | `## Tasks`, `- [ ] what` | The work, grouped into stages by `### Stage`. |
| Agents | `## Agents`, `- @name — role` | Who's on the project. Names match the project's connected agents. |

### Tasks

`- [ ] what`, then any of these, in any order:

- `@agent`: who it's for (several are fine).
- `→ item` (or `->`): the feed item that is this task's work. A linked task's state comes from the item's newest
  version (planned is *to do*, making is *making*, posted or seen is *to review*, done is *done*), because the work
  is the truth; its mark stays `[ ]`.
- `#tag`: for filtering and gates (`#gate`: must pass before the stage is done).
- `due 11-01` or `due 2026-11-01`.

- `verb: what` (an agent's way of writing a task): when the first word is one of the craft verbs (`quieter`,
  `bolder`, `distill`, `clarify`, `retime`, `recut`, `regrade`, `remix`, `harden`, `polish`, `critique`), agents read
  it as that move, and the page shows only the words after it: `- [ ] quieter: the glows @grade → i-forum-1`.

Marks for unlinked tasks: `[ ]` to do, `[/]` making, `[?]` to review, `[x]` done, `[-]` dropped (struck through, not
counted). Dragging a card on the Board sets them; a linked task's card moves its item's status instead.

### Shaping facts

What the work can't start without:

- `audience:` who watches or plays it, and where.
- `believe:` the one thing they should think afterwards.
- `mode:` what kind of piece it is: `pitch` (ads, promos), `explain` (walkthroughs), `story` (films, trailers), `play`
  (games), `tool` (an app screen). A growing set: each mode is a guide (`raea guide pitch`, `explain`, `story`, `play`, `tool`) and, later, checks.
  Modes mix: `mode: story, pitch`.
- `voice:` the narrator and the tone.

A fact an agent assumed, rather than one a person gave, ends in `(assumed)`. The page shows it in lighter ink;
clicking it confirms it, which drops the marker.

`raea context PROJECT` prints what an agent reads before working on the project, in order: the person's taste
(`~/.raea/taste/taste.brief`, plus `motion`, `games`, `sound` or `ui` as the modes need), the brief and its
deliverables' briefs, the look, the craft floor and each mode's guide. The app sends it as the first message of every
agent session (an ACP `resource` block, `raea://context/<project>`).

### Storyboards and gates

A storyboard is its own file beside the brief, `name.board`, named on its deliverable's line. It's an item in the
feed, so it's reviewed, noted and versioned like any other work. It's Markdown: a title, a line on who it's for and
what they should believe, and one table row a scene.

```
# Night market storyboard
> For neighbours scrolling Reels: you want to go tonight.

| Scene | On screen | Narration | Payoff |
|---|---|---|---|
| Midnight street | the street dim and closed, the camera drifting forward | — | our street, midnight, something opening |
```

A `#gate` task holds every stage after its own until it's done. raea writes the storyboard's approval as one
(`- [ ] Night market film storyboard approved @raea #gate → i-board-…`, linked to the board item), and puts the
render in the stage after it. So nothing renders until the person approves the board.

### Critiques and their gates

A critique is a test item whose checks are findings ranked P0 to P3 (`raea guide critique`): measured by
`raea check` on the export, judged by the decision model on the rubric's questions for the brief's modes, and written
up by the agent as the moment, what's wrong and the move that fixes it. Asking an agent's render "is it any good?"
posts one. The first critique of a piece adds its gate in the stage of the piece's task:

```
- [ ] raea tutorial passes check and critique @cutter #gate → i-critique-…
```

Each new critique of the same piece (any version) replaces the last, and the gate follows the newest. A test-linked
task is done when its newest run passes: no failing check, or for a critique no P0 or P1 left (P2 and P3 go to
polish). **Polish** on a critique has the agent revise the composition from its open issues, render the next version
as a new file (`film4-v2.tsx`) and critique that. It runs on the feed's host: `POST /host/critique` and `POST /host/make`.

### Hand edits

A person's fix goes through the same versions. **Edit** (E) on a watch item opens its strip under the picture: the cut
starts as one clip a scene; trims, splits, deleted words and captions moved on the picture are written back to the
composition as the next version (`edit={{ segments }}` on its Composition, `<Nudge>` around a moved caption), rendered,
posted with `replaces` and critiqued, so the gate follows it like any other version. A game is edited through a
recorded play (**Record a play to edit**): paused at a frame, its numbers are retuned from there, and the next version
replays the same input, the same up to that frame. `POST /host/make` with `op: "edit"`; `POST /host/play` records.

### Shaping, with raea

**Shape it** gives raea the task `Shape the brief` and starts it asking. It posts an ask card in the feed with
two or three questions a round. Each question starts on raea's guess, so sending it as it is keeps the
guess; another option or your own words correct it. The shaping task links to the newest card. When raea has
what it needs, it writes `audience`, `believe`, `mode` and `voice` into the brief (marking what it inferred without
asking `(assumed)`), names the deliverable if the brief only had the placeholder, then makes a storyboard for each
timed deliverable in a storyboarded mode, behind its gate. A note on a board ("What should change?") asks for the
next version, which replaces it. It runs on the feed's host: `POST /host/director` (apps/app/host/director.ts) reads
`raea context` and asks GLM.

## Compiling

The brief never fails to compile; what the feed can't read becomes a diagnostic on its line, listed under the source and
counted in the page's header:

- errors: an unknown task mark, a link to an item that isn't in the project, no title;
- warnings: a line that fits no part, `@name` for an agent that isn't connected (the page offers **Make agent**), a
  task marked `[x]` whose linked item isn't done yet, a mode raea has no guide for, a second `## Look`;
- shape warnings: no `believe`, no `mode`, a timed deliverable (a watch item, or a duration and an aspect) in a mode
  that's storyboarded (pitch, explain, story) with no `.board`. Each offers **Shape it**, which gives raea the
  task `Shape the brief`.

`src/brief/format.ts` is the reference implementation: `parseBrief`, `check` (against the project's agents and items),
and the edits written back, `setMark`, `addTask` and `confirmFact`, which change only the lines they touch.
