# decompose: a shipped game taken apart into a kit

A game's own models, art, sounds and data, read from the build a store ships (never the editor, never by running the
game), as a kit an ad or a scene is built from. The spec is `specs/decompose.feature`.

- `crates/decompose` (`raea-decompose`): one crate, one binary. `kit` is the engine-neutral kit (entities classified
  as characters, skins, effects, upgrades...; glb models; the game's scenes rebuilt as it draws them, `kit/stage.rs`;
  the game's data tables); `unity`, `godot` and `unreal` read each engine's build into it (`unity/scene2d/` and
  `godot/canvas.rs` read 2D scenes, sprites and UI); `unpack` finds the engine in an .apk, .xapk, .apkm, a .pck, a Paks folder or a Data
  folder.

      raea-decompose INPUT -o KIT_DIR [--name NAME] [--only TEXT] [--limit N] [--aes KEY] [--usmap FILE] [--mono-schema FILE]
      raea-decompose export UNITY_DIR OUT [--class N]... [--wav]
      raea-decompose --schema     the kit.json schema it writes (raea-game-kit remakes an older kit)

- `tools/game-fetch.sh` (`raea-game-fetch` in an agent VM): a game's Android build from Google Play through apkeep and an
  anonymous session from Aurora's token dispenser. Nothing fetched is ever installed or run.
- `tools/game-kit.sh` (`raea-game-kit` in an agent VM): fetch, decompose, and the 2D art, sounds and icon beside the 3D kit,
  with a SUMMARY.md of what is in it. A fetched game's kit is made once per box and linked into each project.
- `tools/unity-schema.sh`: script field layouts for a Unity release build (its TypeTrees stripped), from the game's
  own assemblies through Cpp2IL and monoschema (`RAEA_UNITY_SCHEMA` runs it). Not on a server.
- `tools/ue-export`: CUE4Parse in .NET, run as its own process, for Unreal's Paks (`RAEA_UE_EXPORT`,
  `RAEA_UE_MAPPINGS`; `natives.sh` builds its ACL library). Not on a server.
- `vendor/unity-rs`: the Unity reader, vendored with raea's patches (`VENDOR.md`).

The agent image (`sdk/cloud/deploy/host/agent/Dockerfile`) builds raea-decompose from this folder and installs the two
scripts and apkeep. GPL tools (AssetRipper, FModel) stay outside: nothing here links them.

For an agent in raea cloud: `raea-game-kit <package id or Play link>` makes `kits/NAME`; read its SUMMARY.md first, then
kit.json for the entities and their kinds and the scenes by role. A scene is `scenes/ID.glb` (the game's hierarchy,
clips, and each sprite a quad in the game's draw order) with `scenes/ID.json` (camera, bounds, marked points, every
node by path with its place): stage it with `<Model src animation hide nodes>` under the game's camera, as
skills/raea/games.md shows. A `.glb` in a kit may name a texture beside it: run it through convert.py
where it sits before `raea check` (skills/raea/3d/sources.md).
