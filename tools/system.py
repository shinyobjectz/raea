#!/usr/bin/env python3
"""The system register's checks (docs/system/map.md). Run from any repo that has a docs/system/ folder:

  tools/system.sh check            every probe in docs/system/broken.tsv: a fixed row whose probe fails is a regression
                                   (exit 1); an open row whose probe passes must be marked fixed, an id two rows hold
                                   renumbered (exit 1 each); also the census against the change's base commit (map.md)
  tools/system.sh census [--base REV]   the special-case counts by kind (agent-ergonomics' census) and the
                                   hand-written lines, here and at the base, and what each rose or fell by
  python3 <raea>/tools/system.py prose [--base REV]   the prose census alone, for another repo's tree (raea-platform's
                                   gate, this file and zoo/prompts/ copied from raea.pin): raea's sink rules, each
                                   rule's count here and at the base; a rule that rose, or a match in a file its
                                   prompts/strict.txt names, fails (exit 1)
  tools/system.sh drift            what runs against main, as each service says its commit: the boxes and the farms,
                                   each by build (raea's main; a box's build with no farm, a farm no box runs), the
                                   platform's API, dashboard and site (their raea.pin against raea's main, their own
                                   commit against the platform's main), the raea app installed
                                   here (against the latest Mac app). Findings print as tools/check prints them;
                                   exit 1 when a service lacks a commit merged over a day ago or names none
  tools/system.sh list [open|fixed|unprobed]   the register's rows, briefly
  tools/system.sh files            the hand-written code files the census counts, a path a line (tools/dupes.sh's)
"""
import calendar, json, os, pathlib, plistlib, re, shutil, subprocess, sys, tempfile, time, urllib.request

ROOT = pathlib.Path(subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True,
                                   check=True).stdout.strip())
SYS = ROOT / "docs" / "system"
BROKEN, SCOPES = SYS / "broken.tsv", SYS / "census.scopes"


def rows():  # past the # lines of the file's head (how to take an id)
    lines = BROKEN.read_text().splitlines()
    first = next(n for n, line in enumerate(lines) if not line.startswith("#"))
    head = lines[first].split("\t")
    for n, line in enumerate(lines[first + 1:], first + 2):
        if line.strip():
            r = dict(zip(head, line.split("\t")))
            r["line"] = n
            yield r


def probe(cmd):
    """0 when the defect is gone; a probe gets 60 s, then counts as failing"""
    try:
        return subprocess.run(["bash", "-c", cmd], cwd=ROOT, capture_output=True, timeout=60).returncode
    except subprocess.TimeoutExpired:
        return 124


def check(base=None):
    bad, counts, seen = 0, {"open": 0, "fixed": 0, "unprobed": 0}, {}
    for r in rows():
        if seen.setdefault(r["id"], r["line"]) != r["line"]:  # two lanes took it, and a rebase kept both
            bad = print(f"system: {r['id']} is the id of two rows (docs/system/broken.tsv:{seen[r['id']]} and :{r['line']}): "
                        "the lane that merges second renumbers its row, and what cites it (the file's head)", file=sys.stderr) or 1
        status, cmd = r["status"], r["probe"]
        if cmd == "-":
            counts["unprobed"] += 1
            continue
        counts[status] = counts.get(status, 0) + 1
        code = probe(cmd)
        if status == "fixed" and code != 0:
            print(f"system: {r['id']} came back (fixed, its probe fails): {r['what'][:160]}", file=sys.stderr)
            bad = 1
        elif status == "open" and code == 0:
            print(f"system: {r['id']}'s probe passes: mark it fixed in docs/system/broken.tsv:{r['line']}", file=sys.stderr)
            bad = 1
    print(f"system: {counts['open']} open and probed, {counts['fixed']} fixed and guarded, "
          f"{counts['unprobed']} open without a probe yet")
    return bad | census_check(base)


