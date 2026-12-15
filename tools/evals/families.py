"""Independent brief families for offline evaluation. Each family gets one vote, however many edits it has."""
import hashlib
import json
import math
import random
from collections import defaultdict
from statistics import mean


class MetricBudget:
    """Bound each batch and reserve a complete iteration before paying for another reflection."""
    def __init__(self, limit, batch, validation):
        if limit < validation:
            raise ValueError("budget below validation size")
        self.limit = limit
        self.iteration = 2 * batch + validation
        self.used = 0

    def charge(self, size):
        if self.used + size > self.limit:
            raise ValueError("metric call limit")
        self.used += size

    def __call__(self, state):
        return self.limit - max(self.used, state.total_num_evals) < self.iteration


def digest(x):
    return hashlib.sha256(json.dumps(x, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def freeze(version, **splits):
    seen = {}
    record = {"version": version}
    for split, rows in splits.items():
        if not rows:
            raise ValueError(f"empty {split}")
        ids = set()
        for row in rows:
            key = row["id"]
            if not key or key in ids:
                raise ValueError(f"missing or duplicate id in {split}")
            ids.add(key)
            family = row.get("family", key)
            if not isinstance(family, str) or not family.strip():
                raise ValueError(f"empty family in {split}")
            for kind, value in (("id", key), ("family", family.strip()), ("input", digest([row["input"], row.get("attach")]))):
                other = seen.setdefault((kind, value), split)
                if other != split:
                    raise ValueError(f"{other} and {split} share {kind}")
        record[split] = digest(sorted(rows, key=lambda r: r["id"]))
    return record


def compare_scores(rows, live, candidate, story=False):
    grouped = defaultdict(list)
    if not rows or len(live) != len(rows) or len(candidate) != len(rows):
        raise ValueError("incomplete comparison")
    for r, a, b in zip(rows, live, candidate):
        if r["id"] != a["id"] or r["id"] != b["id"] or not all(0 <= x["score"] <= 1 for x in (a, b)):
            raise ValueError("unpaired or invalid scores")
        grouped[r.get("family", r["id"]).strip()].append((a, b))

    def means(part=None):
        def value(x):
            return x["parts"][part] if part else x["score"]
        return [[mean(value(pair[i]) for pair in group) for group in grouped.values()] for i in range(2)]

    control, trial = means()
    diff = [b - a for a, b in zip(control, trial)]
    gates = {}
    for part in ("valid", "holds"):
        if story or all(part in (g.get("parts") or {}) for g in live + candidate):
            a, b = means(part)
            gates[part] = {"live": mean(a), "candidate": mean(b)}
    held = all(g["candidate"] >= g["live"] - 0.01 for g in gates.values())
    # Fewer than six non-tied pairs cannot attain p < .05 in a two-sided exact sign test.
    # Keep a descriptive interval separate from the decision. Never promote from ungrouped rows.
    n = sum(d != 0 for d in diff)
    labeled = all("family" in r for r in rows)
    complete = all(g.get("out") is not None and not g.get("failed") for g in live + candidate)
    sufficient = labeled and complete and n >= math.ceil(math.log2(2 / 0.05))
    interval = None
    if len(diff) > 1:
        rng = random.Random(3)
        boots = sorted(sum(rng.choices(diff, k=len(diff))) / len(diff) for _ in range(2000))
        interval = [boots[50], boots[1949]]
    passed = bool(sufficient and interval and interval[0] > 0 and mean(diff) >= 0.03 and held)
    return {"rows": len(rows), "families": len(diff), "changed": n, "live": mean(control), "candidate": mean(trial),
            "gain": mean(diff), "ci95": interval, "gates": gates, "adopt": passed,
            "decision": "review" if passed else "insufficient" if not sufficient else "keep"}
