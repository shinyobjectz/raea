#!/bin/bash
# The layers, enforced by moon (.moon/workspace.yml: each layer's tag and what it may depend on). Every crate and package
# is a moon project, its moon.yml beside its manifest naming its layer as a tag; moon reads the edges from Cargo.toml
# and package.json and refuses one that breaks a layer when it builds the graph. A new crate or package needs its
# moon.yml (copy a neighbour's and set id and tags), or this fails. moon comes from `proto use` (.prototools).
set -u
cd "$(dirname "$0")/.." || exit 2
command -v moon >/dev/null || { echo "layers: moon isn't installed: install proto (https://moonrepo.dev/proto), then proto use"; exit 1; }
missing=$(git ls-files --cached --others --exclude-standard -- '*Cargo.toml' '*package.json' ':!vendor/*' ':!*/vendor/*' ':!skills/*' \
  | grep -v node_modules | grep -vxE 'Cargo.toml|package.json' | while read -r f; do [ -f "$f" ] && [ ! -f "$(dirname "$f")/moon.yml" ] && echo "  $f"; done)
[ -z "$missing" ] || { echo "layers: no moon.yml beside these, so moon can't hold them to a layer:"; echo "$missing"; exit 1; }
out=$(moon query projects 2>&1) || { echo "$out" | grep -v '^\s*$' | head -20; exit 1; }
echo "layers: ok ($(echo "$out" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["projects"]))') projects, every edge within its layer's rules)"