# agent-ergonomics' special-case census: kind -> (file suffixes, pattern)
RS, TS, PY = (".rs",), (".ts", ".tsx", ".js", ".mjs"), (".py",)
KINDS = {
    "env-read": [(RS, r"env::var(_os)?\("), (TS, r"process\.env\."), (PY, r"os\.environ|os\.getenv\(")],
    "swallowed-error": [(RS, r"let _ = |\.ok\(\);"), (TS, r"catch\s*(\(\s*_?\w*\s*\))?\s*\{\s*\}"),
                        (PY, r"except[^:\n]*:\s*pass\b")],
    "sleep": [(RS, r"thread::sleep\("), (TS, r"\bsleep\(|setTimeout\("), (PY, r"time\.sleep\(")],
    "disabled-test": [(RS, r"#\[ignore\]"), (TS, r"\b(it|test|describe)\.(skip|todo)\("), (PY, r"mark\.skip|@skip")],
    "type-escape": [(TS, r"\bas any\b|@ts-ignore|@ts-expect-error"), (PY, r"# type: ignore")],
    "dated-comment": [(RS + TS + PY, r"(//|#).*\b(1[0-2])-(0[1-9]|[12][0-9]|3[01])\b")],
}
# prose: text a model reads, written inline where the prompt registry (zoo/prompts/) should name it: ast-grep's matches
# of the sink rules in zoo/prompts/sinks/*.yml (the rules beside this file, raea's, on both sides). It refuses a
# Census-Raise line: the text goes into the registry instead, and each rule is held to its own count at the base, so a
# fall in one never pays for a rise in another. A rule whose count reached 0 in raea is strict (`severity: error` in its
# yml): any match of it in the work tree fails, not only a rise. So is any match in a file the prompt root's strict.txt
# names (a module whose text is all keys: raea's zoo/prompts/strict.txt, another repo's prompts/strict.txt). Another
# repo's tree (prose_cmd) has counts of its own, so there raea's marks aren't read; its strict.txt is
SINKS, PROSE = pathlib.Path(__file__).resolve().parent.parent / "zoo" / "prompts" / "sinks", {".rs": ".rs", ".py": ".py", ".ts": ".tsx", ".tsx": ".tsx", ".js": ".tsx", ".mjs": ".tsx"}
SKIP = re.compile(r"^tools/system\.py$|(^|/)(vendor|node_modules|target|dist|build|generated|third_party)/|\.min\.js$")
# the code raea writes by hand: what .gitattributes marks linguist-generated (rewritten by a tool) or linguist-vendored
# (someone else's, imported) isn't, so it's left out of every count
CODE = (".rs", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".sh", ".wgsl", ".wesl", ".swift", ".go")


def git(*a, **kw):
    return subprocess.run(["git", *a], cwd=ROOT, capture_output=True, check=True, **kw).stdout


def hand_written(rev=None):
    """{path: its bytes} of every hand-written code file: the work tree's (what isn't committed yet too), or commit
    REV's, read from git with REV's .gitattributes, so both sides of a comparison are counted alike"""
    if rev:
        tree = [e.split(b"\t", 1) for e in git("ls-tree", "-r", "-z", rev).split(b"\0") if e]
        blobs = {p.decode(): m.split()[2].decode() for m, p in tree if m.startswith((b"100644", b"100755"))}
    else:
        blobs = dict.fromkeys(p.decode() for p in git("ls-files", "-z").split(b"\0") if p)
    files = [f for f in blobs if f.endswith(CODE) and not SKIP.search(f)]
    attrs = git("check-attr", "-z", *(["--source", rev] if rev else []), "--stdin", "linguist-generated",
                "linguist-vendored", input="\0".join(files).encode()).split(b"\0")
    marked = {attrs[i].decode() for i in range(0, len(attrs) - 2, 3) if attrs[i + 2] == b"true"}
    files = [f for f in files if f not in marked]
    if not rev:
        return {f: (ROOT / f).read_bytes() for f in files if (ROOT / f).is_file()}  # not a submodule or a deleted file
    batch, out, at = git("cat-file", "--batch", input="".join(blobs[f] + "\n" for f in files).encode()), {}, 0
    for f in files:
        head = batch.index(b"\n", at)
        size = int(batch[at:head].split()[2])
        out[f], at = batch[head + 1:head + 1 + size], head + 2 + size
    return out


