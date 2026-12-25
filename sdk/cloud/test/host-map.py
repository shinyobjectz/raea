"""docs/system/map.md "How a workspace runs" says a server's limits as its code has them: python3 sdk/cloud/test/host-map.py"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HOST = ROOT / "sdk/cloud/deploy/host"
section = (ROOT / "docs/system/map.md").read_text().split("## How a workspace runs\n")[1].split("\n## ")[0]


def code(file: str, env: str) -> str:
    return re.search(rf'"{env}", "([\d.]+)"', (HOST / file).read_text())[1]


# a line of the table, and where the code has its number
LIMITS = {
    "agent VMs at once": ("agents.py", "RAEA_HOST_AGENTS"),
    "renders at once": ("jobs.py", "RAEA_HOST_AT_ONCE"),
    "library jobs at once": ("library.py", "RAEA_HOST_LIBRARY_AT_ONCE"),
    "memory left free before a VM starts": ("agents.py", "RAEA_HOST_AGENT_ROOM_GB"),
    "footage kept on its disk": ("jobs.py", "RAEA_HOST_CACHE_GB"),
    "disk always left free": ("jobs.py", "RAEA_HOST_FREE_GB"),
}
# and what its prose says
PROSE = {
    "{} idle minutes": ("agents.py", "RAEA_HOST_AGENT_IDLE_MIN"),
    "on the server {} days": ("agents.py", "RAEA_HOST_AGENT_KEEP_DAYS"),
    "over {} GB": ("jobs.py", "RAEA_HOST_CACHE_GB"),
    "farm: {} renders at once": ("jobs.py", "RAEA_HOST_AT_ONCE"),
}
wrong = []
for name, at in LIMITS.items():
    said = re.search(rf"^\| {name} \| ([\d.]+)", section, re.M)
    if not said or said[1] != code(*at):
        wrong.append(f"{name}: the map says {said and said[1]}, {at[0]} {code(*at)}")
for words, at in PROSE.items():
    if words.format(code(*at)) not in section:
        wrong.append(f"the map doesn't say {words.format(code(*at))!r} ({at[0]})")
stills = re.search(r"RAEA_CLOUD_STILLS_HERE \?\? (\d+)", (ROOT / "sdk/cloud/server/offload.ts").read_text())[1]
if f"{stills} stills or fewer" not in section:
    wrong.append(f"the map doesn't say {stills} stills or fewer (offload.ts)")
print("\n".join(f"host-map: {w}" for w in wrong) or "host-map: the map's limits are the code's")
sys.exit(bool(wrong))
