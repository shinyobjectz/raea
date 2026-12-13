#!/usr/bin/env python3
"""The system register's checks (docs/system/map.md). Run from any repo that has a docs/system/ folder:

  tools/system.sh check            every probe in docs/system/broken.tsv: a fixed row whose probe fails is a regression
                                   (exit 1); an open row whose probe passes must be marked fixed (exit 1); also the
                                   census against docs/system/census.max
  tools/system.sh census           the special-case counts, by kind (agent-ergonomics' census), and the hand-written lines
  tools/system.sh census --update  docs/system/census.max rewritten to today's counts (refused if any count rose,
                                   the hand-written lines included)
  tools/system.sh drift            what runs against main, as each service says its commit: the farm and the boxes
                                   (raea's main), the platform's API, dashboard and site (their raea.pin against
                                   raea's main, their own commit against the platform's main), the raea app installed
                                   here (against the latest release). Findings print as tools/check prints them;
                                   exit 1 when a service lacks a commit merged over a day ago or names none
  tools/system.sh list [open|fixed|unprobed]   the register's rows, briefly
"""
import calendar, json, os, pathlib, plistlib, re, shutil, subprocess, sys, time, urllib.request

ROOT = pathlib.Path(subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True,
                                   check=True).stdout.strip())
SYS = ROOT / "docs" / "system"
BROKEN, CENSUS_MAX = SYS / "broken.tsv", SYS / "census.max"


def rows():
    lines = BROKEN.read_text().splitlines()
    head = lines[0].split("\t")
    for n, line in enumerate(lines[1:], 2):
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


def check():
    bad, counts = 0, {"open": 0, "fixed": 0, "unprobed": 0}
    for r in rows():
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
    return bad | census_check()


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
SKIP = re.compile(r"^tools/system\.py$|(^|/)(vendor|node_modules|target|dist|build|generated|third_party)/|\.min\.js$")
# the code raea writes by hand: what .gitattributes marks linguist-generated (rewritten by a tool) or linguist-vendored
# (someone else's, imported) isn't, so it's left out of every count
CODE = (".rs", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".py", ".sh", ".wgsl", ".wesl", ".swift", ".go")

def hand_written():
    files = [f for f in subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True).stdout.split()
             if not SKIP.search(f)]
    attrs = subprocess.run(["git", "check-attr", "linguist-generated", "linguist-vendored", "--stdin"], cwd=ROOT,
                           input="\n".join(files), capture_output=True, text=True).stdout
    marked = {l.split(": ")[0] for l in attrs.splitlines() if l.endswith(": true")}
    return [f for f in files if f not in marked]


def census_rows():
    """census.max's rows, {key: ceiling}. A key is KIND, or KIND@FOLDER for a folder counted on its own (a scope)"""
    if not CENSUS_MAX.exists():
        return {}
    return dict(l.split("\t") for l in CENSUS_MAX.read_text().splitlines() if l and not l.startswith("#"))


def census():
    # each file read once, every kind's patterns run over it (a pass per pattern read the tree fifteen times)
    rules = [(kind, sufs, re.compile(pat)) for kind, rs in KINDS.items() for sufs, pat in rs]
    out = dict.fromkeys(KINDS, 0)
    out["hand-written-lines"] = 0
    # the scopes are the folders census.max's rows name (an imported app: its counts never pay for the rest's, nor
    # the rest's for its); a file counts in the longest scope its path is under, else in the unscoped rows
    scopes = sorted({k.split("@", 1)[1] for k in census_rows() if "@" in k}, key=len, reverse=True)
    out.update({f"{k}@{s}": 0 for s in scopes for k in list(out)})
    for f in hand_written():
        at = next((f"@{s}" for s in scopes if f.startswith(s + "/")), "")
        mine = [(kind, rx) for kind, sufs, rx in rules if f.endswith(sufs)]
        if not mine and not f.endswith(CODE):
            continue
        try:
            raw = (ROOT / f).read_bytes()
        except (IsADirectoryError, FileNotFoundError):
            continue  # a submodule or a file deleted in the work tree
        text = raw.decode(errors="ignore").replace("\r\n", "\n").replace("\r", "\n")  # as read_text() reads it
        for kind, rx in mine:
            out[kind + at] += len(rx.findall(text))
        if f.endswith(CODE):
            out["hand-written-lines" + at] += raw.count(b"\n")
    return out