def prose(files, strict=None, where=None, done=(), marks=True):
    """{path: sink rule matches} for the files given ({path: bytes}); nothing where there are no sink rules. Each
    match of a strict rule (unless MARKS is false: another repo's), or in a file DONE names (a strict.txt's), is added
    to STRICT, when a list is given, as `path:line: rule` and why; each match to WHERE, when a dict is given, as
    WHERE[rule][path] = [line, ...]"""
    rules = sorted(SINKS.glob("*.yml"))
    if not rules:
        return {}
    if not shutil.which("ast-grep"):
        sys.exit("system: the prose census needs ast-grep (brew install ast-grep, or cargo install ast-grep)")
    with tempfile.TemporaryDirectory() as d:
        names = {}  # each file at its own path, so a rule's ignores (a test) read it; .ts as .ts.tsx, parsed as tsx
        for f, raw in files.items():
            if (ext := os.path.splitext(f)[1]) in PROSE:
                names[(g := f if ext == PROSE[ext] else f + PROSE[ext])] = f
                pathlib.Path(d, g).parent.mkdir(parents=True, exist_ok=True)
                pathlib.Path(d, g).write_bytes(raw)
        hits = {}
        for rule in rules:
            r = subprocess.run(["ast-grep", "scan", "--no-ignore", "hidden", "--no-ignore", "dot", "-r", str(rule),
                                "--json=stream", "."], cwd=d, capture_output=True, text=True)
            if r.returncode and not r.stdout.strip():  # a strict rule's match exits 1 too, with the match printed
                sys.exit(f"system: ast-grep failed on {rule.name}: {r.stderr.strip()[-400:]}")
            for line in r.stdout.splitlines():
                m = json.loads(line)
                f = names[m["file"].removeprefix("./")]
                hits[f] = hits.get(f, 0) + 1
                if where is not None:
                    where.setdefault(m["ruleId"], {}).setdefault(f, []).append(m["range"]["start"]["line"] + 1)
                if ((marks and m["severity"] == "error") or f in done) and strict is not None:
                    strict.append(f"{f}:{m['range']['start']['line'] + 1}: {m['ruleId']} is strict " +
                                  (f"({done[f]} names its file)" if f in done else "(its count reached 0)") +
                                  ": name a key of the prompt registry instead")
    return hits


def strict_files(listing, files, strict):
    """{path: LISTING} for each file LISTING (a prompt root's strict.txt) names, past its # lines (a dir/ every file under
    it): a module whose text is all keys, every sink rule strict in it. A name of nothing here is added to STRICT"""
    names = [l.strip() for l in listing.read_text().splitlines() if l.strip() and not l.startswith("#")] if listing.is_file() else []
    where, hits = str(listing.relative_to(ROOT)), {n: [f for f in files if f == n or n.endswith("/") and f.startswith(n)] for n in names}
    strict.extend(f"{where} names {n}, which isn't a hand-written file or a folder of them here: take it off" for n, fs in hits.items() if not fs)
    return {f: where for fs in hits.values() for f in fs}


def prose_rose(now, was, base):
    """each sink rule held to its own count at the base (WHERE dicts, prose's): a rule that rose fails, naming where"""
    n, bad = lambda d, rule: sum(map(len, d.get(rule, {}).values())), 0
    for rule in sorted(set(now) | set(was)):
        if n(now, rule) <= n(was, rule):
            continue
        bad = 1
        print(f"system: prose rose by {n(now, rule) - n(was, rule)} in {rule} ({n(was, rule)} -> {n(now, rule)}) since {base[:10]}: "
              "name a key of the prompt registry instead (raea's zoo/README.md, \"Prompts\"); prose takes no Census-Raise line", file=sys.stderr)
        for f, lines in sorted(now.get(rule, {}).items()):
            if len(lines) > len(was.get(rule, {}).get(f, [])):
                print(f"system:   {f}:{','.join(map(str, lines))}", file=sys.stderr)
    return bad


