#!/bin/bash
# The layers, Polylith roles and folders of .moon/workspace.yml and docs/system/map.md. Each crate and package has a
# moon.yml beside its manifest (copy a neighbour's, set id and tags: [layer, facility?, role, contract|vendor?, visibility]).
# moon reads the edges from the manifests; this holds each to the rules as written (moon lets a tag depend on its own tag),
# and fails a Cargo path dependency moon misses (a platform-specific one goes in dependsOn), a tag out of grammar, a role its folder doesn't hold or a layer: it doesn't give, and a raea or @raea/<name> library with no exports.
set -u; cd "$(dirname "$0")/.." || exit 2
command -v moon >/dev/null || { echo "layers: moon isn't installed: install proto (https://moonrepo.dev/proto), then proto use"; exit 1; }
missing=$(git ls-files --cached --others --exclude-standard -- '*Cargo.toml' '*package.json' ':!vendor/*' ':!*/vendor/*' ':!skills/*' \
  | grep -v node_modules | grep -vxE 'Cargo.toml|package.json' | while read -r f; do [ -f "$f" ] && [ ! -f "$(dirname "$f")/moon.yml" ] && echo "  $f"; done)
[ -z "$missing" ] || { echo "layers: no moon.yml beside these, so moon can't hold them to a layer:"; echo "$missing"; exit 1; }
# a crate's name says where it lives (docs/system/map.md, "Crate names"), its moon id the same; owed: not yet renamed (B126)
python3 - $(git ls-files -- '*Cargo.toml' ':!vendor/*' ':!*/vendor/*' ':!Cargo.toml') <<'PY' || exit 1
import re, sys
owed, ships, bad = "raea-light raea-render raea-render-plugins raea-render-raytrace raea-lightbench".split(), open("tools/release.sh").read() + open("tools/release-web.sh").read(), []
for f in sys.argv[1:]:
    d, t = f.rsplit("/", 1)[0], open(f).read(); top, *rest = d.split("/")
    top, *rest = rest if top == "engine" else [rest[0]] + [p for p in rest[2:] if p != rest[0]] if top == "integrations" else [top] + rest
    want = "-".join(["raea", {"systems": "sys", "apps": "app", "tools": "tool"}.get(top, top)] + rest[:len(rest) - (rest[-1:] == ["rs"])])
    name, bins = re.search(r'^\[package\][^\[]*?^name = "([^"]+)"', t, re.M | re.S)[1], re.findall(r'^\[\[bin\]\][^\[]*?^name = "([^"]+)"', t, re.M | re.S)
    ship = top == "apps" and (name in bins or re.search(r"(?<!\w)(lib)?%s\.(dylib|so|dll|js)\b|\$bin/%s\b" % (name.replace("-", "_"), name), ships))  # what the release ships
    bad += [f"  {f}: {name}, not {want}"] * (name != want and not ship and name not in owed)
    bad += [f"  {d}/moon.yml: its id isn't {name}"] * (re.search(r'^id: "?([^"\n]+)', open(d + "/moon.yml").read(), re.M)[1] != name)
bad and sys.exit('layers: a crate is named for where it lives (docs/system/map.md, "Crate names"):\n' + "\n".join(bad))
PY
graph=$(moon project-graph --json 2>&1) || { echo "$graph" | grep -v '^\s*$' | head -20; exit 1; }
echo "$graph" | python3 -c '
import json, os, re, subprocess, sys
g = json.load(sys.stdin); rules = open(".moon/workspace.yml").read().split("tagRelationships:", 1)[1]
allowed = dict((m[1], {t.strip() for t in m[2].split(",")}) for m in re.finditer(r"^    (\w+): \[(.*)\]$", re.split(r"\n  ?\S", rules)[0], re.M))
edges = g["graph"]["edges"]; p = {int(k): (v["id"], set(v["config"].get("tags") or [])) for k, v in g["data"].items()}; rel = {int(k): os.path.relpath(v["source"]) for k, v in g["data"].items()}
tags = lambda t: ",".join(sorted(t)); ids = {(p[a][0], p[b][0]) for a, b, _ in edges}
dirs = {os.path.realpath(v["source"]): v["id"] for v in g["data"].values()}; src = lambda d: dirs.get(os.path.realpath(d))
cargo = json.loads(subprocess.run(["cargo", "metadata", "--no-deps", "--format-version=1", "--offline"], capture_output=True, text=True, check=True).stdout)
unseen = sorted({f"  {a} -> {b}" for k in cargo["packages"] for d in k["dependencies"] if "path" in d
                 for a, b in [(src(os.path.dirname(k["manifest_path"])), src(d["path"]))] if a and b and (a, b) not in ids})
