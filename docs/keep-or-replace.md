# Keep or replace: when something new earns its place

raea borrows ideas from other tools (Scarlet's agent editor, papers, other engines) and grows its own second attempts
at things it already does. This is how we decide whether the new thing replaces ours, joins it, or loses to it. It
was written while testing Scarlet's ideas against `raea cut` (2026-11-22), and the ledger below starts with those.

The short version: name the failure first, measure ours on it, run the candidate on the same inputs, grade what a
person would see or hear with code, and adopt the smallest piece that wins by more than chance. Most of the time the
win is narrower than the idea, and sometimes ours is already right.

## The gates

Go in order and stop at the first one that fails. Each says what to record in the ledger.

### 1. Where does it belong?

Before measuring anything, place it. Scarlet's test, in our layers:

1. Did the person say it for this request? It travels with the request (the brief, the plan, the task), not in code.
2. Must it hold when every guide is deleted? It is code in raea, and it may refuse or override the agent only for
   safety: a broken render or edit, the person's own decisions, or damage nobody would choose (a word cut while it
   sounds, text off the frame). Anything else code finds, it reports, and the agent decides.
3. Is it a fact about the footage, the scene or the render? It is a measurement a verb returns (`raea media`,
   `raea check`, the perception tools). If the agent would have to work it out by hand, the verb is missing.
4. Is it how to call one verb or read its answer? It goes in that verb's help and its output, nowhere else.
5. Is it how raea works whatever the task? It goes in the `raea` skill's shared pages.
6. Could two good editors disagree about it? It is taste: a craft guide or a fingerprint, which the person owns.

Three checks catch most mistakes. **Delete the guide:** if raea stops keeping a promise to the person, the promise
belonged in code. **Swap the person:** if someone with other taste would have to change code to get their result,
taste is in code. **Swap the model:** if a stronger model would have to work around the code, the code is patching
today's model and should report instead of block.

Record where it goes. If it doesn't belong in raea at all, stop: **reject**.

### 2. Is there a failure, in ours, now?

Name the failure the candidate fixes, then measure our current system on it before building anything. An idea that
fixes something we don't do wrong is not a reason to change. If the baseline shows no failure, stop: **keep ours**.

Measuring the baseline often finds the real bug. The joins bench found two in `raea cut` that no idea had pointed at:
abutting words got no lead-in, and a zero-length word made a clip that ended before it began.

### 3. Same inputs, graded by what a person gets

- Run ours and the candidate on identical inputs: the same takes, scenes, picks, seeds and settings. Prefer real
  inputs from the person's work over synthetic ones; keep them, and any numbers per input, out of the repository.
