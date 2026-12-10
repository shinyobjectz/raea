#!/bin/bash
# The system register (docs/system/map.md): check, census, drift, list. tools/system.py says what each does.
exec python3 "$(dirname "$0")/system.py" "$@"