def census_check():
    allowed = census_rows()
    bad = 0
    for kind, n in census().items():
        a = int(allowed.get(kind, 0 if "@" in kind else n))  # a scope holds every kind: one with no row allows none
        if n > a:
            print(f"system: {kind} rose to {n} (allowed {a}; tools/system.sh census says where)", file=sys.stderr)
            bad = 1
    return bad


def census_cmd(update):
    now = census()
    for k, v in now.items():
        print(f"{v:7} {k}")
    if update:
        old = census_rows()
        rose = [f"{k}: {old[k]} -> {v}" for k, v in now.items() if k in old and v > int(old[k])]
        if rose:
            print("system: refused, these rose: " + ", ".join(rose), file=sys.stderr)
            return 1
        # each row takes today's count where it stands, so the reason lines people wrote stay beside their rows
        lines = CENSUS_MAX.read_text().splitlines() if CENSUS_MAX.exists() else \
            ["# special cases per kind (tools/system.sh census): only goes down"]
        lines = [l if not l or l.startswith("#") else f"{l.split(chr(9))[0]}\t{now[l.split(chr(9))[0]]}" for l in lines]
        CENSUS_MAX.write_text("\n".join(lines + [f"{k}\t{v}" for k, v in now.items() if k not in old]) + "\n")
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
LATE = 24  # hours a merged commit may wait for its deploy; older than that and a service behind it has drifted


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

    env = dict(os.environ)
    farm_env = pathlib.Path.home() / ".config/raea-cloud/farm.env"
    if farm_env.exists():
        env.update(l.split("=", 1) for l in farm_env.read_text().split() if "=" in l)
    if env.get("RAEA_CLOUD_GPU_URL") and env.get("RAEA_CLOUD_GPU_TOKEN"):
        h = ask(env["RAEA_CLOUD_GPU_URL"].rstrip("/") + "/v1/health", env["RAEA_CLOUD_GPU_TOKEN"])
        raea("farm", h.get("commit")) if h else say("error", "farm: /v1/health did not answer")
    else:
        say("note", "farm not read: RAEA_CLOUD_GPU_URL and RAEA_CLOUD_GPU_TOKEN aren't set (~/.config/raea-cloud/farm.env)")

    apps = json.loads(out("fly", "apps", "list", "--org", "raea", "--json") or "null") if shutil.which("fly") else None
    if apps is None:
        say("note", "boxes not read: no `fly` signed in to raea's org")
    by = {}
    for app in sorted(a["Name"] for a in apps or [] if a["Name"].startswith("raea-box-") and a["Name"] != "raea-box-image"):
        for m in json.loads(out("fly", "machines", "list", "-a", app, "--json") or "[]"):
            tag = (m.get("image_ref") or {}).get("tag", "?")
            by.setdefault(tag, []).append(f"{app.removeprefix('raea-box-')}({m.get('state', '?')})")
    for tag, boxes in sorted(by.items()):
        raea(f"boxes {' '.join(boxes)}", tag.rsplit("-", 1)[-1])

    pins, commits = {}, {}
    for name, url in PLATFORM.items():
        h = ask(url)
        if not h or not h.get("commit") or not h.get("pin"):
            say("error", f"{name}: {url} " + ("did not answer" if not h else "names no commit: it wasn't deployed by the platform's deploy.sh"))
            continue
        pins.setdefault(h["pin"], []).append(name)
        commits.setdefault(h["commit"], []).append(name)
    for pin, names in pins.items():
        raea(f"{', '.join(names)} (the platform's raea.pin)", pin)
    for sha, names in commits.items():
        who = ", ".join(names)
        got = out("gh", "api", f"repos/shinyobjectz/raea-platform/compare/{sha}...main", "--jq",
                  '"\(.ahead_by) \(.commits[0].commit.committer.date // "")"') if shutil.which("gh") else None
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
        try:
            latest = urllib.request.urlopen("https://github.com/shinyobjectz/raea/releases/latest", timeout=30).geturl().rsplit("/v", 1)[-1]
        except OSError:
            latest = have
        if have != latest:
            say("warn", f"the raea app installed here is {have}; the latest release is {latest}")
        else:
            print(f"ok    raea app {have}")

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
    sys.exit({"check": lambda: check(),
              "census": lambda: census_cmd("--update" in a),
              "drift": lambda: drift(),
              "list": lambda: list_cmd(a[1] if len(a) > 1 else None)}[a[0]]())
