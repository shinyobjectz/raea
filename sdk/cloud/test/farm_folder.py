"""farm.copy_here / hand_on / took_folder (a job's folder handed to its runs by value, 12-08): the run's copy is the
coordinator's, file for file, at the same path and with the same times (raea keys a bundle by both), its links as
links, a big file as a link to the volume, .git and out/ left behind, the bundles taken, and a folder over FOLDER_MOST
not handed on. Run with a Python that has modal installed (farm.py imports it): python test/farm_folder.py"""

import os
import shutil
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "deploy", "modal"))
import farm  # noqa: E402

t = tempfile.mkdtemp()
farm.JOBS = f"{t}/jobs"
farm.JOBS_HERE = f"{t}/here"
farm.CACHES = {**farm.CACHES, "RAEA_BUNDLE_CACHE": f"{t}/bundles-coord"}
farm.folders = {}
blob = f"{t}/blobs/named/abc/take.mp4"
os.makedirs(os.path.dirname(blob))
open(blob, "wb").write(b"x" * 100)

id = "job1"
w = f"{farm.JOBS}/{id}/work"
for d in ("footage", ".git", "out/cuts", "components"):
    os.makedirs(f"{w}/{d}", exist_ok=True)
open(f"{w}/edit.tsx", "w").write("export default 1\n")
open(f"{w}/components/a.tsx", "w").write("export const a = 2\n")
open(f"{w}/.git/HEAD", "w").write("ref\n")
open(f"{w}/out/cuts/old.mp4", "wb").write(b"y" * 50)
open(f"{w}/footage/take.words.json", "w").write("{}")
os.symlink(blob, f"{w}/footage/take.mp4")
os.symlink(f"{t}/box-cache/kits", f"{w}/kits")  # a box's link that reaches nothing on the farm
os.utime(f"{w}/edit.tsx", ns=(1_700_000_000_123_456_789, 1_700_000_000_123_456_789))
farm.BIG_FILE = 1000
open(f"{w}/big.bin", "wb").write(b"z" * 2000)

# the coordinator: the copy, the keys read there (a bundle made), handed on
at = farm.copy_here(id)
assert at == farm.here(id), at
assert os.path.isfile(f"{at}/edit.tsx") and os.path.isfile(f"{at}/components/a.tsx")
assert not os.path.exists(f"{at}/.git") and os.listdir(f"{at}/out") == [], "no .git, an empty out/"
assert os.readlink(f"{at}/footage/take.mp4") == blob, "a link stays the same link"
assert os.readlink(f"{at}/big.bin") == f"{w}/big.bin", "a big file is a link to it on the volume"
assert os.stat(f"{at}/edit.tsx").st_mtime_ns == 1_700_000_000_123_456_789, "times kept"
os.makedirs(farm.CACHES["RAEA_BUNDLE_CACHE"])
open(f"{farm.CACHES['RAEA_BUNDLE_CACHE']}/k1.js", "w").write("bundle")
# an earlier job's bundle on this warm coordinator (before this one began) and one from hours ago: neither handed on
old_js, stale_js = (f"{farm.CACHES['RAEA_BUNDLE_CACHE']}/{n}" for n in ("k0.js", "kstale.js"))
open(old_js, "w").write("an earlier job's")
open(stale_js, "w").write("hours old")
os.utime(old_js, (farm.BEGAN[id] - 60, farm.BEGAN[id] - 60))
os.utime(stale_js, (farm.BEGAN[id] - 7200, farm.BEGAN[id] - 7200))
open(f"{at}/styles.gen.ts", "w").write("gen")  # what the keys' raea wrote
assert farm.hand_on(id) is True and id in farm.folders
assert list(farm.folders[id]["bundles"]) == ["k1.js"], list(farm.folders[id]["bundles"])
assert not os.path.exists(stale_js) and os.path.exists(old_js), "an hour-old bundle is removed, a newer one kept"
print("ok only the bundles made since the job began are handed on; an hour-old one is removed")

# the coordinator's copy here, as a GPU container: gone (another container), so the run writes it out
coord = f"{t}/coord-copy"
shutil.move(f"{farm.JOBS_HERE}/{id}", coord)
farm.CACHES["RAEA_BUNDLE_CACHE"] = f"{t}/bundles-run"
local, took = farm.took_folder(id)
assert local == farm.here(id) and took == 1, (local, took)
assert open(f"{farm.CACHES['RAEA_BUNDLE_CACHE']}/k1.js").read() == "bundle"


def files(root):
    out = {}
    for b, ds, fs in os.walk(root):
        for f in fs + [d for d in ds if os.path.islink(os.path.join(b, d))]:
            p = os.path.join(b, f)
            rel = os.path.relpath(p, root)
            out[rel] = ("link", os.readlink(p)) if os.path.islink(p) else ("file", open(p, "rb").read(), os.stat(p).st_mtime_ns)
    return out


assert files(local) == files(f"{coord}/work"), "the run's copy is the coordinator's, file for file, times and all"
assert os.path.isdir(f"{local}/out") and os.path.islink(f"{local}/kits")
assert farm.links_reach(local), "the kits/ link reached nothing on the coordinator either, so it isn't asked of the run"
print("ok the run's copy is the coordinator's: same path, files, links and times; .git and out/ left; bundles taken")

# a second run on the same container takes the copy it has
assert farm.took_folder(id) == (local, 0)
print("ok a container's second run of the job uses the copy it wrote")

# a link to a take this container can't see yet: links_reach says so (the run reloads, then reads)
os.remove(blob)
assert not farm.links_reach(local)
print("ok a link that reaches nothing here says so, for the run to reload the volume")

# a job that didn't hand one on: the old way
assert farm.took_folder("nojob") == (None, None)
print("ok a job with no folder handed on: its runs go the old way")

# over FOLDER_MOST: no copy, nothing handed on
farm.FOLDER_MOST = 10
assert farm.copy_here(id) is None and not os.path.exists(farm.here(id))
why = farm.hand_on(id)
assert isinstance(why, str) and "over 0 MB" in why and "edit.tsx" in why, why
print("ok a folder over FOLDER_MOST isn't copied, its runs read it on the volume, and hand_on says why:", why)

farm.forget_folder(id)
assert id not in farm.folders and not os.path.exists(f"{farm.JOBS_HERE}/{id}")
print("ok forget_folder takes the copy and the Dict's entry away")
shutil.rmtree(t)
