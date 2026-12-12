#!/usr/bin/env python3
"""tools/check, the repo's one check (tools/check runs this). Every gate is a task of the root moon project, kept once in
.moon/tasks/check.yml with the files it reads, so moon runs only the gates a change touches and keeps a passing gate's
findings in its cache. Each finding prints as raea check prints one (sdk/goal run.ts text()): severity, id, where, what.

  tools/check                every gate this branch touches: its changes since it left origin/main, committed or not
  tools/check --base REV     every gate the changes since REV touch (CI: a pull request's base)
  tools/check --all          every gate
  tools/check NAME...        those gates, touched or not
  --json                     the findings as JSON, in raea check's Finding shape (sdk/raea/src/facts.gen.ts)
  tools/check --gate NAME [--warn] [--tests] -- CMD...
                             one gate as moon runs it: CMD's output made findings, kept in target/check/NAME.json
"""
import json, re, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "target" / "check"
# "path:line: level[code] message", as rask prints a finding
LOCATED = re.compile(r"^([^\s:]+):(\d+): (error|warning|note)\[([\w:-]+)\] (.*)$")
# a repo path, with its line when one follows
PATH = re.compile(r"(?<![\w/.@-])((?:[\w@.+-]+/)+[\w@+-]+(?:\.\w+)?|[\w@+-]+\.(?:rs|ts|tsx|sh|py|toml|tsv|json|md|lock))(?::(\d+))?")
# the gate's own name in front of a line ("size: ", "FAIL tsc: ", "legacy names: ")
PREFIX = re.compile(r"^(?:(?:FAIL|PASS)\s+)?[a-z][a-z0-9 -]{0,24}:\s+")
WARN, NOTE = re.compile(r"\bwarn(ing)?\b", re.I), re.compile(r"\bnote\b", re.I)
# a ratchet that could be lowered
RATCHET = re.compile(r"down to|lower tools/|--accept to drop|set tools/")
FAILED_TEST = re.compile(r"^\s*(?:\(fail\)|✗)\s+(.*)$")

