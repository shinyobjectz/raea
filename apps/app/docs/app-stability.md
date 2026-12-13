# Stable on the Mac, Windows and Linux

Until 11-25 a change met Windows and Linux for the first time at its release, checked by hand, and every release found
new bugs there (memory, sign-in, paths, GPUs). The 31 Windows and Linux reports up to then fall into four kinds, and
each kind has its own answer here. The rule under all of it: **a system is checked the day a change lands, by one
command, on a real machine of that system, and every bug a person reports becomes a line of that command's check
before it is closed.**

| Kind of bug | Reports | What answers it |
| --- | --- | --- |
| The window (crashes at launch, lag, a press that does nothing) | #112 #124 #155 #215 #51 #178 | The window is the system's webview (docs/app-tauri.md), the same page on all three |
| The host assuming a Mac (`/usr/bin/security`, `\\?\` paths, the login page) | #216 #222 #169 #234 #221 | `everywhere.sh` on each landing; one module for what differs by system (below) |
| Slow harm over time (memory, a 40 GB log) | #239 #215 | The soak |
| The engine on another system's paths, GPUs and codecs | #28 #29 #40-#43 #64-#67 #78 #80 #182 #195 #196 | The engine's release check on real machines, at every candidate |

## One command: everywhere.sh

    tools/raea-app/everywhere.sh ENGINE [mac linux windows]        (raea-platform)

It packs the three apps from the feed's checkout and an engine release that already exists (so nothing of the engine
is built: a pack is about a minute a system), and checks each where it runs, side by side:

- **Mac**: `check.sh` here, with a real turn on Claude Code.
- **Linux**: `linux/remote-check.sh`, on the Linux box (x86_64 Ubuntu, under Xvfb).
- **Windows**: `win/remote-check.sh`, on the Windows PC: a real GPU, a folder with a space and letters outside ASCII,
  no Git on PATH, agents installed through npx.

Each check ends with the soak. It prints one line a system and exits 1 naming what failed, with the logs kept in
`dist/everywhere-FEEDSHA/`. It attaches, signs and publishes nothing.

**When it runs.** After each batch of landings on the feed's main, as L2 is for raea (it reports and never blocks),
and on a branch before its pull request is asked for. A release then runs the same checks on the same machines
(`apps.sh`), so it finds nothing new.

## The soak

`soak.mjs` walks a running app through its pages over and over (the shell's probe: `RAEA_APP_PROBE=FILE`, and
`FILE.do` for a step) and after each round adds up the memory of every process that is the app's: the shell, the host,
its box server and the webview's own. It fails on a page error, a page that never shows, a process that died, memory
that keeps growing (the last third of the rounds against the first), or logs that keep growing. `RAEA_CHECK_SOAK=ROUNDS`
turns it on in each system's check; `everywhere.sh` runs 12.

## What differs by system, in one place

Half built. The host still reaches for one system's tools in about thirty files (`security`, `osascript`, `open`,
`powershell`). Two things hold the line until they live in one module (`host/os.ts`, not built):

- `host/os-calls.test.ts` writes down how many such calls each host file has and fails when a file gains one, with its
  line. The count only goes down.
- The checks ask the running app to use what differed most: the secret store end to end (`/host/desk` op
  `secret-check`: a value written, read back and removed, as signing in writes the person's; 0.1.8 failed here on
  Windows and Linux), and the live stage (`stage-check.mjs`: the engine draws a composition on that machine's GPU and
  the page must show it moving, pause it and seek it).

## Every report becomes a check

A bug a person reports on Windows or Linux is closed by two commits: the fix, and the line in that system's
`check.sh` (or the engine's `tools/release-check.sh`) that fails without it. The checks' comments already carry
their issue numbers; a report with no line is not closed.

## The engine

The engine's archive is built and checked on all three systems at every release candidate (raea's `release.yml`,
`tools/release-check.sh`: a page and a 3D frame, the plugin catalog, the app targets, a song). What that leaves out is
real hardware: its Windows runner has no GPU. raea's `tools/release-machines.sh VERSION` runs the same check from a
candidate's archives on the Windows PC and the Linux box, with the hard pass (`RAEA_CHECK_HARD=1`): a project in a
folder with a space and letters outside ASCII, a 3D frame on that machine's GPU, an MP4, the same render forty times
with every exit read (a crash one run in 160, #65), and two renders at once (#29).

## Not covered

- A second Windows machine (Windows 10, an AMD GPU, a PC with no WebView2): one PC is one PC.
- A Linux desktop with a real GPU and Wayland: the box is a server under Xvfb.
- Sign-in end to end: the checks run signed out. The secret store, where sign-in broke, is checked; the browser's
  round trip to raea's sign-in page is not.
