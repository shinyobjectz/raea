"""The scripts gate: a check a person runs by hand (one that needs a GPU, a screen or minutes) still finds its files. No
gate runs one, so a move that broke it went unseen: eight in sdk/react/bench started in the wrong folder and named files
that had moved. For each script under a bench or test folder: it starts at the repo's root when it names paths from
there, and each path it names is there (up to its first $variable).

    python3 tools/scripts.py"""
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath
from posixpath import normpath

TOP = "apps|docs|engine|integrations|pretty-please|sdk|skills|tools|zoo"
NAMED = re.compile(rf"(?<![\w/$}}.~{{-])((?:{TOP})/[\w./@-]*)(\$)?")
START = re.compile(r'^\s*cd "\$\(dirname "\$0"\)((?:/\.\.)+)"', re.M)
FILE = re.compile(r"\.(sh|py|pl|tsx?|m?js|json|tsv|txt)$")


def faults(path: str, text: str, there) -> list[str]:
    """what this script can't find; `there` says whether a path from the root exists"""
    named = set()
    for p, made in NAMED.findall(text):
        if made:  # a name made as it runs: the folder it is in
            named.add(p.rsplit("/", 1)[0])
        elif FILE.search(p.rstrip(".")):
            named.add(p.rstrip("."))
    out = []
    for up in START.findall(text):
        at = normpath(str(PurePosixPath(path).parent) + up)
        if at != "." and any(there(p) and not there(f"{at}/{p}") for p in named):
            out.append(f"{path} starts in {at}, and names its files from the repo's root")
    return out + [f"{path} names {p}, which isn't there" for p in sorted(named) if not there(p)]


def main() -> int:
    ls = ["git", "ls-files", "-co", "--exclude-standard", "*.sh"]
    files = subprocess.run(ls, capture_output=True, text=True, check=True).stdout.split()
    mine = [f for f in files if re.search(r"/(bench|test)/", f) and "vendor/" not in f and Path(f).is_file()]
    bad = [x for f in mine for x in faults(f, Path(f).read_text(), lambda p: Path(p).exists())]
    print("\n".join(f"FAIL scripts: {b}" for b in bad) or f"scripts: {len(mine)} find their files")
    return int(bool(bad))


if __name__ == "__main__":
    sys.exit(main())