def census(rev=None, strict=None, where=None):
    """each kind's count, KIND or KIND@FOLDER for a folder docs/system/census.scopes counts on its own (an imported
    app: its counts never pay for the rest's, nor the rest's for its); a file counts in the longest scope it is under.
    Each prose match goes to WHERE as prose's do; STRICT, when a list is given, gets the strict ones (prose's)"""
    rules = [(kind, sufs, re.compile(pat)) for kind, rs in KINDS.items() for sufs, pat in rs]
    out = dict.fromkeys([*KINDS, "prose", "hand-written-lines"], 0)
    scopes = sorted((l for l in SCOPES.read_text().splitlines() if l and not l.startswith("#")), key=len, reverse=True)
    out.update({f"{k}@{s}": 0 for s in scopes for k in list(out)})
    files = hand_written(rev)
    sinks = prose(files, strict, where, strict_files(ROOT / "zoo/prompts/strict.txt", files, strict) if strict is not None else ())
    for f, raw in files.items():
        at = next((f"@{s}" for s in scopes if f.startswith(s + "/")), "")
        out["prose" + at] += sinks.get(f, 0)
        text = raw.decode(errors="ignore").replace("\r\n", "\n").replace("\r", "\n")  # as read_text() reads it
        for kind, sufs, rx in rules:
            if f.endswith(sufs):
                out[kind + at] += len(rx.findall(text))
        out["hand-written-lines" + at] += raw.count(b"\n")
    return out


# a rise the change means: `Census-Raise: KIND[@FOLDER] +N: why` in a commit message since the base (a squash merge
# keeps its commits' messages), or in the pull request's body when CI has one
RAISE = re.compile(r"^[\s*-]*Census-Raise:\s*([a-z-]+(?:@\S+)?)\s+\+(\d+):\s*(\S.*)$", re.M)


def census_base(rev=None):
    """the commit a change is measured against: REV, else where this branch left origin/main (in CI, a pull request's
    base: its merge commit's first parent), else, on main itself, its last commit's parent"""
    base = out("git", "merge-base", rev or "origin/main", "HEAD")
    return out("git", "rev-parse", "HEAD^") if base and not rev and base == out("git", "rev-parse", "HEAD") else base


def raises(base):
    said = git("log", "--format=%B", f"{base}..HEAD", text=True)
    event = pathlib.Path(os.environ.get("GITHUB_EVENT_PATH") or "/nonexistent")
    if event.is_file():
        said += "\n" + ((json.loads(event.read_text()).get("pull_request") or {}).get("body") or "").replace("\r", "")
    got = {}
    for kind, n, why in RAISE.findall(said):
        got.setdefault(kind, []).append((int(n), why.strip()))
    return got


def census_check(rev=None):
    """a kind that rose since the base fails, unless a Census-Raise line allows that much"""
    base = census_base(rev)
    if not base:
        print(f"system: no base to measure the census against ({rev or 'origin/main'} isn't here: git fetch origin)",
              file=sys.stderr)
        return 1
    strict, wnow, wwas = [], {}, {}
    now, was, allowed = census(strict=strict, where=wnow), census(base, where=wwas), raises(base)
    for at in strict:
        print(f"system: {at}", file=sys.stderr)
    bad = int(bool(strict)) | prose_rose(wnow, wwas, base)
    for kind, n in now.items():
        rise = n - was.get(kind, 0)
        if rise <= 0:
            continue
        said = [] if kind.split("@")[0] == "prose" else allowed.get(kind, [])
        if rise <= sum(k for k, _ in said):
            print(f"system: {kind} rose by {rise} ({was.get(kind, 0)} -> {n}), allowed by " +
                  "; ".join(f"Census-Raise: {kind} +{k}: {why}" for k, why in said))
        else:
            print(f"system: {kind} rose by {rise} ({was.get(kind, 0)} -> {n}) since {base[:10]}"
                  f"{f', more than its Census-Raise lines allow ({sum(k for k, _ in said)})' if said else ''}; "
                  "tools/system.sh census says where it stands. " + ("Name a key of the prompt registry (zoo/prompts/) instead: "
                  "prose takes no Census-Raise line" if kind.split("@")[0] == "prose" else "Take it back down, or end a commit "
                  f"message with:\n    Census-Raise: {kind} +{rise}: <why it can't be paid for>"), file=sys.stderr)
            bad = 1
    print(f"system: census against {base[:10]}: {sum(now[k] < was.get(k, 0) for k in now)} kinds fell, "
          f"{sum(now[k] > was.get(k, 0) for k in now)} rose")
    return bad


