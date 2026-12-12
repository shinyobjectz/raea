---
title: "raea scene"
summary: "Write a composition's 3D out as data other tools build: each part placed with its shape, material or light, and the camera."
order: 117
sources: ["apps/engines/src/interchange/export.rs", "apps/engines/src/round.rs"]
---

`raea scene export` writes a composition's 3D at a frame, or on every frame of a span, as `DIR/scene.json`: every
part placed in the world (y up, metres, a quaternion x y z w) with its shape, material or light, and the camera. Each
mesh that isn't a primitive is written to `DIR/meshes/` and each model's file to `DIR/models/`, so Blender and Godot
each build the scene with their own parts (`raea blender open`, `raea godot export`).

The scene's checks (what each part rests on, floating, sunk and clipping parts, the stage checks a render runs, each
part's planned detail and the light across cuts) are [raea check](check.md)'s scene source: `raea check EDIT.tsx` on
a 3D composition, and `raea check EDIT.tsx --world` for the scene as facts.

```sh
raea scene export room.tsx -o out/room                       # frame 0
raea scene export walk.tsx -o out/walk --at 0-120             # each part's placement on every frame, for keyframes
```

<!-- generated:begin by tools/manual-ref/cli.ts from `raea help --json`; edit only the flag descriptions -->

## Usage

```sh
raea scene export EDIT.tsx -o DIR [--composition ID] [--frame N | --at A-B]   (the composition's 3D as data other tools build: DIR/scene.json, each part placed (y up, metres) with its shape, material or light, and the camera; meshes/ and models/ beside it)
```

Headless: it needs nothing running and opens no window. Takes up to 3 arguments besides its flags.

## Flags

| Flag | Takes | What it does |
| --- | --- | --- |
| `--at` | `A-B` | `export`: each part's placement and the camera's field of view on every frame from A to B, for keyframes in Blender or Godot. |
| `--composition` | `ID` | Which composition to write out. |
| `--frame` | `N` | The frame to write out (0 by default). |
| `-o` | `DIR` | `export`: the folder scene.json is written to, with meshes/ and models/ beside it. |

<!-- generated:end -->

## See also

- [raea check](check.md) holds a 3D composition's scene to its rules.
- [3D](../../guides/3d.md) covers building and checking a scene.
