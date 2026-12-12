---
title: "raea forma"
summary: "Make hard-surface parts from a few lines of forma's language: watertight meshes with exact sizes, written as a .glb raea renders."
order: 118
sources: ["integrations/forma/crates/forma/src/lib.rs", "apps/tools/src/agent_mcp.rs"]
---

`raea forma` runs [forma](https://github.com/wrong-nebula/forma), a headless modeller for hard-surface parts, on a
script in its pipe language, and writes the parts it makes: gears, brackets, threaded bolts, enclosures, a lathed vase,
a table and its legs. Each named part is its own node in the .glb, every mesh is checked watertight, and a script
evaluates in milliseconds, so an agent can write a part, read forma's report (sizes, volume, whether it is watertight)
and change it in the same turn. Load the .glb with `<Model>` and light it in raea.

The .glb is forma's as it wrote it. Since forma 0.4.5, which raea pins, its colours are linear, as glTF reads them, and
its normals are smoothed where faces meet at under 35 degrees, so a box keeps its edges and a cylinder's side turns
round; a script's `smooth(angle=DEG)` or `flat()` changes a part's. A .glb from forma's own CLI or its MCP server is
the same file. `raea forma` is the checked way to run it: the pinned forma, strict, one node per named part, and a
forma other than the pinned one is named in its report.

forma is GPL-3.0-or-later, so raea never links it or ships it. [`raea setup forma`](setup.md) downloads forma's own
release into `~/.raea/tools/forma` and `raea forma` runs it as a program of its own. What forma makes is yours.

```sh
raea setup forma
raea forma spec                                   # the language, about 500 tokens
raea forma bracket.forma -o assets/bracket.glb    # strict: refused with forma's reason unless watertight
raea forma gears.forma --unit mm -o assets/gears.glb --draw gears.svg
```

Use it for parts that numbers define: mechanical parts, props with exact sizes, a blockout's furniture. It is the wrong
tool for anything organic (people, animals, cloth, plants), for textures, and for the scene itself, which stays TSX.
`raea skills install` adds forma's own MCP server to an agent as `forma`, for modelling a part over several turns.

<!-- generated:begin by tools/manual-ref/cli.ts from `raea help --json`; edit only the flag descriptions -->

## Usage

```sh
raea forma SCRIPT.forma -o OUT.glb|.stl|.obj|.3mf|.step [--unit m|cm|mm|um|in|ft] [--render PREVIEW.png] [--draw BLUEPRINT.svg] [--size PX] [--no-strict]   (a forma script made into OUT, each named part its own node; a mesh that isn't watertight is refused with forma's reason unless --no-strict; the .glb is forma's as written: colours linear, as glTF reads them, and curves smoothed where faces meet under 35 degrees (the script's smooth(angle=) or flat() says otherwise); a forma other than the pinned one is named in the report; --render's preview draws the last part, raea render draws them all)
raea forma spec [--topic deform|curves|uv|remesh|scene] [--gbnf]   (forma's language reference, about 500 tokens: its primitives, operations and selectors)
```

Headless: it needs nothing running and opens no window. Takes any number of arguments besides its flags.

## Flags

| Flag | Takes | What it does |
| --- | --- | --- |
| `--draw` | `BLUEPRINT.svg` | Also write a dimensioned SVG drawing of the parts. |
| `--gbnf` | – | With `spec`: print forma's GBNF grammar, for constrained decoding. |
| `--no-strict` | – | Write the mesh even when it isn't watertight. |
| `--render` | `PREVIEW.png` | Also write forma's own PNG preview (four views of the last part). |
| `--size` | `PX` | The preview's size in pixels (512 unless given). |
| `--topic` | `deform\|curves\|uv\|remesh\|scene` | With `spec`: one topic's reference. |
| `--unit` | `m\|cm\|mm\|um\|in\|ft` | The unit the script is written in (metres unless given); a .glb is always in metres. |
| `-o` | `OUT.glb\|.stl\|.obj\|.3mf\|.step` | Where to write the parts; a .glb gets one node per named part. |

<!-- generated:end -->
