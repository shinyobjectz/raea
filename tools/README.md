# tools

Build helpers shared by every crate.

- `gate.sh`: the one list of repo-wide checks, run by CI's gates job and by agents before a pull request.
- `system.sh` (`system.py`): checks `docs/system/` (map.md says what it holds): `check` runs every probe in
  `docs/system/broken.tsv` and the special-case census, `drift` compares what runs on the boxes with main, `list` prints
  the register.

- `link-jit.sh`: the linker wrapper `.cargo/config.toml` sets for `aarch64-apple-darwin`. It links normally, then
  signs the binary with `jit.entitlements`, because JavaScriptCore keeps its JIT off in a binary without the JIT
  entitlement.
- `jit.entitlements`: that entitlement.
