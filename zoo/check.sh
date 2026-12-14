#!/bin/bash
# zoo/check.sh: the zoo's rules (zoo/README.md), checked on zoo/zoo.tsv, zoo/ids.tsv and zoo/providers/providers.tsv.
#
#   zoo/check.sh            the rules, and the typed keys (gen.py) up to date: fails on a broken one
#   zoo/check.sh --code     also fails a vendor's host, its key's variable or a model id written in raea's files outside
#                           zoo/ (code names a zoo key and calls the zoo's client), and lists model ids found in code
#                           (raea, and projects/unrender when it's here) that no row names; --strict fails those too;
#                           and fails a dashboard or Worker call to a capability (capabilities.tsv) that no target answers,
#                           or a local runner outside zoo/local/
#   zoo/check.sh --prompts  the prompt registry (zoo/prompts/, gen_prompts.py): every key code names exists and is given
#                           its vars, every key is used, no key's words are in another key or in code, and the registry
#                           holds no private name (tools/public-guard.sh)
#
# Rules: every row has 9 columns, known targets and a known state; each key's rows (with its project's project/* row
# for the targets they leave) cover cloud, mac, windows and linux once each; all of a key's own rows carry the same
# reviewed value (the parity rule: a change on one target is decided on the others the same day).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tsv="$here/zoo.tsv"
code=0 strict=0
for a in "$@"; do
  case $a in
    --code) code=1 ;; --strict) code=1 strict=1 ;;
    --prompts) python3 "$here/gen.py" --check && python3 "$here/gen_prompts.py" || exit 1
               cd "$here/.." && git ls-files -z --cached --others --exclude-standard zoo/prompts | bash tools/public-guard.sh files
               exit ;;
    *) echo "zoo/check.sh: unknown flag $a" >&2; exit 2 ;;
  esac
done

awk -F'\t' '
  function expand(t,   n, i, p, out) {
    gsub(/desktop/, "mac+windows+linux", t); n = split(t, p, "+"); out = ""
    for (i = 1; i <= n; i++) { if (!(p[i] in OK)) return "?" p[i]; out = out " " p[i] }
    return out
  }
  BEGIN { OK["cloud"]; OK["mac"]; OK["windows"]; OK["linux"]
          ST["ships"]; ST["dev"]; ST["planned"]; ST["none"]; ST["found"]; ST["bench"]; bad = 0 }
  /^#/ || NF == 0 { next }
  {
    if (NF != 9) { printf "zoo: line %d (%s) has %d columns, not 9\n", NR, $1, NF; bad = 1; next }
    key = $1; t = expand($2)
    if (t ~ /\?/) { printf "zoo: line %d (%s): unknown target %s\n", NR, key, substr(t, index(t, "?") + 1); bad = 1; next }
    if (!($3 in ST)) { printf "zoo: line %d (%s): unknown state %s\n", NR, key, $3; bad = 1 }
    if ($8 != "unverified" && $8 !~ /^20[0-9][0-9]-[01][0-9]-[0-3][0-9]$/) { printf "zoo: line %d (%s): reviewed is %s, not a date or unverified\n", NR, key, $8; bad = 1 }
    if ($8 == "unverified") unv[key] = 1
    if ($9 ~ /parity owed/) owed[key] = $9
    n = split(t, ts, " ")
    split(key, kp, "/")
    for (i = 1; i <= n; i++) {
      if (kp[2] == "*") { wild[kp[1], ts[i]] = 1; continue }
      if ((key, ts[i]) in cov) { printf "zoo: %s covers %s twice (line %d)\n", key, ts[i], NR; bad = 1 }
      cov[key, ts[i]] = 1
    }
    if (kp[2] != "*") {
      keys[key] = kp[1]
      if (key in rev && rev[key] != $8) { printf "zoo: %s: reviewed %s on line %d but %s above: decide every target the same day (parity rule)\n", key, $8, NR, rev[key]; bad = 1 }
      rev[key] = $8
    }
  }
  END {
    for (k in keys) for (o in OK) if (!((k, o) in cov) && !((keys[k], o) in wild)) { printf "zoo: %s says nothing for %s: add a row (state none, with why, if it never runs there)\n", k, o; bad = 1 }
    nk = 0; for (k in keys) nk++
    nu = 0; for (k in unv) nu++
    printf "zoo: %d models, %d still unverified", nk, nu
    no = 0; for (k in owed) no++
    printf ", %d with parity owed\n", no
    for (k in owed) printf "  parity owed: %s: %s\n", k, owed[k]
    exit bad
  }
' "$tsv"
python3 "$here/gen.py" --check
# hosted models are rows too (Shane: "all models need to be in zoo and their apis"): every vendor of providers.tsv has
# a row whose runtime says "hosted API" and names it, once raea has its client (a host listed with no client is only
# watched for, below)
hosted=$(awk -F'\t' '!/^#/ && NF && $4 ~ /hosted API/ { print $4 }' "$tsv")
while IFS=$'\t' read -r vendor name _ _ client; do
  case $client in none*) continue ;; esac
  grep -qiF "$name" <<<"$hosted" || { echo "zoo: providers.tsv's $vendor: no zoo.tsv row's runtime is a hosted API naming $name"; exit 1; }
done < <(grep -v '^#' "$here/providers/providers.tsv" | grep .)

