"""Makes raea's skill better: GEPA picks what to change and what to keep, by how agents did with it on bench.py's jobs.

  python improve.py RUN --hours 2 --from ../raea-to-try     a run: its folder says what it tried, and best.json is what won
"""
import argparse, json, random, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import dspy
from gepa.optimize_anything import EngineConfig, GEPAConfig, ReflectionConfig, optimize_anything

import bench


class Improve(dspy.Signature):
    """You look after what an agent reads before it uses raea, a program that makes films, games, pictures and edits of
    footage from code. You're shown one of its texts, and how agents that read it did on a few jobs. Find what the text led
    them to do, or failed to tell them, that cost them most, and make a few small changes to it.

    - Only what would help with any job: never a job's subject, look, words or kind. An example shows how, and mustn't suggest
      a style or a subject that agents would copy.
    - True things only. What raea can do is in the texts and in what its commands said back. Never make up a command.
    - Agents already know design, Solid, Three.js and CSS. Tell them what's particular to raea, what they get wrong, and the
      order of work that gives the best result. Say what to do and why in a few plain words.
    - Every word is read each time, for every job. Take out what earned nothing, join what's said twice, put first what's
      needed first. A change that makes it shorter with nothing lost is as good as one that adds.
    - What failed before is listed: don't try it again in other words."""

    name: str = dspy.InputField()
    text: str = dspy.InputField()
    beside: str = dspy.InputField(desc="the other texts, which stay as they are")
    jobs: str = dspy.InputField(desc="what was asked, how the agent worked and what was thought of the result")
    failed_before: str = dspy.InputField()
    words: str = dspy.InputField(desc="how long it is, and how long it may be")
    found: str = dspy.OutputField(desc="the one or two causes behind most of what went wrong")
    edits: list[dict[str, str]] = dspy.OutputField(
        desc='at most 4, each {"old": words that are in the text exactly once, or "" to add at the end, "new": what goes there}')


