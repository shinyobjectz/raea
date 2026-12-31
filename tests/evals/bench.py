"""How well agents work with raea's skill, and how to make the skill better. README.md says how it's used.

A concept is a made-up job: its kind, size, length and number are drawn by lot, and a model writes the brief a client would
send. An agent gets that brief, raea and one version of the skill. What it hands in is measured, then judged beside what
another version of the skill led to, by a model of each maker, neither of them told which is which.
"""
import hashlib, json, os, random, re, shutil, signal, subprocess, sys, tempfile, threading, time
from pathlib import Path

import dspy
from dspy.lm15 import Message, Response, Usage

REPO = Path(__file__).resolve().parents[2]
TOP = Path(os.environ.get("RAEA_BENCH", Path.home().parent / "Shared/raea-bench" if sys.platform == "darwin" else "/tmp/raea-bench"))
# what an agent is told: the skill, and what `raea help NAME` shows
PARTS = {"SKILL.md": REPO / "skills/raea/SKILL.md", **{f.name: f for f in sorted((REPO / "sdk/help").glob("*.tsx"))}}
MODELS = {"claude": "claude-sonnet-5-6", "codex": "gpt-6.2-sol"}
JUDGES = {"claude": "claude-opus-5-6", "codex": "gpt-6.3-astra"}
MOST = 15 * 60  # seconds an agent has, and twice as many for the two highest reaches
LIMIT = 700  # words of SKILL.md before it costs

# ---- the two agents, each with nothing of whoever's computer this is ----------------------------------------------------

HOME = os.environ["HOME"]
OFF = ["plugins", "apps", "browser_use", "computer_use", "image_generation"]


def claude(cwd, prompt, model, tools=("Read",), schema=None, effort="medium", most=MOST, images=()):
    # every command may run, as none can leave the sandbox: else it's refused what it would have been allowed by whoever's there
    walls = {"permissions": {"allow": ["Bash"]} if "Bash" in tools else {},
             "sandbox": {"enabled": True, "failIfUnavailable": True, "autoAllowBashIfSandboxed": True,
                         "allowUnsandboxedCommands": False, "filesystem": {"denyRead": [HOME]}}}
    line = ["claude", "-p", "--model", model, "--effort", effort, "--setting-sources", "project", "--strict-mcp-config",
            "--no-session-persistence", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits",
            "--settings", json.dumps(walls), *(["--json-schema", json.dumps(schema)] if schema else []),
            "--tools", ",".join(tools)]
    if images:
        prompt += "\n\nLook at these files first: " + ", ".join(images)
    return run(line, cwd, prompt, {"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1"}, most)


def codex(cwd, prompt, model, tools=(), schema=None, effort="medium", most=MOST, images=()):
    mine = {str(p / "SKILL.md") for d in Path(HOME, ".codex/skills").glob("[!.]*") for p in (d, d.resolve())}
    line = ["codex", "exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules",
            "--no-read-memories", "--no-subagents", "-s", "workspace-write" if tools else "read-only", "-m", model,
            "--effort", effort, "--json", *(x for o in OFF for x in ("--disable", o)), "-c",
            "skills.config=[" + ",".join(f"{{path={json.dumps(p)},enabled=false}}" for p in mine) + "]"]
    if schema:
        (f := Path(cwd, "schema.json")).write_text(json.dumps(schema))
        line += ["--output-schema", str(f)]
    for i in images:
        line += ["-i", i]
    (TOP / "home").mkdir(exist_ok=True)
    return run([*line, "-"], cwd, prompt, {"HOME": str(TOP / "home"), "CODEX_HOME": f"{HOME}/.codex"}, most)


GOING = set()
QUIET = 7 * 60  # seconds with nothing said or done, after which its maker's service is taken to have lost it


