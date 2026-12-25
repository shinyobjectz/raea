#!/bin/bash
# A server's way in: a tunnel it opens itself, a private address for it in Cloudflare, and its workspace's token at the
# door (door.ts). connect.sh NUMBER, by host.sh, from a Mac signed in to Cloudflare. Run again, it makes nothing
# twice. Every server's tokens come from one key (door.ts tokenOf) and its number: a new one adds no secret to keep.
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

# the key: one for every server, made with the first, kept here and at the door. What it makes is never kept
key=~/.config/raea-hosts/key
secrets() { wrangler secret list -c wrangler.jsonc; }
if [ ! -s "$key" ]; then
  at_door=$(secrets) || { echo "raea host: sign in to Cloudflare first (npx wrangler login)" >&2; exit 1; }
  [[ $at_door != *'"SERVERS_KEY"'* ]] || { echo "raea host: the door has its key and this Mac doesn't: bring $key from the Mac that made it" >&2; exit 1; }
  (umask 077; mkdir -p ~/.config/raea-hosts; openssl rand -hex 32 > "$key")
fi
token() { python3 -c 'import hashlib, hmac, sys; print(hmac.new(open(sys.argv[1]).read().strip().encode(), sys.argv[2].encode(), hashlib.sha256).hexdigest())' "$key" "$1:$n"; }
[ "${2:-}" != token ] || { token door; exit; }
[ "${2:-}" != roll ] || { python3 -c 'import hashlib, hmac, sys; print(hmac.new(open(sys.argv[1]).read().strip().encode(), b"roll", hashlib.sha256).hexdigest())' "$key"; exit; }

tunnel=$(id_of "cfd_tunnel?is_deleted=false&per_page=1000")
[ -n "$tunnel" ] || { wrangler tunnel create "$name" > /dev/null; tunnel=$(id_of "cfd_tunnel?is_deleted=false&per_page=1000"); }
api "cfd_tunnel/$tunnel/token" | python3 -c 'import json, sys; print("TUNNEL_TOKEN=" + json.load(sys.stdin)["result"])' \
  | $HOST_SSH 'umask 077; cat > /etc/raea-tunnel.env.new; cmp -s /etc/raea-tunnel.env.new /etc/raea-tunnel.env && systemctl is-active -q raea-tunnel || { mv -f /etc/raea-tunnel.env.new /etc/raea-tunnel.env; systemctl enable -q raea-tunnel; systemctl restart raea-tunnel; }; rm -f /etc/raea-tunnel.env.new'
# two private addresses at the server's end of it: itself, and its ssh (ssh_way.py)
reach() {
  local name=$1 port=$2 binding=$3 service
  service=$(id_of "connectivity/directory/services?per_page=1000")
  [ -n "$service" ] || { wrangler vpc service create "$name" --type http --tunnel-id "$tunnel" --ipv4 127.0.0.1 --http-port "$port" > /dev/null; service=$(id_of "connectivity/directory/services?per_page=1000"); }
  grep -q "\"$binding\"" wrangler.jsonc || python3 - "$binding" "$service" <<'PY'
import sys
s = open("wrangler.jsonc").read()
last = s.index("]", s.index('"vpc_services"'))
comma = "" if s[:last].endswith("[") else ", "
open("wrangler.jsonc", "w").write(f'{s[:last]}{comma}{{ "binding": "{sys.argv[1]}", "service_id": "{sys.argv[2]}" }}{s[last:]}')
PY
}
reach "$name" 8090 "HOST_$n"
reach "$name-ssh" 8094 "SSH_$n"
token host | $HOST_SSH 'umask 077; read -r t; grep -qxF "RAEA_CLOUD_TOKEN=$t" /etc/raea-host.env && exit; { grep -v "^RAEA_CLOUD_TOKEN=" /etc/raea-host.env || true; echo "RAEA_CLOUD_TOKEN=$t"; } > /etc/raea-host.env.new && mv -f /etc/raea-host.env.new /etc/raea-host.env && systemctl restart raea-host raea-ssh'
wrangler deploy -c wrangler.jsonc > /dev/null
[[ $(secrets) == *'"SERVERS_KEY"'* ]] || wrangler secret put SERVERS_KEY -c wrangler.jsonc < "$key" > /dev/null
door=https://raea-host-door.shane-6d4.workers.dev
printf 'header = "authorization: Bearer %s"\n' "$(token door)" | curl -fsS -K - --retry 20 --retry-all-errors --retry-delay 2 "$door/v1/health" | grep -q '"host":true'
# from here on it is reached through its own tunnel (ssh.sh): its key pinned as it's read over the way in there is now
kept=~/.config/raea-hosts
[ -s "$kept/ssh-$n" ] || ssh-keygen -q -t ed25519 -N "" -C "raea-host-$n" -f "$kept/ssh-$n"
$HOST_SSH 'read -r k; umask 077; mkdir -p ~/.ssh; grep -qxF "$k" ~/.ssh/authorized_keys 2> /dev/null || echo "$k" >> ~/.ssh/authorized_keys' < "$kept/ssh-$n.pub"
pin=$($HOST_SSH 'cut -d" " -f1,2 /etc/ssh/ssh_host_ed25519_key.pub')
{ grep -v "^raea-host-$n " "$kept/known_hosts" 2> /dev/null || true; echo "raea-host-$n $pin"; } > "$kept/known_hosts.new" && mv -f "$kept/known_hosts.new" "$kept/known_hosts"
for _ in 1 2 3 4 5 6; do ./ssh.sh "$n" true && break; done
./ssh.sh "$n" true
echo "raea host: ssh.sh $n reaches it as root"
# what this Mac alone holds, kept in a bucket nothing else reads: a Mac lost isn't the servers lost
for f in key "ssh-$n" "ssh-$n.pub" known_hosts; do wrangler r2 object put "raea-server-keys/raea-hosts/$f" --file "$kept/$f" --remote > /dev/null; done
echo "raea host: server $n answers at $door. A workspace goes to it once staff say so: PUT https://api.raea.cloud/v1/admin/servers/WORKSPACE {server: $n}"
