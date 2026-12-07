#!/bin/bash
# zoo/check.sh: the zoo's rules (zoo/README.md), checked on zoo/zoo.tsv.
#
#   zoo/check.sh            the rules: fails on a broken one
#   zoo/check.sh --code     also lists model ids found in code (raea, and projects/unrender when it's here) that no
#                           row names, and hosted providers the code calls that no row names; --strict makes any of those a failure too
#
# Rules: every row has 9 columns, known targets and a known state; each key's rows (with its project's project/* row
# for the targets they leave) cover cloud, mac, windows and linux once each; all of a key's own rows carry the same
# reviewed value (the parity rule: a change on one target is decided on the others the same day).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tsv="$here/zoo.tsv"
code=0 strict=0
for a in "$@"; do
  case $a in --code) code=1 ;; --strict) code=1 strict=1 ;; *) echo "zoo/check.sh: unknown flag $a" >&2; exit 2 ;; esac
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

[ $code = 1 ] || exit 0

# model ids in code that no row's weights column names: Hugging Face repo ids, and folders of the perception store
listed=$(awk -F'\t' '!/^#/ && NF { print $5 " " $6 }' "$tsv")
roots=()
raea=$(cd "$here/.." && pwd)
for d in systems io runtime engine apps sdk core tools ai; do [ -d "$raea/$d" ] && roots+=("$raea/$d"); done
unrender=${UNRENDER:-$HOME/Documents/raea/raea/projects/unrender}
for d in footage tools people; do [ -d "$unrender/$d" ] && roots+=("$unrender/$d"); done
orgs='stabilityai|atauser001|mlboydaisuke|timm|black-forest-labs|diffusers|speridlabs|moonshotai|z-ai|onnx-community|Xenova|mlx-community|facebook|microsoft|google|openai|Qwen|nvidia|kyutai|istupakov|Ruicheng|unsloth|depth-anything|ByteDance|meta-llama|CPJKU|pipecat-ai|apple|pyannote'
missing=$(grep -rhoE "\"($orgs)/[A-Za-z0-9._-]+\"" --include='*.rs' --include='*.ts' --include='*.py' --include='*.sh' \
            --exclude-dir=node_modules --exclude-dir=target --exclude-dir=vendor --exclude-dir=.venv --exclude-dir=cycles-port "${roots[@]}" 2>/dev/null |
          tr -d '"' | grep -vE '^nvidia/cuda$' | sort -u | while read -r id; do grep -qF "$id" <<<"$listed" || echo "$id"; done)
# hosted models are rows too (12-06, Shane: "all models need to be in zoo and their apis"): every provider host the
# code calls needs a row whose runtime says "hosted API" and names the provider
hosted=$(awk -F'\t' '!/^#/ && NF && $4 ~ /hosted API/ { print $4 }' "$tsv")
while IFS='|' read -r host name; do
  grep -rqF "$host" --include='*.rs' --include='*.ts' --include='*.py' --include='*.sh' --exclude-dir=node_modules \
    --exclude-dir=target --exclude-dir=vendor --exclude-dir=.venv --exclude-dir=test --exclude-dir=tests "${roots[@]}" 2>/dev/null || continue
  grep -qiF "$name" <<<"$hosted" || missing="$missing${missing:+$'\n'}$host (hosted: no row names $name)"
done <<'EOF2'
api.groq.com|Groq
openrouter.ai|OpenRouter
fal.run|fal
api.replicate.com|Replicate
made.app/api|made.app
api.fish.audio|Fish
api.minimax.io|MiniMax
api.kimi.com|kimi.com
api.elevenlabs.io|ElevenLabs
generativelanguage.googleapis.com|Gemini
api.openai.com/v1/chat|OpenAI
api.anthropic.com/v1/messages|Anthropic
EOF2
if [ -n "$missing" ]; then
  echo "zoo: in code, named by no row:"
  sed 's/^/  /' <<<"$missing"
  [ $strict = 0 ] || exit 1
else
  echo "zoo: every model id in code is in the zoo"
fi