def finding(source, severity, what, file=None, line=None):
    """raea check's Finding, its id as findingId (sdk/raea/src/check.ts) makes one: FNV-1a over file and what"""
    if file is None:
        file, line = next(((m[1], int(m[2]) if m[2] else None) for m in PATH.finditer(what) if (ROOT / m[1]).exists()), (None, None))
    h = 0xCBF29CE484222325
    for b in f"{file or ''}\0{what}".encode():
        h = ((h ^ b) * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF
    return {"id": f"{source}#{h & 0xFFFFFF:06x}", "source": source, "severity": severity,
            "where": {"file": file, "line": line, "goal": None, "frames": None, "seconds": None, "about": []},
            "what": what, "fix": None, "evidence": {"measure": None, "by": "tools/check"}}

bare = lambda l: PREFIX.sub("", PREFIX.sub("", l.strip(), 1), 1)  # a line without its gate's name and a level word in front

def parse(name, text, code, warn_only=False, tests=False):
    """a gate's findings from its output: on a failure each line it printed (an indented line under its heading), on a
    pass only what it calls a warning or a note; a gate that only warns gives warnings either way"""
    lines = [l.rstrip() for l in text.splitlines() if l.strip()]
    out = []
    add = lambda sev, what, source=name, *at: out.append(finding(source, "warn" if warn_only and sev == "error" else sev, what, *at))
    marked = [m for m in map(LOCATED.match, lines) if m]
    for f, n, level, rule, what in (m.groups() for m in marked):
        if not rule.endswith("task"):  # an open task is the board's, not a finding
            add({"warning": "warn"}.get(level, level), what, f"{name}.{rule.split('::')[-1]}", f, int(n))
    if marked and (code == 0 or out):
        return out
    if code == 0:
        for l in [] if tests else [l for l in lines if l[0] not in " \t"]:
            if WARN.search(l) or NOTE.search(l) or RATCHET.search(l):
                add("warn" if WARN.search(l) else "note", bare(l))
        return out
    heading = None
    for i, l in enumerate(lines):
        if tests:
            if m := FAILED_TEST.match(l):
                add("error", f"failed: {m[1]}")
        elif l[0] in " \t":
            m = re.match(r"(\S+?):(\d+):\s*(.*)", l.strip())
            item, at = (m[3], (m[1], int(m[2]))) if m and (ROOT / m[1]).exists() else (l.strip(), ())
            add("note" if heading and RATCHET.search(heading) else "warn" if WARN.search(l) else "error", f"{heading}: {item}" if heading else item, name, *at)
        elif i + 1 < len(lines) and lines[i + 1][0] in " \t":
            heading = bare(l).rstrip(":")
        else:
            heading = None
            add("warn" if WARN.search(l) else "error", bare(l))
    if not any(f["severity"] == ("warn" if warn_only else "error") for f in out):
        add("error", f"failed (exit {code}): {bare(lines[-1]) if lines else 'no output'}; target/check/{name}.log has it all")
    return out

def gate(argv):
    """one gate, as its moon task runs it: its exit is the script's, or 0 for a gate that only warns"""
    opts, cmd = argv[:argv.index("--")], argv[argv.index("--") + 1:]
    t = time.time()
    p = subprocess.run(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    sys.stdout.write(p.stdout)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{opts[0]}.log").write_text(p.stdout)
    found = {"seconds": round(time.time() - t, 1), "findings": parse(opts[0], p.stdout, p.returncode, "--warn" in opts, "--tests" in opts)}
    (OUT / f"{opts[0]}.json").write_text(json.dumps(found, indent=1))
    return 0 if "--warn" in opts else p.returncode

def run(*cmd, **kw):
    return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, **kw)

def changed(base):
    """the files changed since base (else since this branch left origin/main), committed or not; None when there's no base"""
    base = base or run("git", "merge-base", "origin/main", "HEAD").stdout.strip()
    diff = run("git", "diff", "--name-only", base) if base else None
    if diff is None or diff.returncode:
        return None if diff is None else sys.exit(f"check: can't compare with {base}: {diff.stderr.strip()}")
    return sorted(set(diff.stdout.split()) | set(run("git", "ls-files", "-o", "--exclude-standard").stdout.split()))

def text(r):
    t = [f"{f['severity'].upper():<5} {f['id']} {w['file'] or '-'}{':%s' % w['line'] if w['line'] else ''}  {f['what']}"
         for f in r["findings"] for w in [f["where"]]]
    t += [f"{'ok  ' if g['passed'] else 'FAIL'} {g['name']} ({g['status']}, {g['seconds']}s)" for g in r["gates"] if g["status"] != "skipped"]
    ran = sum(g["status"] != "skipped" for g in r["gates"])
    return "\n".join(t + [f"{'PASSED' if r['passed'] else 'FAILED'}  tools/check ({r['mode']}): {ran} of {len(r['gates'])} gates,"
                          f" {r['errors']} errors, {r['warnings']} warnings"])

def main(argv):
    if argv[:1] == ["--gate"] and "--" in argv:
        return gate(argv[1:])
    q = run("moon", "query", "tasks")
    if q.returncode:
        sys.exit(f"check: moon can't read the gates:\n{q.stderr.strip()}")
    tasks = json.loads(q.stdout)["tasks"].get("repo", {})
    public = sorted(k for k, v in tasks.items() if not v["options"].get("internal"))
    if any(a in ("-h", "--help", "--list") for a in argv):  # how to run it, and the gates with what each holds
        return print(__doc__.strip() + "\n\n" + "\n".join(f"  {k:<14} {tasks[k].get('description', '')}" for k in public))
    base = argv[argv.index("--base") + 1] if "--base" in argv else None
    names = [a for a in argv if not a.startswith("-") and a != base]
    if unknown := [n for n in names if n not in public]:
        sys.exit(f"check: no gate {', '.join(unknown)} (tools/check --help)")
    files = None if names or "--all" in argv else changed(base)
    mode = ", ".join(names) if names else "all" if files is None else f"changed since {base or 'origin/main'}"
    want = names or public
    for n in want:
        (OUT / f"{n}.json").unlink(missing_ok=True)
    args = ["moon", "exec", *[f"repo:{n}" for n in want], "--on-failure", "continue", "--summary", "none", *(["--affected", "--stdin"] if files else [])]
    if "--json" not in argv:
        print(f"check: {mode}: {len(want)} gates through moon...", file=sys.stderr)
    (report := ROOT / ".moon/cache/runReport.json").unlink(missing_ok=True)  # what moon did with each: passed, failed, cached
    # no file changed: no gate to run (moon reads an empty line on stdin as a file every gate reads)
    p = run(*args, input="\n".join(files or [])) if files != [] else subprocess.CompletedProcess(args, 0, "", "")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "moon.log").write_text(p.stdout + p.stderr)
    actions = json.loads(report.read_text()).get("actions", []) if report.exists() else []
    moon_said = {m[1]: str(a["status"]).lower() for a in actions if (m := re.match(r"RunTask\(repo:([\w-]+)\)", a["label"]))}
    r = {"mode": mode, "gates": [], "findings": []}
    for n in want:
        f = OUT / f"{n}.json"
        g = json.loads(f.read_text()) if f.exists() else None
        if g is None and moon_said.get(n, "skipped") not in ("skipped", "passed", "cached"):
            g = {"seconds": 0, "findings": [finding(n, "error", f"moon couldn't run it ({moon_said[n]}): target/check/moon.log")]}
        bad = g is not None and any(x["severity"] == "error" for x in g["findings"])
        r["gates"].append({"name": n, "status": "skipped" if g is None else moon_said.get(n, "ran"), "passed": not bad,
                           "seconds": g["seconds"] if g else 0})
        r["findings"] += g["findings"] if g else []
    if p.returncode and all(g["status"] == "skipped" for g in r["gates"]):
        r["findings"].append(finding("moon", "error", f"moon failed: {(p.stderr or p.stdout).strip()[-400:]}"))
    r["findings"].sort(key=lambda f: (["error", "warn", "note"].index(f["severity"]), f["source"], f["where"]["file"] or "", f["where"]["line"] or 0))
    n = {s: sum(f["severity"] == s for f in r["findings"]) for s in ("error", "warn")}
    r.update(errors=n["error"], warnings=n["warn"], passed=n["error"] == 0)
    print(json.dumps(r, indent=1) if "--json" in argv else text(r))
    return 0 if r["passed"] else 1

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
