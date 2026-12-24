"""The same bounds apply to simultaneous jobs, new builds and requested parallelism."""
import ast
from concurrent.futures import Future
from pathlib import Path
import sys

directory = Path(__file__).resolve().parents[1] / "deploy" / "modal"
sys.path.insert(0, str(directory))
import farm_plan as plan

limits = plan.SCALING
assert limits["coordinate"]["max_containers"] == 2
assert limits["coordinate"]["buffer_containers"] == 0
assert limits["raea_cpu_run"]["max_containers"] <= 8
for name in ("raea_run", "blender_run"):
    assert limits[name]["max_containers"] == 1
for name, policy in limits.items():
    assert 0 < policy["max_containers"] <= 8 and 2 <= policy["scaledown_window"] <= 30
    assert not policy.get("min_containers") and not policy.get("buffer_containers")
assert plan.parallelism({}) == {"cpus": 4, "gpus": 1}
assert plan.parallelism({"cpus": "0"})["cpus"] == 0
assert plan.parallelism({"cpus": "2"})["cpus"] == 2
for requested in ("800", "999999999999"):
    assert plan.parallelism(dict(cpus=requested, gpus=requested)) == plan.parallelism({})
# Check each deployed function gets a policy. No Modal dependency or network in CI.
tree = ast.parse((directory / "farm.py").read_text())
deployed = set()
for fn in tree.body:
    for decorator in getattr(fn, "decorator_list", []):
        if isinstance(decorator, ast.Call) and ast.unparse(decorator.func) == "app.function":
            deployed.add(fn.name)
            assert any(kw.arg is None and ast.unparse(kw.value) == f"SCALING[{fn.name!r}]" for kw in decorator.keywords), fn.name
assert deployed == set(limits), deployed ^ set(limits)


# No with_options on this worker. All requested parts must use the same pool, including a short last batch.
class Pool:
    def __init__(self):
        self.outstanding = self.peak = 0

    def spawn(self, job, args, frames, first):
        self.outstanding += 1
        self.peak = max(self.peak, self.outstanding)
        pending = Future()
        pending.set_result(dict(code=0, first=first, s=1, frames=1))
        pending.get = pending.result

        def cancel():
            self.outstanding -= 1

        pending.cancel = cancel
        return pending


pool, got = Pool(), []
calls = [("job", ["render"], [n], n) for n in range(201)]
assert plan.hedged(pool, "CPU", calls, lambda *_: None, "frames", most=4, got=got) == 0
assert (pool.peak, pool.outstanding) == (4, 0)
assert sorted(r["first"] for r in got) == list(range(len(calls)))
print("ok 201 parts completed on the shared pool, four at a time")