def prose_cmd(rev):
    """the prose census of this tree, rule by rule, against the base: a rule's count may only fall (prose takes no
    Census-Raise line), so one at 0 at the base fails any match, and so does any match in a file prompts/strict.txt
    names; a file prompts/outside.txt names isn't counted, on either side"""
    base = census_base(rev)
    if not base:
        print(f"system: no base to measure the prose census against ({rev or 'origin/main'} isn't here: git fetch origin)",
              file=sys.stderr)
        return 1
    now, was, strict, files = {}, {}, [], hand_written()
    out = strict_files(ROOT / "prompts/outside.txt", files, strict)  # what no model reads, or code that can't import the registry
    prose({f: b for f, b in files.items() if f not in out}, strict, now, strict_files(ROOT / "prompts/strict.txt", files, strict), marks=False)
    prose({f: b for f, b in hand_written(base).items() if f not in out}, where=was)
    for at in strict:
        print(f"system: {at}", file=sys.stderr)
    bad = int(bool(strict)) | prose_rose(now, was, base)
    n = lambda d, rule: sum(map(len, d.get(rule, {}).values()))
    total = lambda d: sum(n(d, r) for r in d)
    print(f"system: prose {total(now)} ({total(was)} at {base[:10]}): " + (", ".join(f"{r} {n(now, r)}" for r in sorted(now)) or "none"))
    return bad


def census_cmd(rev):
    base = census_base(rev)
    now, was = census(), census(base) if base else {}
    print(f"{'here':>7} {base[:10] if base else 'no base':>10} {'change':>7}")
    for k, v in now.items():
        print(f"{v:7} {was.get(k, '-'):>10} {v - was.get(k, 0):+7} {k}")
    return 0


def ask(url, token=None):
    """what a service says of itself (its JSON), or None when it doesn't answer"""
    head = {"user-agent": "raea-drift", **({"authorization": f"Bearer {token}"} if token else {})}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=90) as r:
            return json.load(r)
    except (OSError, ValueError):
        return None


def out(*cmd):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else None


# the platform's services (docs/system/map.md): each says its repo's commit and raea's commit it was built with
PLATFORM = {"api": "https://api.raea.cloud/v1/health", "dashboard": "https://app.raea.cloud/version.json",
            "site": "https://raea.cloud/version.json"}
# raea.io's Workers, from the platform's repo with no raea in them: each says only its own commit
PLATFORM_OWN = {"raea-api": "https://api.raea.io/v1/health", "raea-admin": "https://admin.raea.io/health",
                "raea-hits": "https://raea.io/v1/hits/health"}
# raea's Modal apps deployed by hand (sdk/cloud/deploy/modal/stamp.py): /healthz says the commit each was deployed from
MODAL = {"ingest": "https://raea--raea-ingest-api.us-east.modal.run/healthz",
         "proxy": "https://raea--raea-proxy-api.us-east.modal.run/healthz"}
LATE = 24  # hours a merged commit may wait for its deploy; older than that and a service behind it has drifted


def latest_mac():
    """The download route selects the latest release with a desktop app. Read its redirect without fetching the zip."""
    url = out("curl", "-fsS", "-I", "--max-time", "30", "-o", os.devnull, "-w", "%{redirect_url}", "https://raea.io/download/mac")
    tag = re.search(r"/releases/download/v([^/]+)/", url or "")
    return tag[1] if tag else None


