# unity-rs (vendored)

Upstream: https://github.com/seiunx-dev/unity-rs (MIT, LICENSE here and in crates/unity-rs-core), version 0.6.1,
revision b3e509e (2026-10-14). raea-decompose reads Unity builds through its core crate.

Kept: `crates/unity-rs-core` (its sources, licence and notices) and `tools/monoschema` (the schema generator
`integrations/decompose/tools/unity-schema.sh` builds). Left out: the command line, Node and Python crates, the
workspace files, docs, CI, the Python tools and every test fixture (pictures, sounds and game files never enter raea),
and the generated THIRD_PARTY_LICENSES.txt: the crates unity-rs-core links are in raea's Cargo.lock, under each one's
licence (NOTICE). Its manifest states its fields itself (no upstream workspace) and its dev-dependencies are gone, so
its tests don't build here; it is excluded from raea's workspace and never tested by raea's CI.

Patches, each a limit raised or a refusal turned into a skip, so a large shipped game reads whole:
- `src/animator_controller.rs` `read_state_machine_behaviour_tail`: skip non-empty state-machine-behaviour
  collections by element size (16, 4, PPtr) instead of refusing the controller. One refused controller failed the
  whole collection's animation graph (a Unity 6000.3 build).
- `src/export.rs` `ExportOptions::default`: `maximum_objects` 16,000,000 (from 1,000,000): a Unity 6 build had 5.9
  million objects, and its sprites and sounds didn't export.
- `src/extraction.rs` and `src/loader.rs`: `maximum_single_entry_bytes` 2 GiB (from 512 MiB): a bundle entry
  expanded to 788 MB, and its 3D and sounds didn't read.
- `src/loader.rs`: `maximum_object_name_assignments` 16,000,000 (from 1,000,000) and `maximum_total_object_name_bytes`
  1 GiB (from 256 MiB): a build had more than a million named objects.
- `Cargo.toml`: `zip` 9 (from 8.6), the version the rest of raea links, so Cargo.lock holds one.
- `src/renderer.rs` `read_sprite_renderer`: a SpriteRenderer's Renderer fields read as a MeshRenderer's are, so a
  2D scene sees the material a sprite is drawn with (a Shader Graph that draws its own texture over a plain square).
