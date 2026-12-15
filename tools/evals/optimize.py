"""GEPA, the optimizer, over one zoo function's [system] prompt, offline (plan: "Prompt functions and evals"). Never in
a run, never a gate. The task model is the function's own production model (its zoo/fns.tsv row): tools/evals/score.ts
asks it and scores each answer by the function's metric, with feedback (Python never renders a prompt). The reflection
model writes the candidate prompts: a workspace's own sign-in asked through raea cloud, `bun tools/evals/judge.ts reflect`
(--by claude, the default, or codex or antigravity; raea cloud keeps its use as the evals' under "evals reflect"). Nothing
is asked at or over the eval layer's month cap: `bun tools/evals/spend.ts check` runs before the first score and
each GEPA step (score.ts checks again), with judge.ts's raea cloud flags, the key read once and passed on stdin.

    uv run --with gepa==0.1.4 python tools/evals/optimize.py optimize FN --rows DIR --run-dir OUT --key KEY|@FILE
        [--by claude] [--train 60] [--val 30] [--calls 400] [--cap 15]
    uv run --with gepa==0.1.4 python tools/evals/optimize.py compare FN --rows DIR --run-dir OUT --key KEY|@FILE
        [--test 100] [--cap 10]

DIR holds train.jsonl, val.jsonl and test.jsonl: eval rows ({id, family, input, expect}, zoo/fns/<fn>/evals.jsonl's shape), or
story rows ({i, kind, prompt, answer}, sdk/story/eval/extract.ts rows). Use one family per independent brief across revisions (story rows default to story id).
Legacy rows without a family support exploration only. Train and val are apart; test is held out from both and read only by compare. optimize writes OUT/best.txt (the best candidate's system
text) beside gepa's own run files; compare asks the live prompt and best.txt on the same held-out rows and adopts the
candidate only when its gain beats noise: a paired bootstrap 95% interval of the per-family difference above 0, a mean gain
of at least 0.03, and (story.extract) valid and holds no lower by more than 0.01. At least six families must change. It prints the verdict, and writes
OUT/compare.json; adopting is a person's pull request that puts best.txt into the function's prompt.md.
"""
import json
import time
import random
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "zoo" / "python"))
from zoo_fns import FNS  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parent))
from families import MetricBudget, compare_scores, digest, freeze  # noqa: E402

BUDGET_S = 20 * 60
# raea cloud's flags for spend.ts, score.ts and judge.ts reflect, the key on their stdin (main sets both)
CLOUD, KEY = [], ""


def arg(k, d=None):
    return sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d


def rows(path):
    out = []
    for line in Path(path).read_text().splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        out.append({"id": f"{r['i']}:{r.get('kind', '')}", "family": str(r.get("family", r["i"])), "input": {"script": r["prompt"]}, "expect": r["answer"]} if "prompt" in r else r)
    return out


def under_cap():
    """spend.ts check: False at or over the month's cap, or when the month can't be read (it says which)."""
    return subprocess.run(["bun", str(ROOT / "tools/evals/spend.ts"), "check", *CLOUD], input=KEY, text=True, timeout=120).returncode == 0


class Spend:
    usd = 0.0

    def __call__(self, _state):
        return self.usd >= float(arg("--cap", "15")) or not under_cap()


SPEND = Spend()


def score(fn, batch, system=None, cap=5.0):
    """score.ts over the batch: one {id, score, feedback, out, parts} a row, in the batch's order."""
    started = time.monotonic()
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "rows.jsonl").write_text("".join(json.dumps(r) + "\n" for r in batch))
        cmd = ["bun", str(ROOT / "tools/evals/score.ts"), fn, "--rows", f"{d}/rows.jsonl", "--out", f"{d}/out.jsonl", "--cap", str(cap), *CLOUD]
        if system is not None:
            (Path(d) / "system.txt").write_text(system)
            cmd += ["--system", f"{d}/system.txt"]
        p = subprocess.run(cmd, input=KEY, capture_output=True, text=True, timeout=BUDGET_S)
        got = [json.loads(x) for x in (Path(d) / "out.jsonl").read_text().splitlines()] if (Path(d) / "out.jsonl").exists() else []
        if p.returncode != 0:
            raise RuntimeError(f"score.ts {fn}: {(p.stderr or p.stdout).strip().splitlines()[-1:]}")
    last = got.pop() if got and "done" in got[-1] else {"usd": sum(g.get("usd", 0) for g in got)}
    SPEND.usd += last["usd"]
    by = {g["id"]: g for g in got}
    if len(by) != len(batch) or len(got) != len(batch):
        raise ValueError("incomplete scoring batch")
    ordered = [by[r["id"]] for r in batch]
    if arg("--run-dir"):
        with (Path(arg("--run-dir")) / "scores.jsonl").open("a") as file:
            print(json.dumps({"seconds": time.monotonic() - started, "results": ordered}), file=file)
    return ordered


def reflect(prompt):
    """The reflection model: judge.ts reflect, the workspace's --by sign-in asked through raea cloud."""
    text = prompt if isinstance(prompt, str) else "\n\n".join(str(m.get("content", "")) for m in prompt)
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "prompt.txt").write_text(text)
        p = subprocess.run(["bun", str(ROOT / "tools/evals/judge.ts"), "reflect", "--prompt", f"{d}/prompt.txt", "--by", arg("--by", "claude"), *CLOUD],
                           input=KEY, capture_output=True, text=True, timeout=BUDGET_S + 120)
        if p.returncode != 0:
            raise RuntimeError(f"judge.ts reflect: {(p.stderr or p.stdout).strip().splitlines()[-1:]}")
        return p.stdout