unseen and sys.exit("layers: moon misses these Cargo edges (a platform-specific dependency: add it to the crate moon.yml dependsOn):\n" + "\n".join(unseen))
bad = sorted({f"  {p[a][0]} ({tags(p[a][1])}) -> {p[b][0]} ({tags(p[b][1])})" for a, b, _ in edges for t in p[a][1] & allowed.keys() if not p[b][1] & allowed[t]})
bad and sys.exit("layers: these dependencies break .moon/workspace.yml tagRelationships (fix the edge, or tag the dependency):\n" + "\n".join(bad))
up = sorted(f"  {rel[a]} ({p[a][0]}) -> {rel[b]} ({p[b][0]})" for a, b, _ in edges if rel[a].startswith("engine/") and rel[b].startswith("integrations/")); up and sys.exit("layers: an engine crate depends on an integration, which sits above the engine (map.md, the folders table; B131): move what it uses into engine/, or have the integration fill a trait or registry the engine owns:\n" + "\n".join(up))
grammar = re.compile(r"(%s|systems,facility),(project|base|brick|transport)(,contract|,vendor)?,(public|private)" % "|".join(k for k in allowed if k not in "project base brick transport contract vendor public")); folder = lambda s: (re.match(r"engine/(\w+)/", os.path.relpath(s)) or [None, None])[1]
odd = sorted("  %s: [%s]" % (os.path.relpath(v["source"]), ", ".join(t)) for v in g["data"].values() for t in [v["config"].get("tags") or []] if not grammar.fullmatch(",".join(t)) or folder(v["source"]) not in (None, t[0]))
odd += sorted("  %s: a %s in %s/" % (rel[k], r, rel[k].split("/")[0]) for k, (i, t) in p.items() for r in t & {"project", "base", "brick", "transport"} if r not in {".": "project", "apps": "project base", "engine": "brick project", "sdk": "brick base project", "tools": "project", "zoo": "brick", "integrations": "project base brick transport"}.get(rel[k].split("/")[0], "").split() and not (r == "brick" and rel[k].startswith("apps/") and rel[k].count("/") >= 2 and all((rel[a] + "/").startswith("/".join(rel[k].split("/")[:2]) + "/") for a, b, _ in edges if b == k))) + sorted("  %s: layer %s for a %s" % (os.path.relpath(v["source"]), v["config"].get("layer"), r) for v in g["data"].values() for r in set(v["config"].get("tags") or []) & {"project", "base", "brick", "transport"} if v["config"].get("layer") not in (("application", "tool") if r == "project" else ("library",)))
odd and sys.exit("layers: the moon layer: is the role (a project an application or a tool, every other role a library), and tags are [layer, facility (systems only)?, role, contract|vendor?, public|private], under engine/<layer>/ that layer, and a role its folder holds (docs/system/map.md, the folders table):\n" + "\n".join(odd))
bare = sorted(f"  {s}/package.json: {t}" for v in g["data"].values() if set(v["config"].get("tags") or []) & {"base", "brick"} for s in [v["source"]] if os.path.isfile(s + "/package.json") for j in [json.load(open(s + "/package.json"))] if re.match(r"raea$|@raea/", j.get("name", ""))
              for t in ([f for f in j["exports"].values() if "*" not in f and not os.path.isfile(f"{s}/{f}")] if j.get("exports") else ["no exports"]))
bare and sys.exit("layers: a library declares what it exports, each a file that exists (package.json exports):\n" + "\n".join(bare))
print(f"layers: ok ({len(allowed)} rules, {len(p)} projects, {len(edges)} edges, each within its layer and role rules)")'
