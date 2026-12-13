---
title: "raea app"
summary: "Check headless an app written as one TSX file on @raea/ui."
order: 8
sources: ["apps/cli/src/cli.rs", "apps/targets/src"]
---

`raea app check` takes an app written in React on `@raea/ui`, runs it headless through scripted steps and writes a
PNG after each one. Blitz on Bevy draws it. The app's `export const app` sets its window's size.

```sh
raea app check signin.tsx --png out/                 # 00-mount.png, a PNG after each step, tree.json
raea app check signin.tsx --script steps.json --png out/steps/
```

The check's steps find elements by `data-testid`. Read the PNGs it writes: `tree.json` gives each element's role,
label, text and box.

<!-- generated:begin by tools/manual-ref/cli.ts from `raea help --json`; edit only the flag descriptions -->

## Usage

```sh
raea app check APP.tsx [--size WxH] [--script steps.json] [--png DIR] [--settle N]   (a TSX app on @raea/ui, on Blitz on Bevy, checked headless: a PNG after the mount and each step; the app's `export const app` sets its size)
```

Headless: it needs nothing running and opens no window. Takes up to 2 arguments besides its flags.

## Flags

| Flag | Takes | What it does |
| --- | --- | --- |
| `--png` | `DIR` | Where `check` writes its PNGs and `tree.json`. |
| `--script` | `steps.json` | The steps `check` runs, when they aren't in the app's own file. |
| `--settle` | `N` | The frames `check` runs after the mount and after each step before it reads the page (12 unless said); it then waits until two frames lay out the same. |
| `--size` | `WxH` | The window's size in pixels. |

<!-- generated:end -->

## See also

- [Apps](../../guides/apps.md) walks through writing and checking an app.
