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

DIR holds train.jsonl, val.jsonl and test.jsonl: eval rows ({id, input, expect}, zoo/fns/<fn>/evals.jsonl's shape), or
story rows ({i, kind, prompt, answer}, sdk/story/eval/extract.ts rows). Train and val are apart (story rows split by
story); test is held out from both and read only by compare. optimize writes OUT/best.txt (the best candidate's system
text) beside gepa's own run files; compare asks the live prompt and best.txt on the same held-out rows and adopts the
candidate only when its gain beats noise: a paired bootstrap 95% interval of the per-row difference above 0, a mean gain
of at least 0.03, and (story.extract) valid and holds no lower by more than 0.01. It prints the verdict, and writes
OUT/compare.json; adopting is a person's pull request that puts best.txt into the function's prompt.md.
"""
import json
import random
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "zoo" / "python"))
from zoo_fns import FNS  # noqa: E402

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
        out.append({"id": f"{r['i']}:{r.get('kind', '')}", "input": {"script": r["prompt"]}, "expect": r["answer"]} if "prompt" in r else r)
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
    return [by.get(r["id"], {"id": r["id"], "score": 0.0, "feedback": ["not asked"], "out": None}) for r in batch]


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


def adapter(fn):
    from gepa.core.adapter import EvaluationBatch

    class Adapter:
        propose_new_texts = None  # gepa's own proposer writes the candidates, through reflect()

        def evaluate(self, batch, candidate, capture_traces=False):
            got = score(fn, batch, candidate["system"])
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
    train = rows(d / "train.jsonl")
    val = rows(d / "val.jsonl")
    random.Random(0).shuffle(train)
    random.Random(1).shuffle(val)
    train, val = train[: int(arg("--train", "60"))], val[: int(arg("--val", "30"))]
    assert not {r["id"] for r in train} & {r["id"] for r in val}, "train and val share a row"
    res = gepa.optimize(seed_candidate={"system": seed}, trainset=train, valset=val, adapter=adapter(fn), reflection_lm=reflect,
                        max_metric_calls=int(arg("--calls", "400")), reflection_minibatch_size=3, stop_callbacks=[SPEND],
                        run_dir=str(out), seed=0, raise_on_exception=False)
    best = res.best_candidate["system"]
    (out / "best.txt").write_text(best)
    print(json.dumps({"fn": fn, "candidates": res.num_candidates, "metric_calls": res.total_metric_calls, "val": res.val_aggregate_scores[res.best_idx] if hasattr(res, "val_aggregate_scores") else None,
                      "best_is_seed": best == seed, "usd": round(SPEND.usd, 4), "best": str(out / "best.txt")}))


def compare(fn, d, out):
    test = rows(d / "test.jsonl")
    random.Random(2).shuffle(test)
    test = test[: int(arg("--test", "100"))]
    cap = float(arg("--cap", "10")) / 2
    live = score(fn, test, None, cap)
    cand = score(fn, test, (out / "best.txt").read_text(), cap)
    diff = [c["score"] - l["score"] for l, c in zip(live, cand)]
    rng = random.Random(3)
    boots = sorted(sum(rng.choice(diff) for _ in diff) / len(diff) for _ in range(2000))
    lo, hi = boots[50], boots[1949]
    mean = lambda xs: sum(xs) / max(1, len(xs))  # noqa: E731
    gates = {}
    for part in ("valid", "holds"):
        if all(part in (g.get("parts") or {}) for g in live + cand):
            gates[part] = {"live": mean([g["parts"][part] for g in live]), "candidate": mean([g["parts"][part] for g in cand])}
    held = all(g["candidate"] >= g["live"] - 0.01 for g in gates.values())
    adopt = lo > 0 and mean(diff) >= 0.03 and held
    r = {"fn": fn, "rows": len(test), "live": mean([g["score"] for g in live]), "candidate": mean([g["score"] for g in cand]),
         "gain": mean(diff), "ci95": [lo, hi], "gates": gates, "adopt": adopt, "usd": round(SPEND.usd, 4)}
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
