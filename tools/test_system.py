#!/usr/bin/env python3
"""tools/system.sh's census against the base commit, and tools/retired.sh's sorted lists, each on a tiny repo of
its own (the system-tests gate). Prints "(pass) NAME" or "(fail) NAME" per case, as bun does; exit 1 on a failure."""
import pathlib, shutil, subprocess, sys, tempfile

TOOLS = pathlib.Path(__file__).resolve().parent
failed, made = 0, []


def sh(repo, *cmd):
    # a CI event's pull request body (GITHUB_EVENT_PATH) is the real one's, not this repo's: only a case sets it
    return subprocess.run(["env", "-u", "GITHUB_EVENT_PATH", *cmd], cwd=repo, capture_output=True, text=True)


def git(repo, *a):
    r = sh(repo, "git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.hooksPath=/dev/null",
           "-c", "commit.gpgsign=false", *a)
    assert r.returncode == 0, r.stderr
    return r.stdout


def repo(files):
    """a repo whose main (origin/main) holds FILES and the census, on a branch of its own"""
    d = pathlib.Path(tempfile.mkdtemp(prefix="census-"))
    made.append(d)
    (d / "tools").mkdir()
    for f in ("system.py", "retired.sh"):
        shutil.copy(TOOLS / f, d / "tools" / f)
    write(d, {"docs/system/broken.tsv": "id\tfix\tstatus\twhat\tevidence\tprobe\n", "docs/system/census.scopes": "app\n",
              **files})
    git(d, "init", "-q", "-b", "main")
    commit(d, "base")
    git(d, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(d, "checkout", "-q", "-b", "change")
    return d


def write(d, files):
    for f, text in files.items():
        (d / f).parent.mkdir(parents=True, exist_ok=True)
        (d / f).write_text(text)


def commit(d, message):
    git(d, "add", "-A")
    git(d, "commit", "-q", "--allow-empty", "-m", message)


def case(name, ok, detail=""):
    global failed
    print(f"({'pass' if ok else 'fail'}) {name}" + ("" if ok else f": {detail.strip()[-600:]}"))
    failed |= not ok


def retired(d, files=None, *a):
    return write(d, files or {}) or sh(d, "bash", "tools/retired.sh", *a)


def check(d, files=None, message=None, *env):
    """FILES written, committed with MESSAGE when one is given, then tools/system.sh check: (its exit, its output)"""
    write(d, files or {})
    if message:
        commit(d, message)
    r = sh(d, *env, "python3", "tools/system.py", "check")
    return r.returncode, r.stdout + r.stderr


# each case swaps a line for another, so only the kind it means changes (the hand-written lines stay level)
BASE = {"a.ts": "const x = process.env.X\nconst y = process.env.Y\nlet p = 1\nlet q = 2\n",
        "app/b.ts": "const z = process.env.Z\nlet r = 3\n"}
W = {"a.ts": BASE["a.ts"].replace("let p = 1", "const w = process.env.W")}

code, out = check(repo(BASE), {"a.ts": BASE["a.ts"].replace("const y = process.env.Y", "let y = 0")}, "one env read fewer")
case("a drop passes", code == 0 and "1 kinds fell, 0 rose" in out, out)

code, out = check(d := repo(BASE), W, "one env read more")
case("a rise fails, naming the line to add", code == 1 and "Census-Raise: env-read +1: <why" in out, out)
code, out = check(d, {"a.ts": W["a.ts"].replace("let q = 2", "const v = process.env.V")},
                  "and another\n\nCensus-Raise: env-read +1: only one of the two is meant")
case("a rise larger than its Census-Raise lines fails", code == 1 and "more than its Census-Raise lines allow (1)" in out, out)
code, out = check(d, None, "the second\n\nCensus-Raise: env-read +1: W and V are both read where the box starts")
case("a rise with Census-Raise lines that add up passes", code == 0 and "allowed by" in out, out)

code, out = check(repo(BASE), W, "one env read more\n\nCensus-Raise: sleep +1: a different kind")
case("a Census-Raise line for another kind doesn't allow it", code == 1 and "env-read rose by 1" in out, out)

code, out = check(d := repo(BASE), {"app/b.ts": BASE["app/b.ts"].replace("let r = 3", "const w = process.env.W")},
                  "a scoped rise\n\nCensus-Raise: env-read +1: not the scope's kind")
case("a scope's rise needs KIND@FOLDER", code == 1 and "Census-Raise: env-read@app +1:" in out, out)
code, out = check(d, None, "Census-Raise: env-read@app +1: the app reads its port")
case("a scope's rise with its KIND@FOLDER line passes", code == 0, out)

d = repo(BASE)
(d / "event.json").write_text('{"pull_request": {"body": "Why:\\r\\n\\r\\nCensus-Raise: sleep +1: the retry waits\\r\\n"}}')
code, out = check(d, {"a.ts": BASE["a.ts"].replace("let p = 1", "setTimeout(f, 1)")}, "a sleep", f"GITHUB_EVENT_PATH={d}/event.json")
case("a Census-Raise line in the pull request's body passes", code == 0 and "allowed by" in out, out)

git(d := repo(BASE), "checkout", "-q", "main")
write(d, W)
commit(d, "on main\n\nCensus-Raise: env-read +1: main's own commit")
git(d, "update-ref", "refs/remotes/origin/main", "HEAD")  # main is where origin/main is: its base is HEAD^
code, out = check(d)
case("on main the base is the last commit's parent", code == 0 and "allowed by" in out, out)

d = repo(BASE)
shutil.copytree(TOOLS.parent / "zoo/prompts/sinks", d / "zoo/prompts/sinks")
commit(d, "the sink rules")
usage = 'pub const USAGE: &str = "usage: raea x FILE";\n'
code, out = check(d, {"c.rs": usage}, "a verb's usage\n\nCensus-Raise: prose +1: it's short")
case("prose: inline text a model reads fails, and no Census-Raise line allows it", code == 1 and "prose rose by 1" in out
     and "takes no Census-Raise line" in out, out)
system = 'const m = [{ role: "system", content: "You read a script and answer" }]\n'
sinks = {f"zoo/prompts/sinks/{y.name}": y.read_text() for y in (TOOLS.parent / "zoo/prompts/sinks").glob("*.yml")}
code, out = check(repo({**BASE, "a.ts": BASE["a.ts"].replace("let p = 1\n", system), **sinks}), {"b.ts": "let s = 1\n"}, "else")
case("prose: a strict rule's match fails even when the base had it", code == 1 and "a.ts:3: ts-system-content is strict" in out, out)
thrown = 'throw new Error("the take was never cut")\n'
d = repo({**BASE, "a.ts": BASE["a.ts"].replace("let p = 1\n", thrown), **sinks})
code, out = check(d, {"a.ts": BASE["a.ts"].replace("let p = 1\n", 'throw invalid("the take was never cut")\n')}, "another shape")
case("prose: each rule is held to its own count, so one's fall doesn't pay for another's rise", code == 1
     and "rose by 1 in ts-error-invalid (0 -> 1)" in out and "prose rose" not in out.replace("prose rose by 1 in", ""), out)
code, out = check(d, {"a.ts": BASE["a.ts"].replace("let p = 1\n", thrown), "a.test.ts": thrown}, "a test's own")
case("prose: a test's own error isn't counted", "ts-error-new" not in out and "prose" not in out, out)
code, out = check(d, {"a.test.ts": "", "zoo/prompts/strict.txt": "# done\na.ts\n"}, "a.ts is done")
case("prose: a match in a file zoo/prompts/strict.txt names fails, though the base had it", code == 1
     and "a.ts:3: ts-error-new is strict (zoo/prompts/strict.txt names its file)" in out, out)
code, out = check(d, {"a.ts": BASE["a.ts"], "zoo/prompts/strict.txt": "a.ts\ngone.ts\n"}, "gone.ts is listed")
case("prose: a strict.txt naming a file that isn't here fails", code == 1
     and "zoo/prompts/strict.txt names gone.ts, which isn't a hand-written file or a folder of them here" in out and "a.ts:" not in out, out)
code, out = check(d, {"app/b.ts": thrown, "zoo/prompts/strict.txt": "# done\napp/\n"}, "app/ is done")
case("prose: a folder strict.txt names (dir/) holds every file under it", "app/b.ts:1: ts-error-new is strict (zoo/prompts/strict.txt names its file)" in out, out)

# another repo's tree (raea-platform's gate): raea's script and sink rules from outside it, each rule held to its own count
raea = pathlib.Path(tempfile.mkdtemp(prefix="raea-"))
made.append(raea)
(raea / "tools").mkdir()
shutil.copy(TOOLS / "system.py", raea / "tools" / "system.py")
shutil.copytree(TOOLS.parent / "zoo/prompts/sinks", raea / "zoo/prompts/sinks")
other = lambda d, files=None, message=None: (write(d, files or {}), message and commit(d, message),
                                             sh(d, "python3", str(raea / "tools/system.py"), "prose"))[2]
r = other(d := repo({**BASE, "a.ts": BASE["a.ts"].replace("let p = 1\n", system)}), {"b.ts": "let s = 1\n"}, "else")
case("prose (another repo): a match the base had passes, raea's strict mark not read",
     r.returncode == 0 and "ts-system-content 1" in r.stdout, r.stdout + r.stderr)
r = other(d, {"b.ts": system}, "one more")
case("prose (another repo): a rule's rise fails, naming where", r.returncode == 1 and "rose by 1 in ts-system-content (1 -> 2)" in r.stderr
     and "system:   b.ts:1" in r.stderr and "a.ts" not in r.stderr, r.stdout + r.stderr)
r = other(d, {"b.ts": "let s = 1\n", "a.ts": BASE["a.ts"]}, "none")
case("prose (another repo): a fall passes", r.returncode == 0 and "prose 0 (1 at" in r.stdout, r.stdout + r.stderr)
r = other(d, {"b.ts": thrown, "prompts/strict.txt": "b.ts\n"}, "b.ts is done")
case("prose (another repo): a match in a file its prompts/strict.txt names fails", r.returncode == 1
     and "b.ts:1: ts-error-new is strict (prompts/strict.txt names its file)" in r.stderr, r.stdout + r.stderr)
r = other(d, {"b.ts": thrown * 2, "prompts/strict.txt": "# none\n", "prompts/outside.txt": "# a page's own words\nb.ts\n"}, "b.ts is a page's")
case("prose (another repo): a file its prompts/outside.txt names isn't counted", r.returncode == 0 and "ts-error-new" not in r.stdout, r.stdout + r.stderr)

commit(d := repo(BASE), "nothing yet")
code, out = check(d, W)
case("what isn't committed yet is counted", code == 1 and "env-read rose by 1" in out, out)

d = repo({"docs/system/broken.tsv": "# how to take an id\nid\tfix\tstatus\twhat\tevidence\tprobe\nB1\t-\topen\tone\t-\tfalse\nB1\t-\tfixed\ttwo\t-\ttrue\n"})
code, out = check(d, None, "two lanes took B1")
case("register: past the head's # lines, an id two rows hold fails, naming both", code == 1 and "broken.tsv:3 and :4" in out and "1 open and probed, 1 fixed" in out, out)

rows = {"docs/system/retired.tsv": "gone-b\tsay b\ngone-a\tsay a\n",
        "docs/system/retired.skip.tsv": "docs/system/retired.skip.tsv\tits lists\ndocs/system/retired.tsv\tits lists\n"
                                        "tools/**\tthe gates, which cite the real repo's\nx.md\twhy\n",
        "x.md": "gone-a\n", "y.md": "fine\n"}
r = retired(d := repo(rows))
case("retired: an unsorted list fails", r.returncode == 1 and "isn't sorted" in r.stdout, r.stdout + r.stderr)
r = retired(d, {"docs/system/retired.tsv": "gone-a\tsay a\ngone-b\tsay b\n"})
case("retired: a sorted list passes, its skip list honoured", r.returncode == 0, r.stdout + r.stderr)
r = retired(d, {"y.md": "gone-b\n"})
case("retired: a gone name fails with what to say", r.returncode == 1 and 'y.md:1: "gone-b" is retired; say say b' in r.stdout,
     r.stdout + r.stderr)
r = retired(d, {"docs/system/retired.tsv": "gone-a\tsay a\ngone-b\tsay b\tkeep/** y.md\n"})
case("retired: a word is still the word where its row keeps it", r.returncode == 0, r.stdout + r.stderr)
r = retired(d, {"z.md": "gone-b\n"})
case("retired: and refused everywhere else", r.returncode == 1 and 'z.md:1: "gone-b"' in r.stdout and "y.md" not in r.stdout,
     r.stdout + r.stderr)
r = retired(d, {"z.md": "fine\n", "s.feature": "Feature: s\n  @history\n  Scenario: S1\n    Then gone-a is refused\n\n  Scenario: S2\n    Then gone-a is said\n"})
case("retired: a spec's @history scenario isn't held, and the scenario after it is",
     r.returncode == 1 and 's.feature:7: "gone-a"' in r.stdout and "s.feature:4" not in r.stdout, r.stdout + r.stderr)
r = retired(d, {}, "--skip", str((p := repo({"s.tsv": "x.md\tw\n", "x.md": "gone-a\n", "y.md": "gone-b\n"})) / "s.tsv"), str(p))
case("retired: --skip holds each DIR only, to its own skip list, no row keeping a file there", r.returncode == 1
     and 'y.md:1: "gone-b"' in r.stdout and "x.md" not in r.stdout and "s.feature" not in r.stdout, r.stdout + r.stderr)
r = retired(d, {"docs/system/retired.tsv": "gone-a\tsay a\ngone-a\tsay a\n"})
case("retired: a doubled row fails", r.returncode == 1, r.stdout + r.stderr)
d = repo({"docs/system/retired.tsv": "gone-a\tsay a\n", "docs/a.feature": "", "pkg/spec/p.feature": "",
          "docs/system/retired.skip.tsv": "docs/system/retired.skip.tsv\tits lists\ndocs/system/retired.tsv\tits lists\ntools/**\tits\n",
          "x.md": "As docs/a.feature A1 and a.feature say; raea-platform docs/home.feature HM5 is that repo's\n",
          "pkg/src/f.ts": "// spec/p.feature P1\n", "b.feature": "Feature: b\n  @history\n  Scenario: B1\n    Then docs/o.feature\n"})
r = sh(d, "bash", "tools/retired.sh")
case("retired: a spec cited from the root, a folder above or by name passes, as do raea-platform's and @history's",
     r.returncode == 0, r.stdout + r.stderr)
write(d, {"pkg/src/g.ts": "// docs/gone.feature G1, ../spec/p.feature P2 and gone.feature\n"})
r = sh(d, "bash", "tools/retired.sh")
case("retired: a spec or doc cited that is nowhere fails", r.returncode == 1 and 'g.ts:1: "docs/gone.feature" is cited'
     in r.stdout and '"gone.feature"' in r.stdout and "p.feature" not in r.stdout, r.stdout + r.stderr)
for d in made:
    shutil.rmtree(d)
sys.exit(failed)
