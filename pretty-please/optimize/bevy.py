#!/usr/bin/env python3
"""Does the Bevy skills library teach? Zoo fn bench.bevy.write (GLM 5.3 Flash) writes one composition per row of its evals
(a 3D or game brief, and what its source must use), with a `craft` tool to read the guides: motion and bevy are in the
system prompt (the row's inputs), the bevy topics behind the tool, each read through `raea guide NAME`, the one rule
that finds a guide wherever the skill keeps it (the guides moved once and this read paths that were gone; B044).
Each first answer is rendered at its first, middle and last frame with raea. A first-try success renders all
three frames, its middle frame isn't blank, and its source holds to the row's expect.
Tokens and cost come from OpenRouter's usage. Writes OUT/results.json and prints the table.
The library's "before" arm (the motion files before it, at a commit of the private history before public raea) can't
be read from this repository, so only the library as it is now is measured.
   pretty-please/optimize/bevy.py [--samples N] [--out DIR]
"""
import concurrent.futures as cf, json, os, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "zoo/python"), str(ROOT / "zoo/providers/openrouter")]
import openrouter_chat, zoo_fns, zoo_prompts  # noqa: E402

FN = zoo_fns.FNS["bench.bevy.write"]
MODEL = FN["model"]
PRICE_IN, PRICE_OUT = 0.048e-6, 0.20e-6  # $ per token (OpenRouter, 2026-10-18)
BIN = ROOT / "target/release/raea"
ARGS = sys.argv[1:]
SAMPLES = int(ARGS[ARGS.index("--samples") + 1]) if "--samples" in ARGS else 3
OUT = pathlib.Path(ARGS[ARGS.index("--out") + 1]) if "--out" in ARGS else pathlib.Path(os.environ.get("TMPDIR", "/tmp")) / "raea-bevy-eval"


def rows():
    """the function's eval rows, each input's {"$file": path} read from the repo (pretty-please/optimize/rows.ts rows)"""
    read = lambda v: (ROOT / v["$file"]).read_text() if isinstance(v, dict) and "$file" in v else v
    rs = [json.loads(l) for l in (ROOT / "zoo/fns/bench.bevy.write/evals.jsonl").read_text().splitlines() if l.strip()]
    return [{**r, "input": {k: read(v) for k, v in r["input"].items()}} for r in rs]


BRIEFS = rows()


# the guides the craft tool offers, by the names `raea guide` takes (its list: raea guide)
GUIDES = ["motion", "compositions", "timing", "animating", "assets", "3d", "games", "rendering", "bevy"] + \
    [f"bevy/{t}" for t in ["scene", "lights", "materials", "meshes", "animation", "games", "assets", "post", "limits"]]


def craft_files():
    """name -> text for the craft tool, each from `raea guide NAME` in this checkout. A guide raea can't find stops the
    run before any model is asked."""
    files = {}
    for n in GUIDES:
        p = subprocess.run(["env", f"RAEA_HOME={ROOT}", str(BIN), "guide", n], capture_output=True, text=True)
        if p.returncode != 0 or not p.stdout.strip():
            raise SystemExit(f"run.py: raea guide {n} refused: {(p.stdout + p.stderr).strip()[:300]}")
        files[n] = p.stdout
    return files


def fill(template, row):
    return re.sub(r"\{\{([A-Za-z0-9_]+)\}\}", lambda m: row["input"][m[1]], template)


def chat(messages, tools):
    """the function's request (zoo/gen_fns.py request: its model, fields and JSON answer), with the craft tool"""
    body = {"model": MODEL, "messages": messages, "tools": tools, **FN["params"], "usage": {"include": True},
            "response_format": {"type": "json_object"}}
    return openrouter_chat.chat(body, timeout=600, tries=4, backoff=5)


def source_of(answer):
    """the answer's source, read leniently as the zoo's runtimes read a JSON answer (a fence or words around it)"""
    try:
        got = json.loads(answer[answer.index("{"):answer.rindex("}") + 1])
    except ValueError:
        return None
    return got.get("source") if isinstance(got, dict) and isinstance(got.get("source"), str) else None


def write(cond, brief, k):
    files = craft_files()
    tools = [{"type": "function", "function": {"name": "craft", "description": zoo_prompts.say("bench.bevy.craft"),
              "parameters": {"type": "object", "properties": {"name": {"type": "string", "enum": sorted(files)}}, "required": ["name"]}}}]
    msgs = [{"role": "system", "content": fill(FN["system"], brief)}, {"role": "user", "content": fill(FN["user"], brief)}]
    usage = {"in": 0, "out": 0, "reads": []}
    for _ in range(16):
        r = chat(msgs, tools)
        u = r.get("usage", {})
        usage["in"] += u.get("prompt_tokens", 0)
        usage["out"] += u.get("completion_tokens", 0)
        m = r["choices"][0]["message"]
        calls = m.get("tool_calls") or []
        msgs.append({k2: v for k2, v in m.items() if k2 in ("role", "content", "tool_calls")})
        if not calls:
            return m.get("content") or "", usage
        for c in calls:
            try:
                name = json.loads(c["function"]["arguments"] or "{}").get("name", "")
            except json.JSONDecodeError:
                name = ""
            usage["reads"].append(name)
            msgs.append({"role": "tool", "tool_call_id": c["id"], "content": files.get(name) or zoo_prompts.say("bench.bevy.no_craft", name=repr(name), names=", ".join(sorted(files)))})
    return "", usage


