---
title: "raea init"
summary: "Add a project's starting files where they're missing: edit.tsx, cuts.ts, components/ and AGENTS.md."
order: 22
sources: ["apps/cli/src/index.ts"]
---

`raea init` writes the files a project starts from, in the current folder, and only the ones that aren't there yet:
`edit.tsx` (the composition), `cuts.ts`, `components/` and `AGENTS.md` (what an agent working here should know).
Running it again in a project that has them all says there's nothing to make. It never overwrites a file.

```sh
mkdir spring && cd spring && raea init
```

For a project inside a workspace, with its brief and folders, use [`raea project new`](project.md).

<!-- generated:begin by tools/manual-ref/cli.ts from `raea help --json`; edit only the flag descriptions -->

## Usage

```sh
raea init [--layout feature] [--code] [--farm]   (a project's files where they're missing: edit.tsx, cuts.ts, components/, AGENTS.md; AGENTS.md says how a footage edit is made and rendered here; --code: a piece made from code, with nothing to cut; --farm: rendered by raea cloud's render tool on the GPU farm; --layout feature lays a new project out by feature, as a Bevy project is: space.json, package.json, src/main.tsx and a file a feature)
```

Headless: it needs nothing running and opens no window. Takes no arguments besides its flags.

## Flags

| Flag | Takes | What it does |
| --- | --- | --- |
| `--code` | – | Write the `AGENTS.md` for a piece made from code (motion graphics, a 3D scene or a game) with no footage to cut. |
| `--farm` | – | Write an `AGENTS.md` whose render line is raea cloud's render tool on the GPU farm (a raea cloud agent VM), not raea on this machine. |
| `--layout` | `feature` | Lay a new project out by feature, as a Bevy project is: `space.json`, `package.json`, `src/main.tsx` and a file a feature. `feature` is the one layout. |

<!-- generated:end -->
