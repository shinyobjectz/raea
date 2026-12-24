#!/bin/bash
# A new Ubuntu 24.04 server with an Intel GPU made a workspace's own render server (farm_host.py). As root, from the
# folder host.sh sent; run again after any change, it changes only what differs. It opens no port.
set -euo pipefail
cd "$(dirname "$0")/.."
export DEBIAN_FRONTEND=noninteractive
[ -c /dev/dri/renderD128 ] && [ "$(cat /sys/class/drm/renderD128/device/vendor)" = 0x8086 ] || { echo "no Intel render node" >&2; exit 1; }
docker buildx version > /dev/null 2>&1 && command -v zstd ffmpeg > /dev/null && python3 -c 'import ensurepip' 2> /dev/null \
  || { apt-get -qq update; apt-get -qq install -y docker.io docker-buildx python3-venv ffmpeg zstd curl libgl1 libglib2.0-0t64 > /dev/null; }
id raea-host > /dev/null 2>&1 || useradd --system --home-dir /srv/raea/farm --shell /usr/sbin/nologin raea-host
usermod -aG docker raea-host
mkdir -p /srv/raea/farm/builds /srv/raea/models /opt/raea-host
chown raea-host: /srv/raea/farm /srv/raea/farm/builds
chmod 700 /srv/raea/farm
cp -r host modal /opt/raea-host/
[ -x /opt/raea-host/venv/bin/pip ] || python3 -m venv /opt/raea-host/venv
/opt/raea-host/venv/bin/pip -q install -r host/requirements.txt
[ -f /srv/raea/models/ppocr_det.onnx ] || python3 -B modal/scene_assets.py /srv/raea/models
docker build -q -t raea-host:1 -f host/Dockerfile host > /dev/null
cloudflared=758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2  # 2026.12.2
echo "$cloudflared  /usr/local/bin/cloudflared" | sha256sum -c --quiet 2> /dev/null \
  || { curl -fsSL -o /usr/local/bin/cloudflared.new https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64
       echo "$cloudflared  /usr/local/bin/cloudflared.new" | sha256sum -c --quiet
       chmod 755 /usr/local/bin/cloudflared.new; mv -f /usr/local/bin/cloudflared.new /usr/local/bin/cloudflared; }
# jobs reach the web (fonts by name) but not each other
docker network inspect raea-jobs > /dev/null 2>&1 || docker network create -o com.docker.network.bridge.enable_icc=false raea-jobs > /dev/null
[ -s /etc/raea-host.env ] || (umask 077; echo "RAEA_CLOUD_TOKEN=$(openssl rand -hex 32)" > /etc/raea-host.env)
cp host/raea-host.service host/raea-tunnel.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q raea-host
systemctl restart raea-host
echo "raea host: set up"