def adapter(fn, budget):
    from gepa.core.adapter import EvaluationBatch

    class Adapter:
        propose_new_texts = None  # gepa's own proposer writes the candidates, through reflect()

        def evaluate(self, batch, candidate, capture_traces=False):
            budget.charge(len(batch))
            got = score(fn, batch, candidate["system"], float(arg("--cap", "15")) - SPEND.usd)
            return EvaluationBatch(outputs=[g.get("out") for g in got], scores=[float(g["score"]) for g in got],
                                   trajectories=[{"input": r["input"], **g} for r, g in zip(batch, got)] if capture_traces else None)

        def make_reflective_dataset(self, candidate, eval_batch, components_to_update):
            cut = lambda x, n: (x if isinstance(x, str) else json.dumps(x))[:n]  # noqa: E731
            return {c: [{"Inputs": cut(t["input"], 4000), "Generated Outputs": cut(t.get("out"), 4000),
                         "Feedback": f"score {t['score']:.2f}. " + ("; ".join(t.get("feedback") or []) or "nothing wrong found")}
                        for t in eval_batch.trajectories] for c in components_to_update}

    return Adapter()


def optimize(fn, d, out):
    import gepa

    seed = FNS[fn]["system"]
    train, val = rows(d / "train.jsonl"), rows(d / "val.jsonl")
    control = freeze(FNS[fn]["version"], train=train, val=val)
    record = out / "control.json"
    if not record.exists() and (out / "gepa_state.bin").exists():
        raise ValueError("cannot verify legacy optimizer state")
    if record.exists() and json.loads(record.read_text()) != control:
        raise ValueError("different training data or seed in run directory")
    if (out / "compare.json").exists():
        raise ValueError("test already used in this run")
    record.write_text(json.dumps(control))
    random.Random(0).shuffle(train)
    random.Random(1).shuffle(val)
    train, val = train[: int(arg("--train", "60"))], val[: int(arg("--val", "30"))]
    if not train or not val:
        raise ValueError("missing training or validation data")
    batch = min(3, len(train))
    budget = MetricBudget(int(arg("--calls", "400")), batch, len(val))
    res = gepa.optimize(seed_candidate={"system": seed}, trainset=train, valset=val, adapter=adapter(fn, budget), reflection_lm=reflect,
                        max_metric_calls=budget.limit, reflection_minibatch_size=batch, stop_callbacks=[budget, SPEND],
                        run_dir=str(out), seed=0, raise_on_exception=True)
    best = res.best_candidate["system"]
    (out / "best.txt").write_text(best)
    (out / "candidate.json").write_text(json.dumps({"control": digest(control), "candidate": digest(best)}))
    print(json.dumps({"fn": fn, "candidates": res.num_candidates, "metric_calls": res.total_metric_calls, "val": res.val_aggregate_scores[res.best_idx] if hasattr(res, "val_aggregate_scores") else None,
                      "best_is_seed": best == seed, "usd": round(SPEND.usd, 4), "best": str(out / "best.txt")}))


def compare(fn, d, out):
    train, val, test = (rows(d / f"{split}.jsonl") for split in ("train", "val", "test"))
    frozen = freeze(FNS[fn]["version"], train=train, val=val, test=test)
    test_hash = frozen.pop("test")
    best = (out / "best.txt").read_text()
    if json.loads((out / "candidate.json").read_text()) != {"control": digest(frozen), "candidate": digest(best)}:
        raise ValueError("changed data, seed or candidate")
    if (out / "compare.json").exists():
        raise ValueError("test already used in this run")
    random.Random(2).shuffle(test)
    test = test[: int(arg("--test", "100"))]
    if not test:
        raise ValueError("empty test sample")
    r = {"fn": fn, "test": test_hash, "candidate_hash": digest(best)}
    if best == FNS[fn]["system"]:
        r.update({"decision": "unchanged", "adopt": False, "usd": 0, "rows": 0})
    else:
        cap = float(arg("--cap", "10")) / 2
        live = score(fn, test, None, cap)
        cand = score(fn, test, best, cap)
        r.update(compare_scores(test, live, cand, story=fn == "story.extract"))
        if not all("family" in row for row in train + val):
            r.update({"decision": "insufficient", "adopt": False})
        r["usd"] = round(SPEND.usd, 4)
    (out / "compare.json").write_text(json.dumps(r, indent=1) + "\n")
    print(json.dumps(r))


if __name__ == "__main__":
    verb, fn = sys.argv[1], sys.argv[2]
    if fn not in FNS:
        sys.exit(f"gepa: {fn} isn't a zoo function")
    d, out = Path(arg("--rows")), Path(arg("--run-dir"))
    key = arg("--key", "")
    KEY = Path(key[1:]).read_text().strip() if key.startswith("@") else key
    CLOUD = ["--key", "@/dev/stdin", *[x for k in ("--workspace", "--api") if arg(k) for x in (k, arg(k))]]
    if not under_cap():
        sys.exit(1)
    out.mkdir(parents=True, exist_ok=True)
    {"optimize": optimize, "compare": compare}[verb](fn, d, out)
