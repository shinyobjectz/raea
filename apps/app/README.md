# raea feed

The raea app: the desktop app people download from [raea.io](https://raea.io), where you make video, 3D and games
with your own AI. "raea feed" is its name among developers; in public it's just raea, or the raea app. You ask in a
chat, your agent writes raea code and renders it, and what it makes lands in the project's feed, where you watch it,
scrub it, mark it up and send it back with notes. It ships with every raea release (0.1.6 is the latest).

New to the app? **[Watch the tutorial](https://media.raea.io/#goose-learns-raea)** (5:50).

## What's in it

- **The chat first, projects in a rail** (0.1.5). A chat is a session with an agent (Claude Code, Codex, Gemini CLI, Kimi
  Code or another over ACP); `/goal` keeps it going until a condition holds, and the agent's own slash commands run as
  commands (0.1.6). Onboarding installs Claude Code or Kimi Code when it isn't there, and voice sets itself up on the
  first press of the mic.
- **The feed.** What an agent posts is typed by how you take it in: watch, look, listen, play, read, test, or an
  interactive artifact, each with its own reviewing view. Notes and edits you send become the project's tasks, and
  every comment reaches the agent; each project has a Review tab (0.1.6).
- **A timeline you edit by hand** (0.1.4), CapCut-style, under films, sound and scenes.
- **Scenes** (0.1.3): a 3D scene your agent posts, walked through, commented in place and edited by hand, with every
  change written into the scene's code.
- **Index and Search** (0.1.5): folders, drives and Apple Photos searchable by what's in them, on the Mac.
- **Export, Share and Source**: one export window, review links, and a Source page for everything a project is made of.

The release notes say more: [github.com/shinyobjectz/raea/releases](https://github.com/shinyobjectz/raea/releases).

## How it runs

The app is a React page. In the product it runs in raea's own window: the page drawn by Blitz inside Bevy
(`raea-page-host`), not in a browser. Beside it runs its host, the Node side, which launches agents and relays their
sessions (ACP), reads and writes projects, renders through the `raea` command and serves media. It lives in raea's
repository at `apps/app`, and raea's release ships it with the engine. No picture or film is kept here: a build lays
the app's icons and pictures in.

| Folder | What |
|---|---|
| [`src/`](src) | The page: the shell and rail, chat, the feed and its detail views, library and search, settings, onboarding |
| [`host/`](host) | The host: agents over ACP, projects, assets, renders, billing, sign-in, and a node that serves the app on its own |
| [`blitz/`](blitz) | The build for raea's window, hot reload in it, and the harness that drives and tests it there |
| [`starters/`](starters) | The starter projects a new person can begin from |
| [`docs/`](docs) | The app's state machines, storage, libraries, avatars and Tauri shell |

`PRODUCT.md` and `DESIGN.md` are the app's product and design context; `BRIEF.md` is the brief format.

## Work on it

Vite, React 19, TypeScript and Tailwind 4, with the bun that raea's `.prototools` pins.

```sh
bun install --frozen-lockfile
bun run typecheck   # tsc -b
bun run test        # unit tests (vitest)
bun run lint
bun run node        # the host on its own
```

`bun run build` and `bun run ship` also need raea cloud's dashboard and Worker, read from a raea-platform checkout
(`RAEA_PLATFORM`).

The engine, the `raea` command, the SDK and the agent skills are this repository's other folders.
