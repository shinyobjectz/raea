"""Test deployed resource requests without importing Modal, building an image or accessing cloud secrets."""
import ast
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1] / "deploy" / "modal"


def worker(module, name):
    tree = ast.parse((root / f"{module}.py").read_text())
    values = {n.targets[0].id: n.value for n in tree.body if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)}

    def default(n):
        if isinstance(n, ast.Name):
            return default(values[n.id])
        if isinstance(n, ast.Call) and ast.unparse(n.func) in ("int", "float") and isinstance(n.args[0], ast.Call):
            lookup = n.args[0]
            assert isinstance(lookup.func, ast.Attribute) and lookup.func.attr == "get"
            return float(ast.literal_eval(lookup.args[1]))
        if isinstance(n, ast.BinOp) and isinstance(n.op, ast.Mult):
            return default(n.left) * default(n.right)
        return ast.literal_eval(n)

    fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == name)
    config = next(d for d in fn.decorator_list if ast.unparse(d.func) == "app.function")
    request = {k.arg: default(k.value) for k in config.keywords if k.arg in ("cpu", "memory", "scaledown_window", "buffer_containers")}
    for kw in config.keywords:
        if kw.arg is None and isinstance(kw.value, ast.Subscript) and ast.unparse(kw.value.value) == "SCALING":
            assert module == "farm" and ast.literal_eval(kw.value.slice) == name
            request.update(farm_plan.SCALING[name])
    return request


if len(sys.argv) == 1 or "farm" in sys.argv:
    sys.path.insert(0, str(root))
    import farm_plan

    assert farm_plan.RESERVED["cpu"] == (4, 4)
    coord = worker("farm", "coordinate")
    # Keep headroom for reading keys and joining frames. Budget the coordinator AND its idle spares.
    copies = 1 + coord.get("buffer_containers", 0)
    seconds = copies * coord["scaledown_window"]
    assert coord["cpu"] >= 8 and seconds * coord["cpu"] <= 960 and seconds * coord["memory"] <= 960 * 1024, coord
    for name in ("floor_run", "scene_run"):
        assert worker("farm", name)["scaledown_window"] <= 60, name
    pack = worker("farm", "pack_out")
    assert pack["cpu"] <= 1 and pack["memory"] <= 2048, pack

if len(sys.argv) == 1 or "library" in sys.argv:
    server = worker("ingest", "indexer")
    assert server["scaledown_window"] <= 120 and server["memory"] <= 8192, server
    for module, name in (("ingest", "library_job"), ("ingest", "index_job"), ("proxy", "proxy_job")):
        request = worker(module, name)
        assert request["scaledown_window"] <= 30 and request["cpu"] <= 4 and request["memory"] <= 6144, (name, request)
