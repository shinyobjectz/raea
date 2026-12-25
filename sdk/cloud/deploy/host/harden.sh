#!/bin/bash
# A server closed to everyone but us: run on it by host.sh `harden`, over its own tunnel (ssh.sh), so the way in that
# must keep working is the one it runs over. As the provider hands a server over, root signs in with a password, their
# support key and user have root, and its desktop listens on a public address. Run again, it changes nothing twice.
# What was there before is kept in /root/raea-before.
set -euo pipefail
was=/root/raea-before
mkdir -p "$was" && chmod 700 "$was"
grep -q ' raea-host-' ~/.ssh/authorized_keys || { echo "raea host: no key of ours here yet: host.sh connect first" >&2; exit 1; }

# root by key only, and only by the keys named raea-...
[ -e "$was/authorized_keys" ] || cp -a ~/.ssh/authorized_keys "$was/authorized_keys"
ours=$(grep -E ' raea-[A-Za-z0-9._-]+$' ~/.ssh/authorized_keys)
printf '%s\n' "$ours" > ~/.ssh/authorized_keys.new
chmod 600 ~/.ssh/authorized_keys.new && mv -f ~/.ssh/authorized_keys.new ~/.ssh/authorized_keys
[ ! -s /etc/ssh/admin_authorized_keys ] || { cp -a /etc/ssh/admin_authorized_keys "$was/"; : > /etc/ssh/admin_authorized_keys; }
printf '# raea: before the provider'"'"'s own (the first line read wins)\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/00-raea.conf
sshd -t
systemctl reload ssh

# the provider's support user: no way in and no sudo. Its files stay
if getent passwd support > /dev/null; then
  [ ! -e /etc/sudoers.d/support ] || mv -f /etc/sudoers.d/support "$was/sudoers-support"
  gpasswd -d support sudo > /dev/null 2>&1 || true
  usermod -L -e 1 -s /usr/sbin/nologin support
fi

# its desktop, off
for u in xrdp xrdp-sesman; do systemctl disable -q --now "$u" 2> /dev/null || true; systemctl reset-failed "$u" 2> /dev/null || true; done

# and held to it
now=$(sshd -T)
grep -qx 'passwordauthentication no' <<< "$now" && grep -qxE 'permitrootlogin (without-password|prohibit-password)' <<< "$now" || { echo "raea host: sshd still takes a password" >&2; exit 1; }
! runuser -u support -- sudo -n true > /dev/null 2>&1 || { echo "raea host: support still has sudo" >&2; exit 1; }
open=$(ss -ltnH | awk '{ print $4 }' | grep -vE '^(127\.|\[::1\]|172\.30\.0\.1:)' | grep -vE ':22$' || true)
[ -z "$open" ] || { echo "raea host: still listening to the world: $open" >&2; exit 1; }
echo "raea host: closed to all but keys named raea-"