def frames_of(src):
    m = re.search(r"durationInFrames=\{(\d+)\}", src) or re.search(r"durationInFrames:\s*(\d+)", src)
    if m:
        return int(m.group(1))
    m = re.search(r"const\s+\w*(?:FRAMES|DURATION)\w*\s*=\s*(\d+)", src)
    return int(m.group(1)) if m else 60


def luma_range(png):
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", str(png), "-vf", "signalstats,metadata=print:file=-", "-f", "null", "-"], capture_output=True, text=True).stdout
    hi = re.search(r"YMAX=(\d+)", out)
    lo = re.search(r"YMIN=(\d+)", out)
    return int(hi.group(1)) - int(lo.group(1)) if hi and lo else 0


def score_answer(cond, brief, k, answer):
    d = OUT / f"{cond}-{brief['id']}-{k}"
    (d / "media").mkdir(parents=True, exist_ok=True)
    (d / "media/model.glb").write_bytes((ROOT / "sdk/raea/bench/bevy/model/media/spinner.glb").read_bytes())
    (d / "media/poster.png").write_bytes((ROOT / "sdk/raea/bench/bevy/planes/media/poster.png").read_bytes())
    (d / "answer.md").write_text(answer)
    src = source_of(answer)
    res = {"cond": cond, "brief": brief["id"], "sample": k, "code": src is not None and "registerRoot" in src}
    if not res["code"]:
        res.update(ok=False, why="no JSON source with registerRoot")
        return res
    (d / "edit.tsx").write_text(src)
    want = brief["expect"]["source"]["$re"]
    res["features"] = bool(re.search(want, src))
    total = frames_of(src)
    for f in [0, total // 2, max(0, total - 1)]:
        p = subprocess.run(["nice", "-n", "15", str(BIN), "render", str(d / "edit.tsx"), "--frame", str(f), "-o", str(d / f"f{f}.png")], capture_output=True, text=True, timeout=300)
        if p.returncode != 0 or not (d / f"f{f}.png").exists():
            lines = (p.stdout + p.stderr).splitlines()
            last = [l for l in lines if l.startswith("REFUSED")] or [l for l in lines if l.strip() and "WARN" not in l and "logger" not in l]
            res.update(ok=False, renders=False, why=f"frame {f}: {last[-1][:300] if last else 'no output'}")
            return res
    res["renders"] = True
    res["blank"] = luma_range(d / f"f{total // 2}.png") < 8
    res["ok"] = res["renders"] and not res["blank"] and res["features"]
    if not res["ok"]:
        res["why"] = "blank middle frame" if res["blank"] else f"the source misses /{want}/"
    return res


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    conds = ["now"]
    craft_files()  # every guide found before anything is asked
    jobs = [(c, b, k) for c in conds for b in BRIEFS for k in range(SAMPLES)]
    answers = {}
    with cf.ThreadPoolExecutor(8) as ex:
        futs = {ex.submit(write, c, b, k): (c, b, k) for c, b, k in jobs}
        for fu in cf.as_completed(futs):
            c, b, k = futs[fu]
            try:
                answers[(c, b["id"], k)] = fu.result()
            except Exception as e:
                answers[(c, b["id"], k)] = ("", {"in": 0, "out": 0, "reads": [], "error": str(e)})
            print(f"wrote {c} {b['id']} {k}", file=sys.stderr)
    results = []
    for c, b, k in jobs:  # renders one at a time (the GPU)
        answer, usage = answers[(c, b["id"], k)]
        r = score_answer(c, b, k, answer)
        r.update(tokens_in=usage["in"], tokens_out=usage["out"], reads=usage["reads"], error=usage.get("error"))
        results.append(r)
        print(f"{c:6} {b['id']:9} {k}  {'OK ' if r['ok'] else 'no '} {r.get('why', '')}", file=sys.stderr)
    tin = sum(r["tokens_in"] for r in results)
    tout = sum(r["tokens_out"] for r in results)
    summary = {}
    for c in conds:
        rs = [r for r in results if r["cond"] == c]
        summary[c] = {"runs": len(rs), "first_try_ok": sum(r["ok"] for r in rs), "renders": sum(bool(r.get("renders")) for r in rs),
                      "by_brief": {b["id"]: sum(r["ok"] for r in rs if r["brief"] == b["id"]) for b in BRIEFS},
                      "avg_reads": round(sum(len(r["reads"]) for r in rs) / max(1, len(rs)), 1)}
    out = {"fn": FN["version"], "model": MODEL, "samples": SAMPLES, "summary": summary, "tokens_in": tin, "tokens_out": tout,
           "cost_usd": round(tin * PRICE_IN + tout * PRICE_OUT, 4), "results": results}
    (OUT / "results.json").write_text(json.dumps(out, indent=1))
    print(json.dumps({k: v for k, v in out.items() if k != "results"}, indent=1))


if __name__ == "__main__":
    main()