def stopped(*_):
    """Whatever stops this stops the agents it started, which are on their own otherwise."""
    for pid in list(GOING):
        try:
            os.killpg(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    os._exit(1)


for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
    signal.signal(s, stopped)


def run(line, cwd, prompt, env, most):
    """Runs one to its end, or for as long as it may, and gives what it said last, what it did and what it used."""
    p = subprocess.Popen(line, cwd=cwd, env={**os.environ, **env, "PATH": f"{cwd}/.bin:{os.environ['PATH']}"}, text=True,
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    GOING.add(p.pid)
    lines, wrong, heard, late, began = [], [], [time.time()], False, time.time()

    def hear(pipe, to):
        for l in pipe:
            to.append(l)
            heard[0] = time.time()

    ears = [threading.Thread(target=hear, args=x, daemon=True) for x in ((p.stdout, lines), (p.stderr, wrong))]
    for t in ears:
        t.start()
    p.stdin.write(prompt), p.stdin.close()
    for _ in range(most + 1):
        try:
            p.wait(timeout=1)
            break
        except subprocess.TimeoutExpired:
            late = "late" if time.time() - began > most else "quiet" if time.time() - heard[0] > QUIET else False
            if late:
                break
    if p.poll() is None:
        os.killpg(p.pid, signal.SIGKILL)
        p.wait()
    GOING.discard(p.pid)
    for t in ears:
        t.join(5)
    out, err = "".join(lines), "".join(wrong)
    said, used, cost = "", 0, 0.0
    for l in out.splitlines():
        try:
            e = json.loads(l)
        except ValueError:
            continue
        if e.get("type") == "result":  # Claude Code
            said = json.dumps(e["structured_output"]) if e.get("structured_output") else e.get("result", "")
            u, cost = e.get("usage", {}), e.get("total_cost_usd", 0)
            used = u.get("output_tokens", 0) + u.get("input_tokens", 0) + u.get("cache_creation_input_tokens", 0)
            if e.get("is_error"):
                err, said = err + said, ""
        elif e.get("type") == "turn.completed":  # Codex
            u = e["usage"]
            used += u["input_tokens"] - u["cached_input_tokens"] + u["output_tokens"]
        elif (e.get("item") or {}).get("type") == "agent_message":
            said = e["item"]["text"]
        elif e.get("type") in ("error", "turn.failed"):
            err += json.dumps(e)
    if not said and re.search(r"(usage|rate|session|weekly) limit|hit your limit", err, re.I):
        raise Spent(err[-300:])
    return {"said": said, "late": late, "used": used, "cost": cost, "wrong": "" if said else err[-600:], "log": out}


class Spent(Exception):
    """A plan has no more for now."""


AGENTS = {"claude": claude, "codex": codex}


def ask(name, cwd, prompt, schema, **how):
    """An answer in the shape that's asked for."""
    for _ in range(3):
        r = AGENTS[name](cwd, prompt, JUDGES[name], schema=schema, **how)
        try:
            return json.loads(r["said"])
        except ValueError:
            wrong = r["wrong"] or r["said"][-300:]
    raise RuntimeError(f"{name} gave no answer: {wrong}")


class Plan:
    """A model by its own command, on the plan it's signed in with, as DSPy asks one."""

    def __init__(self, name, effort):
        self.name, self.effort = name, effort

    def complete(self, request):
        said = [request.system] if isinstance(request.system, str) else [p.text for p in request.system or ()]
        with tempfile.TemporaryDirectory(dir=TOP) as d:
            words = "\n\n".join([*said, *(m.text for m in request.messages)])
            r = AGENTS[self.name](d, words, JUDGES[self.name], tools=(), effort=self.effort)
        if not r["said"]:
            raise RuntimeError(r["wrong"])
        return Response(None, request.model, Message.assistant(r["said"]), "stop", Usage())


thinks = lambda name, effort="medium": dspy.BaseLM(JUDGES[name], cache=False, engine=Plan(name, effort))


# ---- jobs ---------------------------------------------------------------------------------------------------------------

SHAPES = [(1080, 1920), (1920, 1080), (1080, 1080), (1080, 1350)]
KINDS = {
    "motion": "a motion graphics film with no footage: type, shapes, a build of ideas",
    "data": "a film in which real numbers are drawn: a chart, a ranking, a change over time. Give every number",
    "explainer": "a film that explains how one thing works, step by step, drawn and not filmed",
    "3d": "a film of a 3D scene: an object, a place or a mechanism, with a camera and light",
    "loop": "a loop whose end meets its start, for a screen, a stage or a page",
    "versions": "several versions of one short film from one idea. Give a table of what differs between them",
    "game": "a small game somebody can play, with a way to win or lose, and its score on the screen",
    "story": "a story told in drawn pictures that move, with no footage and no voice",
    "character": "a character made for this, brought to life: who they are shows in how they move",
    "stills": "a set of pictures that belong together: posters, cards or covers. Give the words on each",
}
# somebody talking, as NAME.mp4 with NAME.words.json ([{text, from, to}]) beside it: where there's any, some jobs are to cut it
FOOTAGE = sorted((TOP / "footage").glob("*.mp4"))
if FOOTAGE:
    KINDS["cut"] = "a short cut of the interview below for social media, with captions. Say which thought it's to be about, in a few words that aren't hers, and what's to be written on it besides"
# how much is asked, from one move to a short film: a skill that helps with a title card may be no help with a cast
REACH = {
    1: "One idea in one shot.",
    2: "Three or four moments that build on each other.",
    3: "It has a beginning, a turn and an end. Somebody or something in it wants something, and we see what they feel by how they move. More than one place, or one place that changes.",
    4: "As far as this can be taken: a short film with a cast of two or more who act on each other and are told apart by how they move, several places, a camera that goes with them, a set-up that pays off, and a world with a life of its own (weather, a crowd, water, a machine).",
}
LONG = {1: [4, 6, 8], 2: [6, 8, 10, 12], 3: [12, 15, 20], 4: [20, 25, 30]}
# what a 3D scene also has to have, by lot, from its second reach on: what's hard to draw, or to draw in time
HARD = ["polished metal and clear glass that reflect and bend what's round them", "hundreds of small things that each move",
        "water, still or moving, with what's around it seen in it", "night, with many small lamps and what they light",
        "mist or dust that light is seen in", "cloth, hair or leaves that give in the wind", "a mechanism of many parts that turn each other",
        "a mirror that shows something we can't see otherwise", "a whole street or landscape, seen near and far"]
FIXED = {"versions", "stills", "cut"}  # as large as they are
FOR = """a city library, a jazz trio, a bakery, a chess club, a physics teacher, a football club, a hiking app, a museum of
clocks, a seed company, a bank for teenagers, a night market, an airline, a podcast on sleep, a hospital ward, a skate shop,
a record label, a ferry line, a weather service, a toy maker, a law firm, a coffee roaster, a coding school, a climbing gym,
a film festival, a beekeeper, a train museum, a fashion label, a charity for rivers, a language app, an observatory, a car
mechanic, a cookbook""".replace("\n", " ").split(", ")
FEEL = """calm and exact, loud and quick, warm and handmade, dry and funny, grand and slow, playful, severe, nostalgic,
scientific, luxurious, childlike, restless, tender, matter-of-fact""".replace("\n", " ").split(", ")
TWIST = ["must work with the sound off", "has one colour besides black and white", "the last second is the one that counts",
         "is seen from three metres away", "has very little text", "has a name that's long and must fit",
         "is for people who know the subject well", "is for people who've never heard of it", "must feel like one move",
         "uses the space at the edges", "should surprise at least once", "has to be read by someone over seventy"]


class Client(dspy.Signature):
    """Write the message a client sends to whoever makes their film, game or pictures. It's plain and concrete, as a busy
    person writes, 60 to 130 words. It says what it's for, what has to be seen, and the exact words, names and numbers to
    show, made up if need be. It leaves the design to them, but asks for
    all that `reach` says, in the client's own words, with what happens in it. It never says how to do it, names a program, or repeats the
    technical part, which is sent beside it. Nothing in it needs a photo, a logo, footage or anything else that isn't named here."""

    kind: str = dspy.InputField()
    reach: str = dspy.InputField()
    who: str = dspy.InputField()
    feel: str = dspy.InputField()
    twist: str = dspy.InputField()
    technical: str = dspy.InputField()
    message: str = dspy.OutputField()
    facts: list[str] = dspy.OutputField(desc="3 to 6 short things that can be seen to be so or not in what's handed in")


def concept(seed, kind=None, reach=None):
    """One job, always the same for the same seed once its brief is written."""
    r = random.Random(f"raea {seed}")
    kind = kind or r.choice(list(KINDS))
    reach = 0 if kind in FIXED else reach or r.choice(list(REACH))
    file = TOP / "concepts" / f"{seed}-{kind}{reach or ''}.json"
    if file.exists():
        return json.loads(file.read_text())
    w, h = r.choice(SHAPES)
    fps, seconds = r.choice([30, 30, 60]), r.choice(LONG[reach or 1])
    must = {"kind": "video", "width": w, "height": h, "fps": fps, "seconds": seconds, "n": 1}
    if kind == "versions":
        (a, b), n = r.sample(SHAPES, 2), r.choice([2, 3])
        must |= {"n": n * 2, "seconds": min(seconds, 6), "sizes": [a, b]}
        tech = f"{n} versions, each in {a[0]}x{a[1]} and {b[0]}x{b[1]}: {n * 2} MP4 files, {must['seconds']} seconds each, {fps} fps."
    elif kind == "stills":
        must |= {"kind": "picture", "n": r.choice([3, 4])}
        tech = f"{must['n']} PNG files, {w}x{h}."
    elif kind == "game":
        must |= {"seconds": 10, "loose": 5}
        tech = f"The game, {w}x{h}, for keys or a mouse, and an MP4 of about 10 seconds of it being played well, {fps} fps."
    elif kind == "cut":
        clip = r.choice(FOOTAGE)
        must |= {"seconds": r.choice([15, 20]), "loose": 2.5, "fps": 30, "footage": clip.name}
        tech = f"One MP4 cut from {clip.name}, {w}x{h}, about {must['seconds']} seconds, 30 fps."
    else:
        tech = f"One MP4, {w}x{h}, exactly {seconds} seconds, {fps} fps."
        if kind == "3d":  # the client says what's seen and never how it's made, so this has to
            must["solid"], tech = True, tech + " It's to be real 3D."
    with dspy.context(lm=thinks(r.choice(["claude", "codex"]), "low")):
        what = KINDS[kind] + (f". It has to have {r.choice(HARD)}" if kind == "3d" and reach > 1 else "")
        if kind == "cut":
            what += "\n\nThe interview:\n" + " ".join(x["text"] for x in json.loads(clip.with_suffix(".words.json").read_text()))
        p = dspy.Predict(Client)(kind=what, reach=REACH.get(reach, "As the kind says."), who=r.choice(FOR), feel=r.choice(FEEL), twist=r.choice(TWIST), technical=tech)
    c = {"id": file.stem, "kind": kind, "reach": reach, "brief": p.message.strip(), "technical": tech, "facts": p.facts, "must": must}
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(c, indent=1))
    return c


# ---- one agent does one job ---------------------------------------------------------------------------------------------

ASK = """{brief}

{technical}

Make it with raea, which is installed here. You're on your own: nobody will answer a question. Work in this folder, and leave what's finished in `out/`, and nothing else there.{more}"""
# raea draws with the graphics chip, which no sandbox has: what's asked here is done outside it, and answered in files
WRAPPER = """#!/bin/sh
d=$(mktemp -d "{calls}/XXXXXXXX") || exit 1
pwd > "$d/cwd"
for a in "$@"; do printf '%s\\0' "$a"; done > "$d/args"
: > "$d/go"
i=0
until [ -e "$d/done" ] || [ $i -gt 6600 ]; do i=$((i + 1)); sleep 0.05; done
cat "$d/out"; cat "$d/err" >&2
exit "$(cat "$d/done")"
"""
NOT = {"work", "serve", "generate", "phone", "skill", "mcp", "research", "identity", "workflow", "send", "restore"}


def answering(at, parts, calls, over):
    """Does what's asked of raea, beside the agent, until the agent's done."""

    def one(d):
        args = (d / "args").read_text().split("\0")[:-1]
        cwd, began = Path((d / "cwd").read_text().strip()).resolve(), time.time()
        if args[:1] == ["help"] and f"{''.join(args[1:2])}.tsx" in parts:
            code, out, err = 0, parts[f"{args[1]}.tsx"], ""
        elif not cwd.is_relative_to(at.resolve()):
            code, out, err = 1, "", "only in the project's folder"
        elif args and args[0] in NOT:
            code, out, err = 1, "", f"raea {args[0]} can't be used in this job"
        else:
            if args[:1] == ["play"]:
                args.append("--hidden")
            env = {k: v for k, v in os.environ.items() if k in ("PATH", "TMPDIR", "LANG", "HOME")}
            # what an installed raea has beside it: its FFmpeg, and a Mac's own video and ray tracing
            env["PATH"] = f"{Path(parts.get('engine', REPO)) / 'bin'}:{env['PATH']}"
            env |= {"RAEA_HOME": str(TOP / "home/.raea"), "SDL_AUDIODRIVER": "dummy", "RAEA_AGENT": "agent"}
            p = subprocess.Popen(["bun", Path(parts.get("engine", REPO)) / "sdk/cli.mjs", *args], cwd=cwd, env=env, text=True, errors="replace",
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
            try:
                out, err = p.communicate(timeout=20 if args[:1] in (["page"], ["play"]) and len(args) < 3 else 300)
                code = p.returncode
            except subprocess.TimeoutExpired:
                os.killpg(p.pid, signal.SIGKILL)
                out, err = p.communicate()
                code, err = 1, err + "\nit took too long, and was stopped"
        calls.append({"line": " ".join(args), "code": code, "at": round(began - over["began"]),
                      "took": round(time.time() - began, 1), "said": short(out + err) if args[:1] != ["help"] else ""})
        (d / "out").write_text(out), (d / "err").write_text(err)
        (d / "half").write_text(str(code)), (d / "half").rename(d / "done")

    seen = set()
    while not over.get("over"):
        for go in set((at / ".calls").glob("*/go")) - seen:
            seen.add(go)
            threading.Thread(target=one, args=(go.parent,), daemon=True).start()
        time.sleep(0.05)


def short(s):
    return s if len(s) < 700 else f"{s[:350]}\n...\n{s[-300:]}"


def key(parts):
    """A name for a version of the skill with the raea it's used with. `engine` is another checkout of it, which nobody is
    changing while agents work."""
    at = parts.get("engine", REPO)
    its = subprocess.run(["git", "-C", at, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    return hashlib.sha256(json.dumps({**parts, "engine": its}, sort_keys=True).encode()).hexdigest()[:8]


def work(c, parts, name, again=0, tries=2):
    """Has an agent do a job with a version of the skill. What came of it is kept, and never done twice."""
    at = TOP / "runs" / key(parts) / f"{c['id']}-{name}-{again}"
    if (at / "result.json").exists():
        return json.loads((at / "result.json").read_text())
    shutil.rmtree(at, ignore_errors=True)
    (at / ".bin").mkdir(parents=True), (at / ".calls").mkdir()
    (at.parent / "parts.json").write_text(json.dumps(parts, indent=1))
    if parts["SKILL.md"]:
        for of in (".claude", ".agents"):
            (at / of / "skills/raea").mkdir(parents=True)
            (at / of / "skills/raea/SKILL.md").write_text(parts["SKILL.md"])
    (at / ".bin/raea").write_text(WRAPPER.format(calls=at / ".calls")), (at / ".bin/raea").chmod(0o755)
    if clip := c["must"].get("footage"):
        for f in (clip, clip.replace(".mp4", ".words.json")):
            os.link(TOP / "footage" / f, at / f)
    calls, over = [], {"began": time.time()}
    t = threading.Thread(target=answering, args=(at, parts, calls, over))
    t.start()
    more = " Leave the game's own files beside `out/`, not in it." if c["kind"] == "game" else ""
    try:
        r = AGENTS[name](at, ASK.format(brief=c["brief"], technical=c["technical"], more=more), MODELS[name],
                         tools=("Bash", "Read", "Edit", "Write", "Skill"), most=MOST * (1 + (c.get("reach", 0) > 2)))
    finally:
        over["over"] = True
        t.join()
    if r["late"] == "quiet" and tries:
        return work(c, parts, name, again, tries - 1)
    log = r.pop("log")
    result = {"id": c["id"], "agent": name, "at": str(at), "seconds": round(time.time() - over["began"]), **r,
              "calls": sorted(calls, key=lambda x: x["at"])}
    result |= measured(at, c, result, log, parts.get("engine", REPO))
    for f in [f for f in at.rglob("*") if f.is_file() and not f.is_relative_to(at / "out")]:
        if f.stat().st_size > 200_000 or ".pieces" in f.parts or ".calls" in f.parts:
            f.unlink()  # what was tried on the way, which fills a disk
    (at / "log.jsonl").write_text(log)
    (at / "result.json").write_text(json.dumps(result, indent=1))
    return result


# ---- what came of it ----------------------------------------------------------------------------------------------------

def probe(f):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height,avg_frame_rate:format=duration",
                        "-of", "json", f], capture_output=True, text=True)
    d = json.loads(r.stdout or "{}")
    v = next((s for s in d.get("streams", []) if s["codec_type"] == "video"), {})
    a, b = (v.get("avg_frame_rate") or "0/1").split("/")
    return {"width": v.get("width"), "height": v.get("height"), "fps": round(int(a) / (int(b) or 1), 2),
            "seconds": float(d.get("format", {}).get("duration", 0) or 0),
            "sound": any(s["codec_type"] == "audio" for s in d.get("streams", []))}


def measured(at, c, r, log, engine):
    """What can be told without an opinion: `must`, what the job asked for, and `way`, how it was worked."""
    m, ends = c["must"], ".png" if c["must"]["kind"] == "picture" else ".mp4"
    files = sorted(f for f in (at / "out").rglob("*") if f.suffix.lower() == ends and f.is_file())
    seen = [probe(f) for f in files]
    sizes = {tuple(s) for s in m.get("sizes", [(m["width"], m["height"])])}
    must = {"files": len(files) == m["n"], "size": bool(seen) and {(s["width"], s["height"]) for s in seen} == sizes}
    if m["kind"] == "video":
        must["seconds"] = bool(seen) and all(abs(s["seconds"] - m["seconds"]) <= m.get("loose", 0.12) for s in seen)
        must["fps"] = bool(seen) and all(abs(s["fps"] - m["fps"]) < 0.1 for s in seen)
    if m.get("solid"):
        must["solid"] = any(re.search(r"<(mesh|model|primitive|instancedMesh)\b|\bMesh\(", f.read_text(errors="replace"))
                            for f in at.rglob("*.*") if f.suffix in (".ts", ".tsx", ".js", ".jsx", ".mjs") and "node_modules" not in f.parts)
    if m["n"] > 1:
        must["differ"] = len({hashlib.sha256(f.read_bytes()).digest() for f in files}) == len(files) > 1
    lines = [x["line"] for x in r["calls"]]
    last = max((i for i, l in enumerate(lines) if re.match(r"render .*\.(mp4|png)", l) and "--at" not in l), default=len(lines))
    if m.get("footage"):  # what's said in it, for a judge who can't hear
        db = next((f.parent for f in at.rglob("*.tsx")), at)
        said = subprocess.run(["bun", Path(engine) / "sdk/cli.mjs", "cut"], cwd=db, capture_output=True, text=True).stdout[:2500]
    # milliseconds a frame of the last whole film took
    each = next((sum(map(float, t)) for x in reversed(r["calls"]) if (t := re.findall(r"(?:step|draw|out) ([\d.]+) ms", x["said"]))), 0)
    look = lambda l: l.startswith("render") and ("--at" in l or ".png" in l)
    way = {"brief": any(at.rglob("brief.md")), "checked": any(l.startswith("check") for l in lines),
           "looked": any(map(look, lines)) or "ffmpeg" in log,
           "before": any(look(l) or l.startswith("check") for l in lines[:last]), "light": each < 150}
    return {"files": [str(f) for f in files], "probed": seen, "must": must, "way": way,
            "failed": sum(x["code"] != 0 for x in r["calls"]), "heard": said if m.get("footage") else "", "each": round(each)}


def sheet(r, c, to):
    """What a judge sees: moments of a film from start to end, one a second or ten, then five in a row twice, for how it moves."""
    from PIL import Image, ImageDraw
    films, rows, still = r["files"][:6], [], c["must"]["kind"] == "picture"
    with tempfile.TemporaryDirectory() as d:
        for n, f in enumerate(films):
            if still:
                rows.append(("", Image.open(f).convert("RGB")))
                continue
            long = r["probed"][n]["seconds"] or 1
            n_ = min(max(10, 5 * round(long / 5)), 30)
            whole = [long * (i + 0.5) / n_ for i in range(n_)]
            sets = [[long * (i + 0.5) / 5 for i in range(5)]] if len(films) > 1 else [
                *(whole[i:i + 5] for i in range(0, n_, 5)), *([long * at + i * 0.1 for i in range(5)] for at in (0.12, 0.55))]
            for times in sets:
                row = []
                for t in times:
                    o = f"{d}/{n}-{t:.3f}.png"
                    subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{min(t, long - 0.04):.3f}", "-i", f, "-frames:v", "1", "-y", o])
                    if os.path.exists(o):
                        row.append((f"{t:.2f} s", Image.open(o).convert("RGB")))
                rows.append(row)
        rows = [r_ for r_ in ([rows] if still else rows) if r_] or [[("", Image.new("RGB", (400, 200)))]]
        wide = max(map(len, rows))
        each = min(1900 // wide, 520)
        rows = [[(t, i.resize((each, max(1, round(i.height * each / i.width))))) for t, i in r_] for r_ in rows]
        high = [max(i.height for _, i in r_) + 22 for r_ in rows]
        s, y = Image.new("RGB", ((each + 6) * wide, sum(high)), "#777"), 0
        draw = ImageDraw.Draw(s)
        for r_, h in zip(rows, high):
            for n, (t, i) in enumerate(r_):
                s.paste(i, (n * (each + 6), y + 20))
                draw.text((n * (each + 6) + 4, y + 4), t, "white")
            y += h
        s.thumbnail((2000, 3000))
        s.save(to, quality=88)


MARKS = ["asked", "design", "motion", "told", "finish"]
SIDE = {"type": "object", "additionalProperties": False, "required": [*MARKS, "facts", "wrong"], "properties": {
    **{m: {"type": "integer"} for m in MARKS}, "facts": {"type": "array", "items": {"type": "boolean"}}, "wrong": {"type": "string"}}}
VERDICT = {"type": "object", "additionalProperties": False, "required": ["first", "second", "better", "why"], "properties": {
    "first": SIDE, "second": SIDE, "better": {"type": "string", "enum": ["first", "second", "same"]}, "why": {"type": "string"}}}
JUDGE = """Two makers were sent the same job. You're the client's art director, and you see what each handed in: first.jpg and second.jpg. {how}

The job:
{brief}
{technical}

What has to be so, in order:
{facts}

Mark each from 0 to 10, where 5 is passable work a client would send back once, and 9 is work a good studio would show:
- asked: it does what the job says, with the right words and numbers, all readable
- design: composition, type, colour, hierarchy, and an idea of its own that suits the job
- motion: {motion}
- told: {told}
- finish: nothing cut off, overlapping by mistake, misaligned, empty, blurred or broken

`facts` is true or false for each thing above, in order. `wrong` names what you saw that hurts it most, and when, in a sentence or two. Judge only what can be seen. Neither the order nor how much is in the picture counts for anything. `better` is the one you'd send to the client, or `same` if you'd be as happy with either. `why` is one sentence.{heard}"""


def judged(c, a, b, name, turn=False):
    """What one judge says of two results, a and b. `turn` shows them the other way round."""
    at = TOP / "judged" / c["id"] / hashlib.sha256(f"{a['at']} {b['at']} {name} {turn}".encode()).hexdigest()[:12]
    kept = at.with_suffix(".json")
    if kept.exists():
        return json.loads(kept.read_text())
    at.mkdir(parents=True, exist_ok=True)
    for r, f in zip((b, a) if turn else (a, b), ("first", "second")):
        sheet(r, c, at / f"{f}.jpg")
    still = c["must"]["kind"] == "picture"
    heard = "".join(f"\n\nWhat's cut together in {f}.jpg, by its words:\n{r['heard']}" for r, f in
                    zip((b, a) if turn else (a, b), ("first", "second"))) if c["kind"] == "cut" else ""
    v = ask(name, at, JUDGE.format(heard=heard,
        brief=c["brief"], technical=c["technical"], facts="\n".join(f"{i + 1}. {f}" for i, f in enumerate(c["facts"])),
        how="Each is a set of pictures, side by side." if still else
        "Each is a sheet of frames with their times. With one film, all rows but the last two are the whole of it, and each of those two is five frames a tenth of a second apart. With several, each row is a film.",
        motion="whether the set belongs together, and each picture earns its place" if still else
        "how things come, move and go: eased, timed to be read, with something going on throughout",
        told="each picture says its part at a glance" if still else
        "it holds you, and what happens is clear without explaining: each moment leads to the next, something has changed by the end, and whoever is in it acts, with weight and feeling. As much is made of it as the job asks"),
        VERDICT, images=("first.jpg", "second.jpg"), effort="low", most=240)
    one, two = ("second", "first") if turn else ("first", "second")
    out = {"judge": name, "a": v[one], "b": v[two], "better": {one: "a", two: "b"}.get(v["better"], "same"), "why": v["why"]}
    kept.write_text(json.dumps(out, indent=1))
    shutil.rmtree(at)
    return out


def marks(side):
    facts = side["facts"] or [False]
    return 0.8 * sum(side[m] for m in MARKS) / (10 * len(MARKS)) + 0.2 * sum(facts) / len(facts)


def versus(c, a, b):
    """How a did beside b: 0.5 is no better and no worse. A judge of each maker says, each shown another one first,
    and which is by lot: Claude leans to the second by 0.009 and Codex to the first by 0.007."""
    if not a["files"] or not b["files"]:
        a, b = bool(a["files"]), bool(b["files"])
        return {"a": 0.5 * a, "b": 0.5 * b, "won": 0.5 + 0.5 * (a - b), "said": []}
    turn = random.Random(f"{c['id']} {a['at']} {b['at']}").random() < 0.5
    said = [judged(c, a, b, "claude", turn), judged(c, a, b, "codex", not turn)]
    mean = lambda f: sum(map(f, said)) / len(said)
    return {"a": mean(lambda s: marks(s["a"])), "b": mean(lambda s: marks(s["b"])),
            "won": mean(lambda s: {"a": 1, "b": 0, "same": 0.5}[s["better"]]), "said": said}


def score(parts, r, v):
    """One number for a job, 0 to 1: how good it is, how it stands beside the other and how it was worked, all of it only as
    far as it's what was asked for, less what a long skill costs everybody who reads it."""
    long = max(0, len(parts["SKILL.md"].split()) - LIMIT) / LIMIT
    part = lambda of: sum(of.values()) / len(of)
    return max(0, part(r["must"]) * (0.7 * v["a"] + 0.15 * v["won"] + 0.15 * part(r["way"])) - 0.1 * long)


# ---- one version beside another -----------------------------------------------------------------------------------------

def version(of):
    """`now` is this checkout, `none` its raea with no skill, NAME.json one that improve.py wrote, and anything else the folder
    of another checkout, with its own skill and its own raea."""
    if of.endswith(".json"):
        return json.loads(Path(of).read_text())
    at = REPO if of in ("now", "none") else Path(of).resolve()
    files = {n: at / f.relative_to(REPO) for n, f in PARTS.items()} | {f.name: f for f in (at / "sdk/help").glob("*.tsx")}
    parts = {n: f.read_text() for n, f in files.items() if f.exists()} | {"engine": str(at)}
    return parts | ({"SKILL.md": ""} if of == "none" else {})


def compare(a, b, jobs, agents=("claude", "codex"), at_once=8, again=(0, 0)):
    """Both versions on the same jobs by the same agents, judged as each is done. Gives a row for each."""
    from concurrent.futures import ThreadPoolExecutor
    ready = ThreadPoolExecutor(at_once)
    judging = ThreadPoolExecutor(6)

    def pair(c, name, one, two):
        x, y = one.result(), two.result()
        v = versus(c, x, y)
        row = {"id": c["id"], "kind": c["kind"], "reach": c.get("reach", 0), "agent": name, "won": v["won"], "a": v["a"], "b": v["b"],
               "scores": [score(a, x, v), score(b, y, {"a": v["b"], "won": 1 - v["won"]})], "said": v["said"], "runs": [x, y]}
        tell = lambda r: f"{r['seconds']:4}s {r['used'] // 1000:4}k {r['failed']:2} failed {r.get('each', 0):3} ms {'' if all(r['must'].values()) else 'NOT ' + ' '.join(k for k, v in r['must'].items() if not v)}"
        print(f"{c['id']:15}{name:7} won {v['won']:.2f}  quality {v['a']:.2f} {v['b']:.2f} | {tell(x)} | {tell(y)}", flush=True)
        return row

    todo = [(c, n, *(ready.submit(work, c, p, n, g) for p, g in ((a, again[0]), (b, again[1])))) for c in jobs for n in agents]
    out = []
    for f in [judging.submit(pair, *t) for t in todo]:
        try:
            out.append(f.result())
        except Exception as e:
            print("not done:", repr(e)[:300], flush=True)
    return out


def table(rows):
    """How often the first won, with how far that could be chance, for all and for each part of them."""
    mean = lambda l: sum(l) / len(l)

    def give(l):
        d = [r["a"] - r["b"] for r in l]
        return 1.6 * (sum((x - mean(d)) ** 2 for x in d) / max(len(d) - 1, 1) / len(d)) ** 0.5

    def line(name, l):
        w = [r["won"] for r in l]
        r = random.Random(1)
        spread = sorted(mean(r.choices(w, k=len(w))) for _ in range(2000))
        print(f"{name:12}{len(l):3} jobs  won {mean(w):.2f} ({spread[100]:.2f} to {spread[1899]:.2f})  quality {mean([r['a'] for r in l]):.2f} beside {mean([r['b'] for r in l]):.2f}"
              f"  worth {mean([r['a'] - r['b'] for r in l]):+.3f} (give or take {give(l):.3f})"
              f"  minutes {mean([r['runs'][0]['seconds'] for r in l]) / 60:.1f} beside {mean([r['runs'][1]['seconds'] for r in l]) / 60:.1f}")

    line("all", rows)
    for part in ("agent", "reach", "kind"):
        for v in sorted({r[part] for r in rows}):
            line(f"{part} {v}" if part == "reach" else v, [r for r in rows if r[part] == v])


if __name__ == "__main__":
    import argparse
    p = argparse.ArgumentParser(description="One version of the skill beside another: now, none, a .json, or another checkout's folder.")
    p.add_argument("a"), p.add_argument("b"), p.add_argument("--seed", default="a"), p.add_argument("--jobs", type=int, default=12)
    p.add_argument("--only", help="kinds, and how far they reach: story4,motion1,cut"), p.add_argument("--agents", default="claude,codex")
    p.add_argument("--at-once", type=int, default=8), p.add_argument("--again", default="0,0", help="1,0 does the first's anew")
    o = p.parse_args()
    from concurrent.futures import ThreadPoolExecutor
    kinds = [re.match(r"(3d|[a-z]+)(\d?)$", k).groups() for k in o.only.split(",")] if o.only else [
        (k, 0) for k in random.Random(o.seed).sample(list(KINDS) * (o.jobs // len(KINDS) + 1), o.jobs)]
    with ThreadPoolExecutor(8) as e:
        jobs = list(e.map(lambda x: concept(f"{o.seed}{x[0]}", x[1][0], int(x[1][1] or 0) or None), enumerate(kinds)))
    a, b = version(o.a), version(o.b)
    print(key(a), "beside", key(b), flush=True)
    rows = compare(a, b, jobs, o.agents.split(","), o.at_once, [int(x) for x in o.again.split(",")])
    (TOP / "compared").mkdir(exist_ok=True)
    (TOP / "compared" / f"{key(a)}-{key(b)}-{o.seed}-{o.again}.json").write_text(json.dumps(rows, indent=1))
    table(rows)
