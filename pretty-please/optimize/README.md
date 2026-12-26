# pretty-please/optimize: the slow loop

Offline, a function is tuned and its work scored here (never in a run, never a gate in `raea check`): `rows.ts` reads and
holds a function's eval rows; `score.ts` asks a function over them, optionally with a candidate `[system]` text in its own's place (versioned `<version>+<hash of
the text>`), and scores each answer by the function's own metric with feedback; `optimize.py` is GEPA over those scores,
its reflection model one of the zoo key `raea/evals`'s subscriptions (`judge.ts reflect`, Claude by default) and its task model the function's own row, adopting a
candidate only when it beats the live prompt on held-out rows beyond noise; `judge.ts` holds the judges, an id of the
zoo key `raea/evals` each (a subscription's, asked through raea cloud on a workspace's own sign-in, or OpenRouter's), which answer `cut.judge` (a finished cut, item by item of the rubric, the
rubric's one copy being that function's answer fields; its `dead_air` is raea check's air-gap measure, never a judge's) and `cut.pair` (two cuts, asked in both orders), and measures
their agreement with a person's notes and blind picks; `loop.ts` reads the loop's numbers from run records. `spend.ts`
holds the layer's month cap, which score, GEPA and each judge batch check before they spend (`spend.ts check`).

`notes.ts SET.json` runs a set of hand-labelled notes through `note.learn` and the library's rules one after another, as
they arrive live, and prints every piece read wrong and every pair joined or kept apart wrongly. `sets/coffee.held.json`
is held out: it is read once a prompt is final, never while one is written. A client's notes are labelled in a private
repo and passed by path.

`bevy.py` asks whether the Bevy guides teach: a model writes one composition a brief, with the guides to read, and each
answer is rendered and held to its row. It spends money and scores a model, so no gate runs it.

Each file's header gives its usage; the pull request that added them (#753) lists the CLI.
