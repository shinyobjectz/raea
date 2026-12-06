"""raea's model zoo from Python: the one way Python code asks which model it runs here, from where, and on what device
(zoo/README.md). Everything comes from zoo/zoo.tsv; nothing about a model is written down anywhere else.

    import raea_zoo as zoo           # sys.path gets $RAEA_ZOO/python (default ~/raea/zoo/python)
    zoo.target()                     # "cloud", "mac", "windows" or "linux"
    zoo.entry("unrender/whisper")    # this target's row: runtime, weights, where, licence, state, ...
    zoo.use("unrender/whisper")      # refuses a model with no row here, or one whose row here says none; logs the use
    zoo.device()                     # torch device for this target: cuda in the cloud, mps on a Mac, else cuda or cpu
    zoo.models("unrender")           # {name: row} of a project's models on this target

    python3 zoo/python/raea_zoo.py [PROJECT|KEY ...] [--target T]   the rows for a target (default: this machine's)

The target: RAEA_TARGET if set; cloud inside a Modal container (MODAL_TASK_ID) or with UNRENDER_IN_CLOUD=1; else the
machine's OS. A use is logged as a JSON line to $RAEA_ZOO_LOG when it's set (a project points it at a per-run file).
"""
import json, os, platform, sys, time
from pathlib import Path

ZOO = Path(os.environ.get("RAEA_ZOO") or Path(__file__).resolve().parent.parent)
TSV = ZOO / "zoo.tsv"
COLS = ["key", "targets", "state", "runtime", "weights", "where", "licence", "reviewed", "note"]
TARGETS = ("cloud", "mac", "windows", "linux")
_rows = None


def target():
    t = os.environ.get("RAEA_TARGET")
    if t:
        assert t in TARGETS, f"RAEA_TARGET={t}: one of {TARGETS}"
        return t
    if os.environ.get("MODAL_TASK_ID") or os.environ.get("UNRENDER_IN_CLOUD") == "1":
        return "cloud"
    return {"Darwin": "mac", "Windows": "windows"}.get(platform.system(), "linux")


def _targets(s):
    return set(s.replace("desktop", "mac+windows+linux").split("+"))


def rows():
    global _rows
    if _rows is None:
        _rows = []
        for ln in TSV.read_text().splitlines():
            if not ln.strip() or ln.startswith("#"):
                continue
            r = dict(zip(COLS, ln.split("\t")))
            r["targets"] = _targets(r["targets"])
            _rows.append(r)
    return _rows


def entry(key, on=None):
    """key's row for target `on` (default this one): its own row, else its project's project/* row"""
    on = on or target()
    own = [r for r in rows() if r["key"] == key]
    if not own:
        raise KeyError(f"{key} isn't in the zoo ({TSV}): add its rows for every target before it runs")
    for r in own + [r for r in rows() if r["key"] == key.split("/")[0] + "/*"]:
        if on in r["targets"]:
            return r
    raise KeyError(f"{key} has no row for {on} in {TSV}")


def use(key, on=None):
    """the row this target runs key with; refuses a key not in the zoo, or one whose row here is state none"""
    r = entry(key, on)
    if r["state"] == "none":
        raise RuntimeError(f"{key} doesn't run on {on or target()} ({r['note'] or 'state none in the zoo'})")
    log = os.environ.get("RAEA_ZOO_LOG")
    if log:
        with open(log, "a") as f:
            f.write(json.dumps({"model": key, "on": on or target(), "by": Path(sys.argv[0]).name, "t": round(time.time())}) + "\n")
    return r


def models(project, on=None):
    """{name: row} of a project's models that have a row (not none) on this target"""
    out = {}
    for k in dict.fromkeys(r["key"] for r in rows() if r["key"].startswith(project + "/") and not r["key"].endswith("/*")):
        r = entry(k, on)
        if r["state"] != "none":
            out[k.split("/", 1)[1]] = r
    return out


def device(mac="mps"):
    """the torch device for this target: CUDA in the cloud; on a Mac what the caller asks for (mps), if it's there"""
    import torch
    if torch.cuda.is_available():
        return "cuda"
    if target() == "mac" and mac == "mps" and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


if __name__ == "__main__":
    args = sys.argv[1:]
    on = None
    if "--target" in args:
        i = args.index("--target")
        on = args[i + 1]
        del args[i:i + 2]
    on = on or target()
    keys = dict.fromkeys(r["key"] for r in rows() if not r["key"].endswith("/*"))
    if args:
        keys = [k for k in keys if any(k == a or k.startswith(a + "/") for a in args)]
    print(f"target {on} ({TSV})")
    for k in keys:
        r = entry(k, on)
        print(f"  {k:28} {r['state']:8} {r['runtime'][:60]:60} {r['weights'][:50]}")
