#!/bin/bash
# Gives workspaces on this server an Android phone each: as root, deploy/phone.sh NAME..., after deploy/install.sh. Then put
# the names in RAEA_PHONES in /etc/raea/env and restart raea. Whoever runs a workspace signs its phone in to Google Play,
# in Settings. What's on the phones is in /var/lib/raea-phone, and nothing here touches it.
set -euo pipefail
export ANDROID_HOME=/opt/android DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
cd /
apt-get install -qqy --no-remove --no-install-recommends openjdk-21-jre-headless unzip weston xwayland libgl1 libegl1 \
  libx11-xcb1 libxcb-cursor0 libxcomposite1 libxcursor1 libxdamage1 libxi6 libxkbcommon0 libxrandr2 libxss1 libxtst6 \
  libnss3 libpulse0 libfontconfig1 libdbus-1-3 >/dev/null
# has URL SUM DIR: what's in an archive, once it's the one it should be
has() {
  t=$(mktemp -d)
  curl -fsSL --retry 2 "$1" -o "$t/a"
  echo "$2  $t/a" | shasum -c - >/dev/null
  mkdir -p "$3"
  case $1 in *.zip) unzip -q "$t/a" -d "$t/in" && mv "$t"/in/*/* "$3" ;; *) tar xzf "$t/a" -C "$3" --strip-components=1 ;; esac
  rm -r "${t:?}"
}
sdk=$ANDROID_HOME/cmdline-tools/latest
[ -x "$sdk/bin/sdkmanager" ] || has https://dl.google.com/android/repository/commandlinetools-linux-15859902_latest.zip \
  040d3996a65543d22ec4bf73e4c37aa37a8d4af4 "$sdk"
[ -x /opt/scrcpy/scrcpy ] || has https://github.com/Genymobile/scrcpy/releases/download/v5.0.1/scrcpy-linux-x86_64-v5.0.1.tar.gz \
  9f969d30cc574816077edecda65719c1c70b0aee1df1ba5fa00779ac07b8fd6e /opt/scrcpy
# Google's licence is for whoever runs this to read and accept, the first time
[ -s "$ANDROID_HOME/licenses/android-sdk-license" ] || "$sdk/bin/sdkmanager" --sdk_root="$ANDROID_HOME" --licenses
"$sdk/bin/sdkmanager" --sdk_root="$ANDROID_HOME" platform-tools emulator 'system-images;android-36.1;google_apis_playstore;x86_64' >/dev/null
for name in "$@"; do systemctl enable --now "raea-phone@$name"; done
