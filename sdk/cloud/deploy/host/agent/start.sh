#!/bin/bash
# An agent's computer starting, as root in its own virtual machine: the project's home made ready, what raea it has said,
# then the image's entrypoint (image/entrypoint.sh), which goes on as raea and runs the server. The server exits when
# nothing has gone on for RAEA_CLOUD_IDLE_STOP_MIN minutes (server/idle.ts), and the machine is gone with it.
set -uo pipefail
H=/home/raea
mkdir -p "$H/work"
[ "$(stat -c %u "$H")" = 1000 ] || chown -R raea:raea "$H"
[ "$(stat -c %u "$H/work")" = 1000 ] || chown raea:raea "$H/work"
export RAEA_CLOUD_WORK=/home/raea/work
[ -s "$H/.gitconfig" ] || {
  setpriv --reuid=raea --regid=raea --init-groups env HOME=$H git config --global user.name "raea cloud"
  setpriv --reuid=raea --regid=raea --init-groups env HOME=$H git config --global user.email "agent@raea.io"
  setpriv --reuid=raea --regid=raea --init-groups env HOME=$H git config --global init.defaultBranch main
}
version=$(cat /opt/raea/VERSION)
printf '{"commit":"%s","build":"%s","dirty":false,"raea":"%s"}\n' "${version##*main.}" "${version##*main.}" "$version" > /opt/raea-cloud/BUILD.json
exec /opt/raea-cloud/image/entrypoint.sh
