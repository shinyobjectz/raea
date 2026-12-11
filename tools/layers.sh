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
# moon builds the graph without holding its edges to tagRelationships (that waits for a task run), so every edge is
# checked here against .moon/workspace.yml's rules: a project's tag lists the tags its dependencies may carry
graph=$(moon project-graph --json 2>&1) || { echo "$graph" | grep -v '^\s*$' | head -20; exit 1; }
echo "$graph" | python3 -c '
import json, re, sys
g = json.load(sys.stdin); rules = open(".moon/workspace.yml").read().split("tagRelationships:", 1)[1]
allowed = {}
for line in rules.splitlines()[1:]:
    m = re.match(r"\s+(\w+):\s*\[(.*)\]", line)
    if not m: break
    allowed[m[1]] = {t.strip() for t in m[2].split(",") if t.strip()}
edges = len(g["graph"]["edges"])
p = {int(k): (v["id"], set(v["config"].get("tags") or [])) for k, v in g["data"].items()}
tags = lambda t: ",".join(sorted(t))
bad = sorted({f"  {p[a][0]} ({tags(p[a][1])}) -> {p[b][0]} ({tags(p[b][1])})"
              for a, b, _ in g["graph"]["edges"] for t in p[a][1] & allowed.keys() if not p[b][1] & allowed[t]})
if bad:
    print("layers: these dependencies break .moon/workspace.yml tagRelationships (fix the edge, or tag the dependency):")
    print("\n".join(bad)); sys.exit(1)
print(f"layers: ok ({len(p)} projects, {edges} edges, every one within its layer rules)")'
