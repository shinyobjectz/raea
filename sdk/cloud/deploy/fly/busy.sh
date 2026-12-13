# Whether a box is working, asked before anything restarts its Machine (deploy/roll.sh, deploy/fly/box.sh): sourced.
#   box_busy APP   why the box isn't idle now ($box_silent when it can't be asked), or nothing. A stopped Machine is idle. A started one is asked over fly ssh
#                  for its /v1/health (`running`: its agents at work; `jobs`), the processes in its work folder (a render,
#                  the footage prep) and the connections open to its server (an agent's socket, an upload). A project's
#                  hold and a recent request (server/idle.ts) are not work: a waiting project's awake alarm makes both.
probe=$(base64 <<'SH' | tr -d '\n'
curl -fsS -m 10 -H "authorization: Bearer $RAEA_CLOUD_TOKEN" "http://localhost:${PORT:-8080}/v1/health" || echo '{}'
echo
# (grep -c exits 1 on a count of 0, and the probe's exit is fly ssh's)
for p in /proc/[0-9]*; do readlink "$p/cwd"; done 2> /dev/null | grep -cE '^/home/(raea|sprite)/work(/|$)' || true
# /proc/net/tcp*, local port, state 01
cat /proc/net/tcp /proc/net/tcp6 2> /dev/null | awk -v p=":$(printf %04X "${PORT:-8080}")" '$2 ~ p"$" && $4 == "01"' | wc -l
SH
)
# the probe's three lines on stdin; a health that didn't answer counts for nothing: a box with its server down moves
box_silent="it did not answer" # neither idle nor working, as far as anyone can tell
box_verdict() {
  python3 -c '
import json, sys
lines = sys.stdin.read().strip().splitlines()
try:
    h, procs, conns = json.loads(lines[0]), int(lines[1]), int(lines[2])
except Exception:
    print(sys.argv[1]); sys.exit()
n = h.get("running") or 0
why = [w for w, on in ((f"{n} agents running", n), ("jobs held", h.get("jobs")),
                       (f"{procs} processes in its work folder", procs), (f"{conns} connections open", conns)) if on]
print("; ".join(why))' "$box_silent"
}
box_busy() {
  local on
  # what its Machines are doing besides lying stopped; a list that doesn't come is never taken for idle
  on=$(fly machines list -a "$1" --json 2> /dev/null | python3 -c 'import json, sys
print(" ".join({m.get("state", "?") for m in json.load(sys.stdin)} - {"stopped", "suspended", "destroyed"}) or "-")' 2> /dev/null) || on="?"
  [ "$on" != - ] || return 0
  # (stdin from nowhere: fly ssh otherwise reads the list a caller's loop is reading)
  fly ssh console -a "$1" -C "sh -c 'echo $probe | base64 -d | sh'" < /dev/null 2> /dev/null | box_verdict
}
