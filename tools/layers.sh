#!/bin/bash
# The layers and Polylith roles of .moon/workspace.yml. Each crate and package has a moon.yml beside its manifest (copy a
# neighbour's, set id and tags) naming its layer, role and visibility; moon reads the edges from the manifests and refuses
# a break of a tag's rule. It can't read a platform-specific Cargo dependency, so that edge goes in the crate's moon.yml
# dependsOn, and this fails a Cargo path dependency moon's graph misses, and a raea or @raea/<name> library with no exports.
set -u; cd "$(dirname "$0")/.." || exit 2
command -v moon >/dev/null || { echo "layers: moon isn't installed: install proto (https://moonrepo.dev/proto), then proto use"; exit 1; }
missing=$(git ls-files --cached --others --exclude-standard -- '*Cargo.toml' '*package.json' ':!vendor/*' ':!*/vendor/*' ':!skills/*' \
  | grep -v node_modules | grep -vxE 'Cargo.toml|package.json' | while read -r f; do [ -f "$f" ] && [ ! -f "$(dirname "$f")/moon.yml" ] && echo "  $f"; done)
[ -z "$missing" ] || { echo "layers: no moon.yml beside these, so moon can't hold them to a layer:"; echo "$missing"; exit 1; }
# moon lets a tag depend on its own tag (a base on a base), so every edge is checked here against the rules as written
graph=$(moon project-graph --json 2>&1) || { echo "$graph" | grep -v '^\s*$' | head -20; exit 1; }
echo "$graph" | python3 -c '
import json, os, re, subprocess, sys
g = json.load(sys.stdin); rules = open(".moon/workspace.yml").read().split("tagRelationships:", 1)[1]
allowed = dict((m[1], {t.strip() for t in m[2].split(",")}) for m in re.finditer(r"^    (\w+): \[(.*)\]$", re.split(r"\n  ?\S", rules)[0], re.M))
edges = g["graph"]["edges"]; p = {int(k): (v["id"], set(v["config"].get("tags") or [])) for k, v in g["data"].items()}
tags = lambda t: ",".join(sorted(t)); ids = {(p[a][0], p[b][0]) for a, b, _ in edges}
dirs = {os.path.realpath(v["source"]): v["id"] for v in g["data"].values()}; src = lambda d: dirs.get(os.path.realpath(d))
cargo = json.loads(subprocess.run(["cargo", "metadata", "--no-deps", "--format-version=1", "--offline"], capture_output=True, text=True, check=True).stdout)
unseen = sorted({f"  {a} -> {b}" for k in cargo["packages"] for d in k["dependencies"] if "path" in d
                 for a, b in [(src(os.path.dirname(k["manifest_path"])), src(d["path"]))] if a and b and (a, b) not in ids})
unseen and sys.exit("layers: moon misses these Cargo edges (a platform-specific dependency: add it to the crate moon.yml dependsOn):\n" + "\n".join(unseen))
bad = sorted({f"  {p[a][0]} ({tags(p[a][1])}) -> {p[b][0]} ({tags(p[b][1])})"
              for a, b, _ in edges for t in p[a][1] & allowed.keys() if not p[b][1] & allowed[t]})
bad and sys.exit("layers: these dependencies break .moon/workspace.yml tagRelationships (fix the edge, or tag the dependency):\n" + "\n".join(bad))
grammar = re.compile(r"(%s|systems,facility),(project|base|brick|transport)(,contract|,vendor)?,(public|private)" % "|".join(k for k in allowed if k not in "project base brick transport contract vendor public")); folder = lambda s: (re.match(r"engine/(\w+)/", os.path.relpath(s)) or [None, None])[1]
odd = sorted("  %s: [%s]" % (os.path.relpath(v["source"]), ", ".join(t)) for v in g["data"].values() for t in [v["config"].get("tags") or []] if not grammar.fullmatch(",".join(t)) or folder(v["source"]) not in (None, t[0]))
odd and sys.exit("layers: tags are [layer, facility (systems only)?, role, contract|vendor?, public|private], and engine/<layer>/ names the layer:\n" + "\n".join(odd))
bare = sorted(f"  {s}/package.json: {t}" for v in g["data"].values() if set(v["config"].get("tags") or []) & {"base", "brick"} for s in [v["source"]] if os.path.isfile(s + "/package.json") for j in [json.load(open(s + "/package.json"))] if re.match(r"raea$|@raea/", j.get("name", ""))
              for t in ([f for f in j["exports"].values() if "*" not in f and not os.path.isfile(f"{s}/{f}")] if j.get("exports") else ["no exports"]))
bare and sys.exit("layers: a library declares what it exports, each a file that exists (package.json exports):\n" + "\n".join(bare))
print(f"layers: ok ({len(allowed)} rules, {len(p)} projects, {len(edges)} edges, each within its layer and role rules)")'
