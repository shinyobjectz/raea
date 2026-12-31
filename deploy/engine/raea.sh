#!/bin/sh
# raea, as it's installed: its own Bun runs it, with its own FFmpeg where it has one.
me=$0
while [ -L "$me" ]; do
  to=$(readlink "$me")
  case $to in /*) me=$to ;; *) me=${me%/*}/$to ;; esac
done
root=$(cd "${me%/*}/../share/raea" && pwd) || exit 1
PATH="$root/bin:$PATH"
export PATH
if [ "${1:-help}" != help ] && ! command -v ffmpeg >/dev/null; then
  echo "raea needs FFmpeg. Install the package called ffmpeg, as: sudo apt install ffmpeg" >&2
  exit 1
fi
exec bun "$root/sdk/cli.mjs" "$@"
