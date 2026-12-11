#!/usr/bin/env python3
"""The system register's checks (docs/system/map.md). Run from any repo that has a docs/system/ folder:

  tools/system.sh check            every probe in docs/system/broken.tsv: a fixed row whose probe fails is a regression
                                   (exit 1); an open row whose probe passes must be marked fixed (exit 1); also the
                                   census against docs/system/census.max
  tools/system.sh census           the special-case counts, by kind (agent-ergonomics' census), and the hand-written lines
  tools/system.sh census --update  docs/system/census.max rewritten to today's counts (refused if a special case rose;
                                   the lines keep the lowest count yet)
  tools/system.sh drift            what runs (each box's image) against main: commits behind, per box
  tools/system.sh list [open|fixed|unprobed]   the register's rows, briefly
"""
import json, os, re, subprocess, sys, pathlib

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
# counted and reported; a rise only warns for now, and fails once the plan flips its gates (the special cases fail now)
WARN = {"hand-written-lines"}


def hand_written():
    files = [f for f in subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True).stdout.split()
             if not SKIP.search(f)]
    attrs = subprocess.run(["git", "check-attr", "linguist-generated", "linguist-vendored", "--stdin"], cwd=ROOT,
                           input="\n".join(files), capture_output=True, text=True).stdout
    marked = {l.split(": ")[0] for l in attrs.splitlines() if l.endswith(": true")}
    return [f for f in files if f not in marked]


def census():
    files = hand_written()
    out = {}
    for kind, rules in KINDS.items():
        n = 0
        for sufs, pat in rules:
            rx = re.compile(pat)
            for f in files:
                if f.endswith(sufs):
                    try:
                        n += len(rx.findall((ROOT / f).read_text(errors="ignore")))
                    except (IsADirectoryError, FileNotFoundError):
                        continue  # a submodule or a file deleted in the work tree
        out[kind] = n
    lines = 0
    for f in files:
        if f.endswith(CODE):
            try:
                lines += (ROOT / f).read_bytes().count(b"\n")
            except (IsADirectoryError, FileNotFoundError):
                continue
    out["hand-written-lines"] = lines
    return out


def census_check():
    if not CENSUS_MAX.exists():
        return 0
    allowed = dict(l.split("\t") for l in CENSUS_MAX.read_text().splitlines() if l and not l.startswith("#"))
    bad = 0
    for kind, n in census().items():
        a = int(allowed.get(kind, n))
        if n > a and kind in WARN:
            print(f"system: warning: {kind} rose to {n}, {n - a} over its lowest ({a})", file=sys.stderr)
        elif n > a:
            print(f"system: {kind} rose to {n} (allowed {a}; tools/system.sh census says where)", file=sys.stderr)
            bad = 1
    return bad


def census_cmd(update):
    now = census()
    for k, v in now.items():
        print(f"{v:7} {k}")
    if update:
        old = {}
        if CENSUS_MAX.exists():
            old = dict(l.split("\t") for l in CENSUS_MAX.read_text().splitlines() if l and not l.startswith("#"))
        rose = [f"{k}: {old[k]} -> {v}" for k, v in now.items() if k in old and v > int(old[k]) and k not in WARN]
        now = {k: min(v, int(old[k])) if k in WARN and k in old else v for k, v in now.items()}
        if rose:
            print("system: refused, these rose: " + ", ".join(rose), file=sys.stderr)
            return 1
        CENSUS_MAX.write_text("# special cases per kind (tools/system.sh census): only goes down\n" +
                              "".join(f"{k}\t{v}\n" for k, v in now.items()))
    return 0


def drift():
    main = subprocess.run(["git", "ls-remote", "origin", "main"], cwd=ROOT, capture_output=True,
                          text=True).stdout.split()[0]
    subprocess.run(["git", "fetch", "-q", "origin", "main"], cwd=ROOT)
    apps = json.loads(subprocess.run(["fly", "apps", "list", "--org", "raea", "--json"], capture_output=True,
                                     text=True, check=True).stdout)
    by = {}
    for app in sorted(a["Name"] for a in apps if a["Name"].startswith("raea-box-") and a["Name"] != "raea-box-image"):
        ms = json.loads(subprocess.run(["fly", "machines", "list", "-a", app, "--json"], capture_output=True,
                                       text=True).stdout or "[]")
        for m in ms:
            tag = (m.get("image_ref") or {}).get("tag", "?")
            by.setdefault(tag, []).append(f"{app.removeprefix('raea-box-')}({m.get('state', '?')})")
    behind_any = 0
    for tag, boxes in sorted(by.items()):
        sha = tag.rsplit("-", 1)[-1]
        n = subprocess.run(["git", "rev-list", "--count", f"{sha}..{main}"], cwd=ROOT, capture_output=True,
                           text=True).stdout.strip() or "?"
        behind_any |= n != "0"
        print(f"boxes {tag}: {n} commits behind main ({main[:10]}): {' '.join(boxes)}")
    return 1 if behind_any else 0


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
