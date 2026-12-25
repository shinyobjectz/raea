#!/bin/bash
# A command on a server as root, over its own tunnel: ssh.sh NUMBER [COMMAND]. HOST_SSH="deploy/host/ssh.sh NUMBER" for
# host.sh. The login key and the server's own key, both by number, are in ~/.config/raea-hosts.
set -euo pipefail
n=${1:?a server number}; shift
here=$(cd "$(dirname "$0")" && pwd) kept=~/.config/raea-hosts
exec /usr/bin/ssh -F /dev/null -o "ProxyCommand=node '$here/ssh.mjs' $n" -o IdentityAgent=none -o IdentitiesOnly=yes -i "$kept/ssh-$n" \
  -o PasswordAuthentication=no -o BatchMode=yes -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$kept/known_hosts" -o GlobalKnownHostsFile=/dev/null \
  -o ForwardAgent=no -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -o ControlMaster=auto -o ControlPersist=300 -o "ControlPath=$kept/cm-$n" "root@raea-host-$n" "$@"
