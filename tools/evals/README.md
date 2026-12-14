# tools/evals: the eval layer

Offline, a function is tuned and its work scored here (never in a run, never a gate in `raea check`): `score.ts` asks a
function over eval rows, optionally with a candidate `[system]` text in its own's place (versioned `<version>+<hash of
the text>`), and scores each answer by the function's own metric with feedback; `optimize.py` is GEPA over those scores,
its reflection model one of the zoo key `raea/evals`'s subscriptions (`judge.ts reflect`, Claude by default) and its task model the function's own row, adopting a
candidate only when it beats the live prompt on held-out rows beyond noise; `judge.ts` holds the judges, an id of the
zoo key `raea/evals` each (a subscription's, asked through raea cloud on a workspace's own sign-in, or OpenRouter's), which answer `cut.judge` (a finished cut, item by item of the rubric, the
rubric's one copy being that function's answer fields; its `dead_air` is raea check's air-gap measure, never a judge's) and `cut.pair` (two cuts, asked in both orders), and measures
their agreement with a person's notes and blind picks; `loop.ts` reads the loop's numbers from run records. `spend.ts`
holds the layer's month cap, which score, GEPA and each judge batch check before they spend (`spend.ts check`).

Each file's header gives its usage; the pull request that added them (#753) lists the CLI.
