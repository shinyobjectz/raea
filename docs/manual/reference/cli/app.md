---
title: "raea app"
summary: "Run, check headless and package a desktop app written as one TSX file on @raea/ui."
order: 8
sources: ["apps/cli/src/cli.rs", "apps/targets/src"]
---

`raea app` takes a desktop app written in React on `@raea/ui` and runs it in a window (`run`), runs it headless
through scripted steps and writes a PNG after each one (`check`), or packages it as a Mac app (`bundle`). Blitz on
Bevy draws it. The app's `export const app` sets its window's title and size.

```sh
raea app run signin.tsx
raea app check signin.tsx --png out/                 # 00-mount.png, a PNG after each step, tree.json
raea app check signin.tsx --script steps.json --png out/steps/
raea app bundle signin.tsx -o "Sign In.app"
```

The check's steps find elements by `data-testid`. Read the PNGs it writes: `tree.json` gives each element's role,
label, text and box.

<!-- generated:begin by tools/manual-ref/cli.ts from `raea help --json`; edit only the flag descriptions -->

## Usage

```sh
raea app run|check|bundle APP.tsx [--size WxH] [--script steps.json] [--png DIR] [--settle N] [-o App.app] [--identity NAME] [--notarize PROFILE]   (a TSX app on @raea/ui, on Blitz on Bevy: its window, the headless check, a Mac app; the app's `export const app` sets its title and size)
```

Headless: it needs nothing running and opens no window. Takes up to 2 arguments besides its flags.

## Flags

| Flag | Takes | What it does |
| --- | --- | --- |
| `--identity` | `NAME` | The signing identity `bundle` signs the Mac app with, in place of an ad hoc signature (`RAEA_SIGN_IDENTITY` sets it too). |
| `--notarize` | `PROFILE` | The notarytool keychain profile `bundle` notarizes the signed app with. |
| `--png` | `DIR` | Where `check` writes its PNGs and `tree.json`. |
| `--script` | `steps.json` | The steps `check` runs, when they aren't in the app's own file. |
| `--settle` | `N` | The frames `check` runs after the mount and after each step before it reads the page (12 unless said); it then waits until two frames lay out the same. |
| `--size` | `WxH` | The window's size in pixels. |
| `-o` | `App.app` | Where `bundle` writes the Mac app. |

<!-- generated:end -->

## See also

- [Apps](../../guides/apps.md) walks through writing, checking and bundling an app.
