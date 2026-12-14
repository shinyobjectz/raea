# Baseline, 12-09, before the untangle

The numbers every later commit is measured against. Taken on main a0b45f50, with the read-only audit of all four repos
(13,769 files, every one read; 1,337 findings kept after verification).

## What is broken now (each repo's docs/system/broken.tsv)

| Repo | Rows | With a probe | Fixed and guarded |
|---|---|---|---|
| raea | 182 | 26 | 5 |
| raea-platform | 100 | 0 | 0 |
| raea-feed | 21 | 0 | 0 |
| raea-skills | 18 | 0 | 0 |

A row without a probe yet is still open: unmeasured is not zero.

## Special cases in raea (tools/system.sh census, docs/system/census.max)

| Kind | Count |
|---|---|
| env reads | 681 |
| swallowed errors | 982 |
| sleeps and timers | 162 |
| disabled tests | 24 |
| type escapes | 282 |
| dated comments | 647 |

## What runs against main (tools/system.sh drift)

No box runs main. Boxes 2-15 run v0.1.17-fdaef98ca0, 2 commits behind; 16, 17 and 24-27 run v0.1.17-a2de03c652, 62
behind; 18-23 run v0.1.17-b4f40a923e, 68 behind. The farm reports only its release, not a commit.

## Test suites that run on nothing

raea-feed's 291 test files, raea-api's 70, most sdk/* suites in raea, sdk/raea conformance, L2 (by hand, last
11-22). sdk/check's tests (the check's own) and zoo/check.sh joined tools/gate.sh in this baseline.

## Co-change (raea, last 1,000 commits, modules that change together 4 or more times)

apps/playable with sdk/playable (5, ratio 0.83); apps/capcut with apps/layers (6, 0.67). Across repos: raea-platform's
harness changed within 30 minutes of raea changes through the 12-05 to 12-09 rounds (the audit's c-tests-ci).

## Time

No per-step timings exist for a live job. The measured pieces: a keys pass 5-7 s; stills about 13 s a cut; the
platform's pre-render look 41-100 s; the floor 26-44 s a cut; one box check of one cut 78 s; a farm pass about 4 min.
The run record (step 4 of the plan) makes this a number per step.