- The primary grade is the outcome a person meets: a word heard whole, a frame that looks right, a render that
  finishes. A proxy (energy at the edge, a score from the candidate's own measurement) can guide, never decide.
- The judge must be independent of the candidate. A candidate that places edges on quiet will always score well on
  "edges in quiet". Re-hearing the cut with the transcriber was independent; the level check was not.
- Read the judge's failures by hand before believing any number. In the joins bench the first judge counted fillers
  the transcriber drops, bare punctuation and a neighbour's word as lost words: its rates were 26 to 36% for every
  arm until it was fixed, and the arms' order changed after.
- Grade with code. A model judge is for trend dashboards, not for a decision.

### 4. More than chance, and nothing worse

- Compare on the same items where you can (paired), and count only the items where the two differ. Give the
  p-value or the interval; a difference inside the spread between runs or inputs is no difference.
- Name the guard metrics before running: the defects the candidate could add while fixing the one it targets.
  A candidate that moves its target and a guard the other way by as much has traded, not won.
- Look at the regressions one by one. They usually explain themselves, and fixing them is part of the candidate.

If the primary doesn't move beyond chance, or a guard gets worse beyond it: **keep ours**, and say what was learned.

### 5. The smallest piece that wins

- Split the candidate into its parts and keep only the parts that carried the win. In the joins bench, measured
  placement and the "no pause" report came as one idea; only the report won.
- Try the trivial alternative. The measured flag had to beat a flag from the transcript alone; it did, because
  parakeet's word gaps say nothing (90% of edges had a gap under 0.05 s, pause or not). Had the transcript flag done
  as well, the audio read would not have earned its place.
- Count the cost: time added to the verb, memory on a 16 GB Mac, disk, new dependencies and their licences
  (permissive only), every platform raea runs on (ONNX on ort as the port for a model), and lines to maintain.

### 6. Taking something out

Removing a rule, a gate or a guide line is a change like any other, judged the other way round: it ships when
quality holds, nothing falling by more than the spread. It doesn't have to raise the score; code that is gone can't
cap a better model. Rerun the bench for a rule after each model upgrade, and retire what the model no longer needs.

## Verdicts

- **Replace**: the candidate wins and ours goes. Ours is deleted, not kept beside it.
- **Add alongside**: the candidate does something ours doesn't, and costs ours nothing.
- **Keep ours**: no failure, no win beyond chance, a trade, or a win not worth its cost.
- **Reject**: it doesn't belong in raea (gate 1).
- **Undecided**: the comparison wasn't fair or the data was too thin. Say what would decide it.

Every verdict gets a ledger row with its evidence: the bench that reproduces it, the inputs (described, never
committed), and the numbers. A row is retired with its reason when it stops meaning anything, not deleted.

## Ledger

Joins bench (`engine/cli/bench/joins`, 2026-11-22): five real talking-head takes, 640 s, parakeet transcripts. Picks
are every other sentence, twice, and every other clause, so edges include cuts inside connected speech; 364 judged
edges for `raea cut`. Each clip was heard again by parakeet-mlx, and an edge has a defect when its own first or last
word is missing (lost) or a neighbour's word is heard (bleed).

| # | Candidate (source) | Verdict | Evidence |
|---|---|---|---|
| 1 | Place cut edges on measured quiet, from where the sound starts and stops (Scarlet: edges on measured silence) | Keep ours | Defects 18.4% against `raea cut`'s 17.9%. Paired, it lost fewer words (7 edges against 25, p=0.002) and let in more neighbours (24 against 3, p<0.001): a trade. Used only where quiet exists and `raea cut`'s edge elsewhere, 18.2% (lost 10 vs 11, bleed 4 vs 2, p≥0.69). Where there is no quiet, no edge is clean. |
| 2 | Report each edge with no pause beside it, measured from the take, and let the agent move the line (Scarlet: measure and report, the model decides; a gap in the transcript isn't a pause until the recording says so) | Add alongside (shipped: `src/joins.ts`, `raea cut` notes) | Flags 40% of edges and finds 74% of defects: 33% of flagged edges have one against 8% of the rest. A transcript-gap flag can't do this (gap under 0.05 s flags 90% of edges). Costs 0.2 s on a 139 s take. Windows tried (a one-off run on the same data, not in `run.sh`): looking into the word for a pause found 61% (a stop's closure reads as a pause); the placed edge alone found 87% at 56% flagged and lower precision; the shipped flag is the first with the placed edge's own quiet excusing it, so it never says "may clip" of an edge that sits in silence. |
| 3 | A lead-in and tail of at least 0.06 s where words abut, the grid rounding outward (the bench's own idea) | Keep ours | Defects 20.5%. Paired, lost 1 against 16 and bleed 26 against 3, both p<0.001: a trade toward neighbours' sound. Whether a clipped word or a neighbour's syllable is worse is taste; if an agent's guide asks for it, it becomes an argument with today's edge as the default. |
| 4 | A clip a frame long at least (the bench's own finding) | Replace (shipped: `edgesOf`) | `raea cut` made two clips that ended before they started, on a zero-length transcript word with abutting neighbours. Tested in `conformance/joins.test.ts`; every other edge is unchanged. |
| 5 | The feed host's 0.06 s pads and its pauses over 0.4 s cut out (`apps/app/host/take.ts`) against `raea cut`'s edges | Undecided | 13.6% defects against 18.0% on sentence picks, but it cuts other spans: its inner pause cuts are easy edges by construction. Decide with a bench on its outer edges only. |
| 6 | Tool schemas every harness converts: no positional arrays (tuples), no `$ref` (Scarlet: Codex silently drops such a tool) | Keep ours | The page host's MCP tools (`engine/page/host/src/mcp.rs`) use neither. raea cloud passes Composio and Monid schemas to the agent as data through fixed tools, never as tool schemas. Open: `apps/site/loop/src/mcp.ts` hands remote MCP servers' schemas straight through; check it with a tuple-schema server when that path is next changed. |

| 7 | Name every input that failed in one error, not the first (Scarlet: errors name all that failed at once) | Replace (shipped: `raea cut`) | `raea cut` stopped at the first line it couldn't find, so an agent with two misquoted lines needed two calls to learn of them. It now lists every missing or empty line in one error; a run with one good and two bad lines named both. Same information, fewer round trips, nothing lost. |
| 8 | Cut pauses by what the take does, not by transcript gaps (Scarlet: a gap isn't a pause until the recording says so), applied to the feed host's "pauses over 0.4 s cut out" | Keep ours (finding recorded) | The rule rarely fires: of 111 measured pauses of 0.4 s or more inside sentences, 19 (17%) have a transcript gap; the rest are inside parakeet's abutting tokens. Of 23 such gaps, 6 hold sound, and heard alone they are fillers and a restart ("um", "uh", "do"), which a cut losing is no harm. Making the rule fire on every real pause would add about five times the jump cuts on a talking head: a taste call for the feed's Director, not a clear win. |
| 9 | Stop an agent's whole process group, SIGKILL after 5 s (Scarlet: leave nothing running) | Keep ours | raea cloud's box sends SIGTERM to the ACP agent alone (`sdk/cloud/server/main.ts`). Tested with claude-agent-acp 0.109.1 running a long shell command: 6.5 s after SIGTERM the agent and all 14 descendants (Claude's CLI, every MCP server, the shell and its command) were gone. An agent that ignores SIGTERM hasn't been seen. |
| 10 | Keep the server's own token out of the agent's environment (Scarlet: a model with a shell and the token could go round every check) | Keep ours | Already done: `childEnv()` in `sdk/cloud/server/main.ts` strips `RAEA_CLOUD_TOKEN` and the state variables from every child. raea cloud's run-tools token only reaches that run's own tools, through the same checks. |
| 11 | Load tool definitions on demand (Scarlet: tool search, about three quarters of a turn's tokens) | Keep ours | raea cloud runs Claude Code, whose own default already defers MCP tool definitions, and nothing in the box's run defaults turns it off. |
| 12 | Forced alignment of word times (Scarlet: wav2vec2 CTC, word starts from about 90 to 40 ms) | Keep ours | The joins bench already placed edges on the take's true sound onsets where there was quiet, and nothing a listener hears changed; the defects sit where there is no pause, which better word times can't make. It would also add a 360 MB model. Revisit if a use needs word times inside connected speech (karaoke captions, lip sync). |
| 13 | Let the agent set how long a pause stays (Scarlet's `leave`, after typed seconds left 0.54 s where the editor left 0.25 s) | Keep ours | `raea cut` takes lines as words and never pause ranges in seconds, which is already the rule Scarlet arrived at, so the failure it fixes can't happen. |
| 14 | One plain-words status line while an agent works (Scarlet's `runNow`) | Undecided | The feed shows one stage ("read": thinking or working) until the reply, by Shane's 11-12 design. No measurement shows a run looking stuck. Decide with a recorded long run and Shane. |

### Not yet tested

Each needs its gate 2 baseline first.

- **A review queue the agent fills** (Scarlet's For you): measure how many of an agent's edits the person changes, and
  how many of those the agent had flagged. Scarlet found that asking a model how sure it is finds nothing, and that
  asking it to order its edits by how likely each is to be wrong does.
- **Learnings** (a side run reads each request for a standing rule and offers it for the person's guide): measure how
  often people repeat the same note across projects before building it.
