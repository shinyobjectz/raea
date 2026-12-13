# tools

Build helpers shared by every crate.

- `check` (`check.py`): the repo's one check. Every gate is a moon task of the root project, kept once in
  `.moon/tasks/check.yml`; `tools/check` runs the gates a change touches (`--all` every gate, `--json` for machines)
  and prints each finding as `raea check` does. CI's gates job and agents before a pull request run it.
- `system.sh` (`system.py`): checks `docs/system/` (map.md says what it holds): `check` runs every probe in
  `docs/system/broken.tsv` and the special-case census, `drift` compares what every service says it runs with main,
  `list` prints the register.

- `link-jit.sh`: the linker wrapper `.cargo/config.toml` sets for `aarch64-apple-darwin`. It links normally, then
  signs the binary with `jit.entitlements`, the JIT entitlement V8 needs under the hardened runtime.
- `jit.entitlements`: that entitlement.
