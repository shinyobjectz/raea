#!/bin/bash
# A server's way in: a tunnel it opens itself, a private address for it in Cloudflare, and its workspace's token at the
# door (door.ts). connect.sh NUMBER, by host.sh, from a Mac signed in to Cloudflare. Run again, it makes nothing
# twice and keeps the token. The token is written to ~/.config/raea-hosts/NUMBER, readable by you alone.
set -euo pipefail
cd "$(dirname "$0")"
n=${1:?a server number}
[[ $n =~ ^[0-9]{1,4}$ ]] || { echo "raea host: $n is no number: a server never goes by its workspace's name here" >&2; exit 1; }
export CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID:-$(sed -n 's/.*"account_id": "\([^"]*\)".*/\1/p' wrangler.jsonc)}
cloudflare=$(awk -F'\t' '$1 == "cloudflare" { print $3 }' ../../../../zoo/providers/providers.tsv)
wrangler() { npx --yes wrangler@4.177.0 "$@"; }
api() { printf 'header = "authorization: Bearer %s"\n' "$(wrangler auth token 2> /dev/null | tail -1)" | curl -fsS -K - "https://$cloudflare/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/$1"; }
id_of() { api "$1" | python3 -c 'import json, sys; print(next((x.get("id") or x["service_id"] for x in json.load(sys.stdin)["result"] if x["name"] == sys.argv[1]), ""))' "$name"; }
name=raea-host-$n

tunnel=$(id_of "cfd_tunnel?is_deleted=false&per_page=1000")
[ -n "$tunnel" ] || { wrangler tunnel create "$name" > /dev/null; tunnel=$(id_of "cfd_tunnel?is_deleted=false&per_page=1000"); }
api "cfd_tunnel/$tunnel/token" | python3 -c 'import json, sys; print("TUNNEL_TOKEN=" + json.load(sys.stdin)["result"])' \
  | $HOST_SSH 'umask 077; cat > /etc/raea-tunnel.env && systemctl enable -q raea-tunnel && systemctl restart raea-tunnel'
service=$(id_of "connectivity/directory/services?per_page=1000")
[ -n "$service" ] || { wrangler vpc service create "$name" --type http --tunnel-id "$tunnel" --ipv4 127.0.0.1 --http-port 8090 > /dev/null; service=$(id_of "connectivity/directory/services?per_page=1000"); }

grep -q "\"HOST_$n\"" wrangler.jsonc || python3 - "HOST_$n" "$service" <<'PY'
import sys
s = open("wrangler.jsonc").read()
last = s.index("]", s.index('"vpc_services"'))
comma = "" if s[:last].endswith("[") else ", "
open("wrangler.jsonc", "w").write(f'{s[:last]}{comma}{{ "binding": "{sys.argv[1]}", "service_id": "{sys.argv[2]}" }}{s[last:]}')
PY
kept=~/.config/raea-hosts/$n
(umask 077; mkdir -p ~/.config/raea-hosts; [ -s "$kept" ] || openssl rand -hex 32 > "$kept")
$HOST_SSH '. /etc/raea-host.env; echo "$RAEA_CLOUD_TOKEN"' \
  | python3 -c 'import json, sys; print(json.dumps({"door": open(sys.argv[1]).read().strip(), "host": sys.stdin.read().strip()}))' "$kept" \
  | wrangler secret put "SERVER_$n" -c wrangler.jsonc > /dev/null
wrangler deploy -c wrangler.jsonc > /dev/null
door=https://raea-host-door.shane-6d4.workers.dev
printf 'header = "authorization: Bearer %s"\n' "$(cat "$kept")" | curl -fsS -K - --retry 20 --retry-all-errors --retry-delay 2 "$door/v1/health" | grep -q '"host":true'
echo "raea host: server $n answers at $door. A workspace goes to it once staff say so: PUT https://api.raea.cloud/v1/admin/hosts/WORKSPACE {url, token}, the token from $kept; DELETE is the way back"
