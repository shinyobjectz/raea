#!/bin/bash
# This machine's login for raea's own Modal workspace, beside any others it has and without changing their defaults
# (docs/cloud-render.feature CR19).
#
#   sdk/cloud/deploy/login.sh          a Modal profile, if missing: a browser page asks you to approve; pick the raea
#                                      workspace there
#   sdk/cloud/deploy/login.sh check    what this machine reaches, changing nothing
#
# RAEA_MODAL_WORKSPACE (raea) names it.
set -euo pipefail
WS=${RAEA_MODAL_WORKSPACE:-raea}

profile_ws() {
  modal profile list --json 2>/dev/null | python3 -c 'import json, sys; print(next((x["workspace"] for x in json.load(sys.stdin) if x["name"] == sys.argv[1]), ""))' "$WS"
}
# a profile named raea whose token reaches another workspace would send raea's deploys there: it goes
drop_profile() {
  python3 - "$HOME/.modal.toml" "$WS" <<'EOF'
import re, sys
path, name = sys.argv[1], sys.argv[2]
text = open(path).read()
open(path, "w").write(re.sub(r"(?ms)^\[" + re.escape(name) + r"\]\n.*?(?=^\[|\Z)", "", text))
EOF
}

check() {
  local w
  w=$(profile_ws)
  if [ "$w" = "$WS" ]; then echo "modal: profile $WS reaches workspace $WS"; else echo "modal: no profile for workspace $WS"; fi
}

if [ "${1:-}" = check ]; then
  check
  exit 0
fi

if [ "$(profile_ws)" != "$WS" ]; then
  echo "modal: approve in the browser page that opens, with the $WS workspace picked"
  modal token new --profile "$WS" --no-activate
  w=$(profile_ws)
  if [ "$w" != "$WS" ]; then
    drop_profile
    echo "modal: that approval was for workspace ${w:-unknown}, not $WS, so the profile was removed; run again and pick $WS"
    exit 1
  fi
fi

check
