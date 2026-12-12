#!/bin/bash
# The layers and the Polylith roles, enforced by moon (.moon/workspace.yml says each tag and what it may depend on).
# Every crate and package is a moon project, its moon.yml beside its manifest naming its layer, its role (project, base,
# brick or transport) and its visibility (public) as tags; moon reads the edges from Cargo.toml and package.json and
# refuses one that breaks a tag's rule when it builds the graph. A new crate or package needs its moon.yml (copy a
# neighbour's and set id and tags), or this fails. moon comes from `proto use` (.prototools).
set -u
cd "$(dirname "$0")/.." || exit 2
command -v moon >/dev/null || { echo "layers: moon isn't installed: install proto (https://moonrepo.dev/proto), then proto use"; exit 1; }
missing=$(git ls-files --cached --others --exclude-standard -- '*Cargo.toml' '*package.json' ':!vendor/*' ':!*/vendor/*' ':!skills/*' \
  | grep -v node_modules | grep -vxE 'Cargo.toml|package.json' | while read -r f; do [ -f "$f" ] && [ ! -f "$(dirname "$f")/moon.yml" ] && echo "  $f"; done)
[ -z "$missing" ] || { echo "layers: no moon.yml beside these, so moon can't hold them to a layer:"; echo "$missing"; exit 1; }
# moon lets a tag depend on its own tag (a base on a base), so every edge is checked here against the rules as written
graph=$(moon project-graph --json 2>&1) || { echo "$graph" | grep -v '^\s*$' | head -20; exit 1; }
echo "$graph" | python3 -c '
import json, re, sys
g = json.load(sys.stdin); rules = open(".moon/workspace.yml").read().split("tagRelationships:", 1)[1]
allowed = dict((m[1], {t.strip() for t in m[2].split(",")}) for m in re.finditer(r"^    (\w+): \[(.*)\]$", re.split(r"\n  ?\S", rules)[0], re.M))
edges = g["graph"]["edges"]; p = {int(k): (v["id"], set(v["config"].get("tags") or [])) for k, v in g["data"].items()}
tags = lambda t: ",".join(sorted(t))
bad = sorted({f"  {p[a][0]} ({tags(p[a][1])}) -> {p[b][0]} ({tags(p[b][1])})"
              for a, b, _ in edges for t in p[a][1] & allowed.keys() if not p[b][1] & allowed[t]})
bad and sys.exit("layers: these dependencies break .moon/workspace.yml tagRelationships (fix the edge, or tag the dependency):\n" + "\n".join(bad))
yml = {v["id"]: open(v["source"] + "/moon.yml").read() for v in g["data"].values()}; roles = {"project", "base", "brick", "transport"}
odd = sorted(f"  {i} ({tags(t)})" for i, t in p.values() if len(t & roles) != 1 and not (t & roles and "B045" in yml[i]) or not t & {"public", "private"})
odd and sys.exit("layers: each project needs one role tag (project, base, brick or transport; two only while its moon.yml names B045 in docs/system/broken.tsv) and public or private:\n" + "\n".join(odd))
print(f"layers: ok ({len(allowed)} rules, {len(p)} projects, {len(edges)} edges, each within its layer and role rules)")'
