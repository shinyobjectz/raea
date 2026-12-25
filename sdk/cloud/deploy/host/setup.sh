#!/bin/bash
# A new Ubuntu 24.04 server with an Intel GPU made a workspace's own (farm_host.py): its agents, renders and library. As root, from the
# commit update.sh has here; run again after any change, it changes only what differs. It opens no port.
set -euo pipefail
cd "$(dirname "$0")/.."
export DEBIAN_FRONTEND=noninteractive
[ -c /dev/dri/renderD128 ] && [ "$(cat /sys/class/drm/renderD128/device/vendor)" = 0x8086 ] || { echo "no Intel render node" >&2; exit 1; }
[ -c /dev/kvm ] || { echo "no /dev/kvm: an agent has no virtual machine of its own here" >&2; exit 1; }
docker buildx version > /dev/null 2>&1 && command -v zstd ffmpeg > /dev/null && python3 -c 'import ensurepip' 2> /dev/null \
  || { apt-get -qq update; apt-get -qq install -y docker.io docker-buildx python3-venv ffmpeg zstd curl libgl1 libglib2.0-0t64 > /dev/null; }
id raea-host > /dev/null 2>&1 || useradd --system --home-dir /srv/raea/farm --shell /usr/sbin/nologin raea-host
usermod -aG docker raea-host
mkdir -p /srv/raea/farm/builds /srv/raea/models /opt/raea-host
chown raea-host: /srv/raea/farm
chown -R raea-host: /srv/raea/farm/builds
chmod 700 /srv/raea/farm
cmp -s host/ssh_way.py /opt/raea-host/host/ssh_way.py && cmp -s host/raea-ssh.service /etc/systemd/system/raea-ssh.service && same_way=1
rm -rf /opt/raea-host/host.new && cp -r host /opt/raea-host/host.new && rm -rf /opt/raea-host/host && mv /opt/raea-host/host.new /opt/raea-host/host
[ -x /opt/raea-host/venv/bin/pip ] || python3 -m venv /opt/raea-host/venv
/opt/raea-host/venv/bin/pip -q install -r host/requirements.txt
[ -f /srv/raea/models/ppocr_det.onnx ] || python3 -B host/scene_assets.py /srv/raea/models
docker build -q -t raea-host:1 -f host/Dockerfile host > /dev/null
cloudflared=758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2  # 2026.12.2
echo "$cloudflared  /usr/local/bin/cloudflared" | sha256sum -c --quiet 2> /dev/null \
  || { curl -fsSL -o /usr/local/bin/cloudflared.new https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-linux-amd64
       echo "$cloudflared  /usr/local/bin/cloudflared.new" | sha256sum -c --quiet
       chmod 755 /usr/local/bin/cloudflared.new; mv -f /usr/local/bin/cloudflared.new /usr/local/bin/cloudflared; }
# an agent's virtual machine (agents.py): Kata Containers, a kernel of its own for each
kata=4.5.0 kata_sha=f4159b24c3057f8426f4054cec3cd3721aa6b050b0ca836a3f2e3bf64f213dcf
grep -qs "^$kata" /opt/kata/VERSION || {
  curl -fsSL -o /srv/raea/kata.tar.zst https://github.com/kata-containers/kata-containers/releases/download/$kata/kata-go-static-$kata-amd64.tar.zst
  echo "$kata_sha  /srv/raea/kata.tar.zst" | sha256sum -c --quiet
  rm -rf /opt/kata; tar --zstd -xf /srv/raea/kata.tar.zst -C /; rm -f /srv/raea/kata.tar.zst; }
ln -sf /opt/kata/bin/containerd-shim-kata-v2 /usr/local/bin/containerd-shim-kata-v2
printf 'vhost_vsock\nvhost_net\n' > /etc/modules-load.d/raea-kata.conf
modprobe -a vhost_vsock vhost_net
# a machine has this much of its own beside what agents.py gives it (--memory)
sed -i 's/^default_memory = .*/default_memory = 1024/' /opt/kata/share/defaults/kata-containers/configuration-qemu.toml
# jobs reach the web (fonts by name) but not each other
docker network inspect raea-jobs > /dev/null 2>&1 || docker network create -o com.docker.network.bridge.enable_icc=false raea-jobs > /dev/null
[ -s /etc/raea-host.env ] || (umask 077; echo "RAEA_CLOUD_TOKEN=$(openssl rand -hex 32)" > /etc/raea-host.env)
cp host/raea-*.service host/raea-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q raea-host raea-ssh
systemctl enable -q --now raea-update.timer
systemctl restart raea-host
# this may be running over it (ssh.sh): begun again only if it changed, and once this is done
[ -n "${same_way:-}" ] && systemctl start raea-ssh || systemd-run -q --collect --on-active=3 systemctl restart raea-ssh
echo "raea host: set up"
