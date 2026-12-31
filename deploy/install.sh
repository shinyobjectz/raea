#!/bin/bash
# Puts raea on an Ubuntu 24.04 server with an Intel chip, or a newer raea on one that has it. As root, from a copy of the
# repo: deploy/install.sh. What it's told is in /etc/raea/env; people's work is in /var/lib/raea and nothing here touches it.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
BUN=1.4.2
# either of Intel's two drivers will do, and a server has only one
driver=intel-media-va-driver
[ ! -f /usr/lib/x86_64-linux-gnu/dri/iHD_drv_video.so ] || driver=
apt-get install -qqy --no-remove bubblewrap socat ffmpeg libasound2t64 libpipewire-0.3-0 libheif-examples libheif-plugin-libde265 mesa-vulkan-drivers $driver unzip >/dev/null
id raea >/dev/null 2>&1 || useradd --system --home-dir /var/lib/raea --create-home --shell /usr/sbin/nologin raea
[ "$(/usr/local/bin/bun --version 2>/dev/null)" = "$BUN" ] || {
  t=$(mktemp -d)
  curl -fsSL "https://github.com/oven-sh/bun/releases/download/bun-v$BUN/bun-linux-x64.zip" -o "$t/bun.zip"
  unzip -qo "$t/bun.zip" -d "$t" && install -m 755 "$t/bun-linux-x64/bun" /usr/local/bin/bun
}
# the agents, each one program. They're the newest there are each time this is run
agents=/usr/local/lib/raea
mkdir -p "$agents"
(cd "$agents" && { [ -f package.json ] || echo '{}' >package.json; } && /usr/local/bin/bun add --silent @anthropic-ai/claude-code@latest @openai/codex@latest)
for a in claude codex; do
  at=$(find "$agents/node_modules" -path '*linux-x64/*' -type f -name "$a" -perm -u+x | head -1)
  ln -sf "${at:?there is no $a for this computer}" "/usr/local/bin/$a"
done
# the phones' own, which raea may knock at and nothing more
id raea-phone >/dev/null 2>&1 || useradd --system --home-dir /var/lib/raea-phone --create-home --shell /usr/sbin/nologin raea-phone
install -d -m 700 -o raea -g raea /var/lib/raea /var/lib/raea/workspaces
install -d -m 700 /etc/raea
[ -f /etc/raea/env ] || install -m 600 "$here/deploy/env.example" /etc/raea/env
# the new one is made ready beside the old, which goes on working until they change places
new=/opt/raea.new
mkdir -p "$new"
tar -C "$here" --exclude=node_modules --exclude=.git -c . | tar -C "$new" -x
(cd "$new" && /usr/local/bin/bun install --frozen-lockfile --production --silent)
# whoever copied it here, raea can read it
chmod -R a+rX "$new"
[ ! -d /opt/raea ] || mv /opt/raea "/opt/raea.$(date +%s)"
mv "$new" /opt/raea
# the last two are kept to go back to
{ ls -d /opt/raea.[0-9]* 2>/dev/null || true; } | sort -r | tail -n +3 | xargs -r rm -r
install -m 644 "$here"/deploy/*.service /etc/systemd/system/
systemctl daemon-reload
[ ! -f /etc/raea/tunnel.env ] || systemctl enable --quiet --now raea-way
systemctl enable --quiet raea
systemctl restart raea
systemctl try-restart 'raea-phone@*'
if curl -s --retry 60 --retry-all-errors --retry-delay 1 --unix-socket /run/raea/raea.sock -o /dev/null http://raea/; then
  echo "raea is up"
else
  journalctl -u raea -n 30 --no-pager
  exit 1
fi