def told(c, r, v):
    """How a job went, for whoever changes the skill."""
    did = "\n".join(f"  {x['at']}s raea {x['line'][:150]}" + (f"  FAILED: {x['said'][-260:].strip()}" if x["code"] else "") for x in r["calls"][:45])
    said = "\n".join(f"  {s['a']['wrong']} ({', '.join(f'{m} {s['a'][m]}' for m in bench.MARKS)}; the other's better because: {s['why']})"
                     if s["better"] == "b" else f"  {s['a']['wrong']} ({', '.join(f'{m} {s['a'][m]}' for m in bench.MARKS)})" for s in v["said"])
    miss = [k for k, ok in {**r["must"], **r["way"]}.items() if not ok]
    return {"Asked": f"{c['brief']}\n{c['technical']}", "What it ran": did or "  nothing", "Judges": said or "  nothing was handed in",
            "Missed": ", ".join(miss) or "nothing", "Took": f"{r['seconds']} s, {r['failed']} of {len(r['calls'])} commands failed. A frame took {r['each']} ms to draw"}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("run"), a.add_argument("--hours", type=float, default=2), a.add_argument("--from", dest="start", default="now")
    a.add_argument("--beside", help="the version results are judged beside: what it starts from, unless said")
    a.add_argument("--train", type=int, default=16), a.add_argument("--val", type=int, default=10)
    a.add_argument("--at-once", type=int, default=8), a.add_argument("--seed", default="a")
    a.add_argument("--part", default="SKILL.md", help="the one text to work on; a page of help needs --only the kinds that read it")
    a.add_argument("--only", help="kinds of job, as cut or 3d,game: all of them unless said")
    o = a.parse_args()
    first = bench.version(o.start)
    beside = bench.version(o.beside) if o.beside else first
    # one text at a time: another's change would be lost in the luck of jobs that never read it
    engine = {k: v for k, v in first.items() if k != o.part}
    first = {o.part: first[o.part]}
    at = bench.TOP / "improve" / o.run
    at.mkdir(parents=True, exist_ok=True)
    kinds, agents, log, lock = o.only.split(",") if o.only else list(bench.KINDS), list(bench.AGENTS), at / "log.jsonl", threading.Lock()
    # every kind in turn, each a step further than the one before, by one agent and the other
    jobs = lambda n, of: [{"seed": f"{o.seed}-{of}{i}", "kind": kinds[(i * 5 + (of == "v") * 3) % len(kinds)], "reach": 1 + (i + (of == "v")) % 4,
                           "agent": agents[(i + i // 4) % 2]} for i in range(n)]
    ends, failed = time.time() + o.hours * 3600, []

    def note(**what):
        with lock, log.open("a") as f:
            f.write(json.dumps({"at": round(time.time()), **what}) + "\n")
        # a line for each, so whoever watches knows it's at work
        print(*[f"{k} {v}" for k, v in what.items() if k not in ("edits", "found")], flush=True)

    def tried(candidate, example):
        c, parts = bench.concept(example["seed"], example["kind"], example["reach"]), {**candidate, **engine}
        try:
            with ThreadPoolExecutor(2) as e:
                ours = e.submit(bench.work, c, parts, example["agent"])
                other = e.submit(bench.work, c, beside, example["agent"], 1 if parts == beside else 0)
            r = ours.result()
            v = bench.versus(c, r, other.result())
        except bench.Spent:
            raise
        except Exception as e:  # one job that couldn't be judged says nothing about the skill
            note(kind="lost", job=example, error=repr(e)[:300])
            return 0.5, {"Judges": "couldn't be told"}
        s = bench.score(parts, r, v)
        note(kind="job", key=bench.key(parts), id=c["id"], agent=example["agent"], score=round(s, 3), won=v["won"], a=round(v["a"], 3), b=round(v["b"], 3))
        return s, told(c, r, v)

    def propose(candidate, seen, names):
        new = dict(candidate)
        for name in names:
            # a page is only to blame where it was read
            page = name.removesuffix(".tsx")
            if name != "SKILL.md" and not (seen := {name: [s for s in seen[name] if f"help {page}" in s.get("What it ran", "")]})[name]:
                continue
            jobs = "\n\n".join("\n".join(f"{k}: {v}" for k, v in s.items() if v) for s in seen[name])
            for judge in random.sample(agents, 2):
                try:
                    with dspy.context(lm=bench.thinks(judge)):
                        p = dspy.Predict(Improve)(
                            name=name, text=candidate[name], jobs=jobs, failed_before="\n".join(failed[-8:]) or "nothing yet",
                            beside="\n\n".join(f"## {k}\n{v}" for k, v in engine.items() if k != "engine"),
                            words=f"{len(candidate[name].split())} words now; {round(bench.LIMIT * 0.95) if name == 'SKILL.md' else 1500} at most")
                except Exception as e:
                    note(kind="lost", error=repr(e)[:300])
                    continue
                text = candidate[name]
                for e in p.edits[:4]:
                    old, put = e.get("old", ""), e.get("new", "")
                    text = f"{text.rstrip()}\n\n{put}\n" if not old else text.replace(old, put) if text.count(old) == 1 else text
                if text != candidate[name]:
                    new[name] = text
                    note(kind="change", by=judge, of=bench.key({**candidate, **engine}), key=bench.key({**new, **engine}), part=name, found=p.found, edits=p.edits)
                    (at / f"{bench.key({**new, **engine})}.json").write_text(json.dumps({**new, **engine}, indent=1))
                    break
        return new

    class Watch:
        def on_candidate_rejected(self, e):
            last = [json.loads(l) for l in log.read_text().splitlines() if '"change"' in l][-1:]
            failed.extend(f"- {x['found']}: " + "; ".join(q.get("new", "")[:160] for q in x["edits"]) for x in last)
            note(kind="rejected", why=str(e.get("reason", ""))[:200])

        def on_candidate_accepted(self, e):
            note(kind="accepted", score=e.get("new_score"))

    best = optimize_anything(
        seed_candidate=first, evaluator=tried, dataset=jobs(o.train, "t"), valset=jobs(o.val, "v"),
        config=GEPAConfig(
            engine=EngineConfig(run_dir=str(at / "gepa"), parallel=True, max_workers=o.at_once, candidate_selection_strategy="pareto"),
            reflection=ReflectionConfig(reflection_minibatch_size=4, custom_candidate_proposer=propose),
            stop_callbacks=lambda state: time.time() > ends or (at / "stop").exists(), callbacks=[Watch()]))
    (at / "best.json").write_text(json.dumps({**best.best_candidate, **engine}, indent=1))
    print("best", bench.key({**best.best_candidate, **engine}), [round(s, 3) for s in best.val_aggregate_scores])


if __name__ == "__main__":
    main()