[ $code = 1 ] || exit 0
raea=$(cd "$here/.." && pwd)
orgs='stabilityai|atauser001|mlboydaisuke|timm|black-forest-labs|diffusers|speridlabs|moonshotai|z-ai|onnx-community|Xenova|mlx-community|facebook|microsoft|google|openai|Qwen|nvidia|kyutai|istupakov|Ruicheng|unsloth|depth-anything|ByteDance|meta-llama|CPJKU|pipecat-ai|apple|pyannote|fal-ai|tripo3d|meshy|anthropic|fofr|KevinAHM|McGill-NLP|Systran'

# a local runner (a setup.py on zoo/local/local_setup.py) lives only in zoo/local/<name>/, where raea_io_assets::runner finds it
stray=$(git -C "$raea" grep -l '^from local_setup import' -- . ':!zoo/local/*' || true)
[ -z "$stray" ] || { echo "zoo: a local runner outside zoo/local/ (move its folder there):"; sed 's/^/  /' <<<"$stray"; exit 1; }
# Outside zoo/, nothing names a vendor's host, the variable its key is read from, or a model id: code calls the zoo's
# client (zoo/providers) and names a model by its zoo key (ids.rs, ids.ts, python/zoo_ids.py); a Hugging Face model is
# caught by its id or by its cache folder's name (models--ORG--NAME). Read in raea's own files
# (git ls-files); prose (Markdown, the specs, the broken register) says these to people and isn't read. code.allow names
# the few files that must, each with why.
skip=(':!zoo' ':!*.md' ':!*.feature' ':!docs/system/*.tsv')
while IFS=$'\t' read -r path why; do skip+=(":!$path"); done < <(grep -v '^#' "$here/code.allow" | grep .)
# one pass over the files (a pattern each for hosts, key variables and model ids)
hosts=() envs=()
while IFS=$'\t' read -r vendor name host env client; do
  IFS='|' read -ra hs <<<"$host"; hosts+=("${hs[@]}")
  [ "$env" = - ] || envs+=("$env")
done < <(grep -v '^#' "$here/providers/providers.tsv" | grep .)
alt() { local IFS='|'; sed 's/[.+]/\\&/g' <<<"$*"; }
ids=$(awk -F'\t' '!/^#/ && NF { print $4 }' "$here/ids.tsv" | paste -sd' ' -)
outside=$(git -C "$raea" grep -n -I -E -e "($(alt "${hosts[@]}"))([/\"'\`:?]|$)" -e "(^|[^A-Za-z0-9_])($(alt "${envs[@]}"))([^A-Za-z0-9_]|$)" \
  -e "[\"'\`]([a-z]+:)?($(alt $ids))([^A-Za-z0-9._-]|$)" -e "[\"'\`]([a-z]+:)?($orgs)/[A-Za-z0-9._-]+" -e "models--($orgs)--[A-Za-z0-9._-]+" -- . "${skip[@]}") || [ $? = 1 ] || { echo "zoo: git grep failed"; exit 1; }
outside=$(grep -v -e '"nvidia/cuda"' <<<"$outside" | grep . || true)
if [ -n "$outside" ]; then
  echo "zoo: outside zoo/, a vendor's host, key variable or model id (call zoo/providers' client, name the zoo key):"
  sed 's/^/  /' <<<"$outside"
  exit 1
fi
echo "zoo: nothing outside zoo/ names a vendor's host, key variable or model id"

# a call to a capability with no route (routes.json: no target where one of its keys ships) fails: the dashboard (and the
# app that bundles it) and the Workers' code in raea (sdk/cloud) may only ask for what some target answers
unrouted=$(python3 -c 'import json,sys; [print(c) for r in json.load(open(sys.argv[1])).values() if not r["targets"] for c in r["calls"]]' "$here/routes.json")
if [ -n "$unrouted" ]; then
  pat=$(sed -e 's/[.+]/\\&/g' -e 's/:[a-z]*/[^\/]+/g' <<<"$unrouted" | paste -sd'|' -) # :name is one segment
  calls=$(git -C "$raea" grep -n -I -E "[\"'\`]($pat)([?/\"'\`]|$)" -- apps/dashboard apps/app sdk/cloud) || [ $? = 1 ] || { echo "zoo: git grep failed"; exit 1; }
  if [ -n "$calls" ]; then
    echo "zoo: a call to a capability no target answers (zoo/capabilities.tsv: give it a key that ships, or drop the call):"
    sed 's/^/  /' <<<"$calls"
    exit 1
  fi
fi
echo "zoo: every capability called has a route"

# model ids in code that no row's weights column names: Hugging Face repo ids, and folders of the perception store
listed=$(awk -F'\t' '!/^#/ && NF { print $5 " " $6 }' "$tsv")
roots=()
for d in engine apps sdk tools; do [ -d "$raea/$d" ] && roots+=("$raea/$d"); done
unrender=${UNRENDER:-$HOME/Documents/raea/raea/projects/unrender}
for d in footage tools people; do [ -d "$unrender/$d" ] && roots+=("$unrender/$d"); done
missing=$(grep -rhoE "\"($orgs)/[A-Za-z0-9._-]+\"" --include='*.rs' --include='*.ts' --include='*.py' --include='*.sh' \
            --exclude-dir=node_modules --exclude-dir=target --exclude-dir=vendor --exclude-dir=.venv "${roots[@]}" 2>/dev/null |
          tr -d '"' | grep -vE '^nvidia/cuda$' | sort -u | while read -r id; do grep -qF "$id" <<<"$listed" || echo "$id"; done || true)
if [ -n "$missing" ]; then
  echo "zoo: in code, named by no row:"
  sed 's/^/  /' <<<"$missing"
  [ $strict = 0 ] || exit 1
else
  echo "zoo: every model id in code is in the zoo"
fi