def drift():
    """Every service's commit against main. A finding per service that is behind: an error when the oldest commit it
    lacks merged more than LATE hours ago (or it says no commit), a note while a deploy is only due. Exit 1 on errors."""
    from check import finding  # tools/check's finding, so one prints here as it does there
    main = (out("git", "ls-remote", "origin", "main") or "").split()[:1]
    if not main or out("git", "fetch", "-q", "origin", "main") is None:
        sys.exit("system: raea's main can't be read from origin")
    main, found = main[0], []

    def say(sev, what):
        found.append(finding("drift", sev, what))

    def raea(name, sha):
        """a service on raea's commit SHA: how far main is ahead of it"""
        n = out("git", "rev-list", "--count", f"{sha}..{main}") if sha else None
        if n is None:
            return say("error", f"{name} runs {sha}, which isn't a commit of raea's main" if sha else f"{name} names no commit")
        if n == "0":
            return print(f"ok    {name} {sha[:10]}")
        first = out("git", "log", "--reverse", "--format=%ct %h", f"{sha}..{main}").splitlines()[0].split()
        hours = int((time.time() - int(first[0])) / 3600)
        say("error" if hours >= LATE else "note", f"{name} runs {sha[:10]}, {n} commits behind raea main ({main[:10]}): "
            f"the oldest it lacks ({first[1]}) merged {hours} h ago")

    # the farms by build: deploy/roll.sh deploys raea-farm-SHORT for each main build, and a box reaches its own build's
    # (sdk/cloud server/farm-door.ts farmOf); raea-farm is the one images from before per-build farms name. Modal's list,
    # oldest first, with modal signed in to raea's workspace (CI: MODAL_TOKEN_ID; here, the raea profile)
    env = {**os.environ, **({} if os.environ.get("MODAL_TOKEN_ID") else {"MODAL_PROFILE": os.environ.get("MODAL_PROFILE", "raea")})}
    listed = subprocess.run(["modal", "app", "list", "--json"], cwd=ROOT, capture_output=True, text=True, env=env) if shutil.which("modal") else None
    farms = None
    if listed and listed.returncode == 0:
        from datetime import datetime
        farms = [a["description"] for a in sorted(json.loads(listed.stdout), key=lambda a: datetime.fromisoformat(a["created_at"]))
                 if a.get("state") == "deployed" and re.fullmatch(r"raea-farm(-[0-9a-f]{10})?", a["description"])]
    else:
        say("note", "farms not read: no `modal` signed in to raea's workspace")

    apps = json.loads(out("fly", "apps", "list", "--org", "raea", "--json") or "null") if shutil.which("fly") else None
    if apps is None:
        say("note", "boxes not read: no `fly` signed in to raea's org")
    by = {}
    for app in sorted(a["Name"] for a in apps or [] if a["Name"].startswith("raea-box-") and a["Name"] != "raea-box-image"):
        for m in json.loads(out("fly", "machines", "list", "-a", app, "--json") or "[]"):
            tag = (m.get("image_ref") or {}).get("tag", "?")
            by.setdefault(tag.rsplit("-", 1)[-1], []).append(f"{app.removeprefix('raea-box-')}({m.get('state', '?')})")
    for build, boxes in sorted(by.items()):
        raea(f"boxes {' '.join(boxes)}", build)
        if farms is not None and f"raea-farm-{build}" not in farms:
            say("note" if "raea-farm" in farms else "error", f"boxes {' '.join(boxes)} run {build}, which has no farm of its "
                "own (raea-farm-" + build + "): " + ("they render on raea-farm, as an image from before per-build farms "
                "does, until a roll moves them" if "raea-farm" in farms else "their renders fail until deploy/roll.sh deploys it"))
    mine = [f for f in farms or [] if f != "raea-farm"]
    for f in farms or []:
        users = by.get(f.removeprefix("raea-farm-"), []) if f in mine else []
        if f == "raea-farm":
            if all(f"raea-farm-{b}" in farms for b in by):
                say("warn", "farm raea-farm: every box reaches its own build's farm, so none uses it; the next roll stops it")
            else:
                print("ok    farm raea-farm (images from before per-build farms)")
        elif f == mine[-1]:
            raea(f"farm {f} (the newest; boxes {' '.join(users) or 'none'})", f.removeprefix("raea-farm-"))
        elif users:
            print(f"ok    farm {f} (boxes {' '.join(users)})")
        elif f not in mine[-2:]:
            say("warn", f"farm {f}: no box runs its build; the next roll stops it")
        else:
            print(f"ok    farm {f} (no box; kept as one of the newest two)")

    for name, url in MODAL.items():
        h = ask(url)
        raea(name, h.get("commit")) if h else say("error", f"{name}: {url} did not answer with its commit")

    pins, commits = {}, {}
    for name, url in PLATFORM.items():
        h = ask(url)
        if not h or not h.get("commit") or not h.get("pin"):
            say("error", f"{name}: {url} " + ("did not answer" if not h else "names no commit: it wasn't deployed by the platform's deploy.sh"))
            continue
        pins.setdefault(h["pin"], []).append(name)
        commits.setdefault(h["commit"], []).append(name)
    for name, url in PLATFORM_OWN.items():
        h = ask(url)
        if not h or not h.get("commit"):
            say("error", f"{name}: {url} " + ("did not answer" if not h else "names no commit: deploy it with the platform's deploy.sh"))
            continue
        commits.setdefault(h["commit"], []).append(name)
    for pin, names in pins.items():
        raea(f"{', '.join(names)} (the platform's raea.pin)", pin)
    for sha, names in commits.items():
        who = ", ".join(names)
        got = out("gh", "api", f"repos/shinyobjectz/raea-platform/compare/{sha}...main", "--jq",
                  r'"\(.ahead_by) \(.commits[0].commit.committer.date // "")"') if shutil.which("gh") else None
        if got is None:
            say("note", f"{who} run the platform's {sha[:10]}, not compared with its main: no `gh` that can read raea-platform")
        elif got.split()[0] == "0":
            print(f"ok    {who} (the platform's main) {sha[:10]}")
        else:
            n, since = got.split()
            hours = int((time.time() - calendar.timegm(time.strptime(since, "%Y-%m-%dT%H:%M:%SZ"))) / 3600)
            say("error" if hours >= LATE else "note", f"{who} run the platform's {sha[:10]}, {n} commits behind its main: "
                f"the oldest they lack merged {hours} h ago")

    plist = pathlib.Path("/Applications/raea.app/Contents/Info.plist")
    if plist.exists():
        have = plistlib.loads(plist.read_bytes()).get("CFBundleShortVersionString", "?")
        latest = latest_mac()
        if not latest:
            say("note", "the Mac download did not identify an app version")
        elif have != latest:
            say("warn", f"the raea app installed here is {have}. The Mac download offers {latest}")
        else:
            print(f"ok    raea app {have}")
        # the raea commit its app was packaged from (raea-platform tools/raea-app/tree.sh writes raea.pin there); an app
        # packaged before the app moved into raea names a commit of its old repository
        rev = plist.parent / "Resources/feed/REVISION"
        sha = rev.read_text().strip() if rev.exists() else ""
        if sha and out("git", "cat-file", "-e", f"{sha}^{{commit}}") is not None:
            raea(f"raea app {have}", sha)
        else:
            say("note", f"the raea app installed here ({have}) names no raea commit: packaged before its app moved into raea")

    for f in found:
        print(f"{f['severity'].upper():<5} {f['id']} -  {f['what']}")
    n = {s: sum(f["severity"] == s for f in found) for s in ("error", "warn", "note")}
    print(f"{'FAILED' if n['error'] else 'PASSED'}  tools/system.sh drift: {n['error']} errors, {n['warn']} warnings, {n['note']} notes")
    return 1 if n["error"] else 0


def list_cmd(which):
    for r in rows():
        st = "unprobed" if r["probe"] == "-" else r["status"]
        if which in (None, st, r["status"]):
            print(f"{r['id']:<12} fix {r['fix']:<3} {st:<9} {r['what'][:110]}")
    return 0


if __name__ == "__main__":
    a = sys.argv[1:] or ["check"]
    arg = lambda flag: a[a.index(flag) + 1] if flag in a else None
    sys.exit({"check": lambda: check(arg("--base")),
              "census": lambda: census_cmd(arg("--base")),
              "prose": lambda: prose_cmd(arg("--base")),
              "drift": lambda: drift(), "files": lambda: print(*sorted(hand_written()), sep="\n"),
              "list": lambda: list_cmd(a[1] if len(a) > 1 else None)}[a[0]]())
