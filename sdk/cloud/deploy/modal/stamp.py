# The commit a hand deploy of one of raea's Modal apps is of (docs/system/broken.tsv A-S09-12): RAEA_COMMIT when the
# deploy names one, else this checkout's HEAD, which must be clean and on origin/main (RAEA_DEPLOY_FORCE=1 overrules,
# and the commit is then said with "+dirty", which drift reports). The app's image carries it as RAEA_COMMIT, /healthz
# says it, and tools/system.sh drift reads it. Imported at a deploy only (modal.is_local()), never in a container.
import os
import subprocess


def deploy_commit(app: str) -> str:
    if os.environ.get("RAEA_COMMIT"):
        return os.environ["RAEA_COMMIT"]
    here = os.path.dirname(os.path.abspath(__file__))

    def git(*a: str) -> subprocess.CompletedProcess:
        return subprocess.run(["git", "-C", here, *a], capture_output=True, text=True)

    head = git("rev-parse", "HEAD").stdout.strip()
    git("fetch", "-q", "origin", "main")
    dirty = bool(git("status", "--porcelain").stdout.strip())
    on_main = git("merge-base", "--is-ancestor", head, "origin/main").returncode == 0
    if dirty or not on_main:
        why = "the tree has changes" if dirty else f"{head[:10]} isn't on origin/main"
        if os.environ.get("RAEA_DEPLOY_FORCE") != "1":
            raise SystemExit(f"{app}: {why}: deploy a clean commit of main (RAEA_DEPLOY_FORCE=1 overrules)")
        return head + "+dirty"
    return head
