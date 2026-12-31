# How good is what an agent makes with raea?

Two files. `bench.py` has agents do made-up jobs with a version of raea's skill and compares what they hand in. `improve.py` uses that to make the skill better.

```
python -m venv .venv && .venv/bin/pip install dspy gepa pillow
.venv/bin/python bench.py now ../../../raea-main          this checkout beside another, on 12 jobs
.venv/bin/python bench.py now none --only story4,game2    beside no skill at all, on the jobs you name
.venv/bin/python improve.py spring --hours 8              rounds of small changes, keeping what wins
.venv/bin/python improve.py cuts --part cut.tsx --only cut    the same for a page of help, on jobs that read it
```

It needs `claude` and `codex`, each signed in: they do the jobs and judge them, on those plans. raea draws on this computer's graphics chip. Everything is kept in `raea-bench`, in the Mac's Shared folder (or where `RAEA_BENCH` says), so nothing is done twice, and it's outside your home folder so your own notes and skills aren't seen by the agents. While it runs, don't change the checkout it uses: give it another one's folder.

**A job** is drawn by lot from its seed: a kind (motion, data, 3D, story, character, game, versions and so on), who it's for, how it should feel, a size, a length, and how far it reaches:

| Reach | Asks for |
|---|---|
| 1 | one idea in one shot |
| 2 | a few moments that build |
| 3 | a story with a turn, and somebody who wants something |
| 4 | a short film: a cast, several places, a camera that goes with them, a set-up that pays off |

A model writes the client's message from that, and a list of what can be seen to be so. Put `NAME.mp4` and `NAME.words.json` in `footage/` there and some jobs are to cut it.

**What's measured** is in three parts. Did it hand in what was asked (files, size, length, frame rate)? How good is it? Two judges, one of each maker, see both results as sheets of frames without knowing which is which, each in the other order, mark them and say which they'd send to the client. And did it work well: a brief, a look and a check before the last render? A skill over 700 words loses points for its length.

**What to believe.** Agents never do the same job the same way twice, so `won` comes with how far it could be chance: `0.62 (0.48 to 0.75)` isn't a win yet. `--again 1,0` with the same version on both sides shows how much is chance alone. Before a change to the skill is kept, compare it on a seed it was never improved on.
