Feature: raea desktop on the Mac and raea on the web: the feed shipped to people
  Set by Shane 10-31: "finish off the mac version and web browser versions of the app". The app is raea feed
  (apps/app, repo raea-feed); people call it raea, or "the raea app". Desktop and web are the same page and the same
  host (docs/nodes.feature): the desktop runs the host on the Mac; the web reaches a host through raea-api's relay,
  on the person's own Mac or on a raea cloud node. Pricing is raea-platform docs/pricing.md (usage, no seats, approved 10-31).

  What exists (10-31):
    - The feed: a Vite + React page and a Node host (host/server.ts). ACP agents from the registry (Kimi, Claude)
      run live; GitHub sign-in; projects as repos on the person's GitHub with media in R2 (apps/app, to 37ed223).
    - Nodes ND1-ND3b built and tested on wrangler dev, not deployed: the host alone (host/node.ts), the relay
      (NodeRelay), the web build (WebGate; gone since 11-08), renders kept in R2. apps/app has 4 commits not yet
      pushed to raea-feed.
    - ND4 cloud nodes half-built and uncommitted (apps/site/api/src/cloud.ts, container/, 0008_cloud_nodes.sql;
      apps/app host/node.ts, reach.ts, server.ts). Its end-to-end test/cloud.sh was running at the 10-29 power loss.
    - The desktop window: the feed's 12 screens on Bevy through Blitz pass against Chrome, iframes included
      (B5c, @done 10-25). There is no raea.app yet: today the feed runs as a dev server.
    - raea's CLI v0.1.0-canary.2 is published for the Mac; Linux is coming.

  Rule: Out of scope for this goal
    Scenario: Later
      Then orgs and shared nodes (ND5, needed for the Team plan), search on turbopuffer (ND7) and Linux desktop builds
        come after (iOS: AP9, Shane 11-02); nothing here may block them

  Rule: House rules
    Scenario: How the work runs
      Then the desktop is completely Bevy: the page draws through Blitz in raea's own window, never a WebView or Chrome
      And test windows stay headless and never show on Shane's screen; builds go through `lane build -- cargo … -j 6`
      And commits go to your branch with `but commit -b <branch> -m … <ids>` (only your ids); apps/app commits go to
        raea-feed; files stay under 500 lines
      And deploying raea-api or the web app to production, Stripe live mode, and anything public need Shane's go;
        wrangler dev, Stripe test mode and test accounts don't
      And cloud nodes run on Shane's Cloudflare Containers, never Fly
      And when Shane is away, questions go to the orchestrator, then a safe default noted here

  Rule: Built in steps, each with a gate

    @done
    Scenario: AP1. What's built lands
      Then ND4's cloud nodes pass test/cloud.sh on wrangler dev (a paid test user's node starts, runs a recorded turn,
        sleeps after idling, and gets its home folder back on the next start), and it's committed as ND4 progress
      And apps/app's commits are pushed to raea-feed, raea's pointer bumped, and raea-api's nodes code landed on main
      And status 10-31: test/cloud.sh passes on wrangler dev with a recorded Kimi turn inside the container (nodes.feature
        ND4's status); the other raea-api tests still pass. apps/app 712c383 pushed to raea-feed (smoke 35/35); the
        platform branch landed on main at 176e4eb3f (L1 ok): ND0-ND3b closed in rask, ND4 open until its live run (AP4)
      And status 11-05: re-run on current main with colima's Docker, test/cloud.sh fails at the container's start: the
        feed's host imports raea-api's src/library/fuse.ts (host/library/local.ts, the libraries work), and the image's
        COPY list left it out, so node exited ERR_MODULE_NOT_FOUND at start ("Container exited with unexpected exit
        code: 1"). It's in the Dockerfile and its ignore list now. In the test: the wake step's requests are bounded (a
        container that never started held one open until the run was stopped); Kimi's login step names a folder (a
        launch with none is a project's and needs a workspace now); the R2 stand-in's snapshot is read only once it's a
        whole archive (rclone writes in place, so a copy taken mid-upload was cut off); the cleanup removes the
        CloudNode containers (it matched "cloudnode", Docker's name filter is case-sensitive, and a failed rm left the
        test's exit code at 1). Both stores pass, exit 0: R2 in 36 s and STORE=binding in 40 s, each with the plan
        refusal, one node, the first request starting the container, a recorded ACP turn (137 events, 124 updates as
        recorded), Kimi's device-code login (at kimi.ai), the home saved on sleep (752K) and back on waking with the
        next save carrying it (91M), awake time counted and the container gone on delete

    @needs:AP1 @done
    Scenario: AP2. raea-api in production
      Then on Shane's go: migrations 0006-0008 applied to raea-accounts, the NodeRelay and CloudNode classes deployed,
        WEB_ORIGINS and FREE_STORAGE_GB 5 set, the GitHub OAuth app given the web flow's callback
      And test/auth.sh, node.sh and keep.sh pass against api.raea.io with a test account
      And status 10-31: deployed on Shane's go (raea-api 097e4fcf; nodes.feature's header has what and the rollback).
        Two changes on the way, both from what Shane said: no R2 token exists and wrangler's login can't mint one
        ("use wrangler"), so storage goes over the SYNC bucket binding with the Worker's own signed URLs (blobs.ts;
        Git LFS objects capped at 100 MB until a token is set, nothing else limited); and the web app signs in by
        GitHub's device code, so the OAuth app needs no callback or secret ("you should have everything you need").
        test/live.sh against api.raea.io with a made-up test account (raea-live-test@test.raea.io, a pro-test plan
        row): 1 MB and 150 MB in parts up and back with the same SHA-256; this Mac linked through the relay and a
        recorded Kimi turn through it; a posted clip kept, a video element sent to it, played whole and by range with
        the node stopped; with CLOUD=1, the cloud node on Cloudflare Containers answering 3 s from cold, the turn
        inside it, asleep with its home saved and its awake seconds counted, every node deleted after

    @needs:AP2 @done @history
    Scenario: AP3. The web app at app.raea.io
      Then the web build is served from Cloudflare at app.raea.io; signing in with GitHub lands on the person's machines
      And from the iPad, Shane signs in, picks his Mac, runs a turn with Kimi, and with the Mac asleep still plays every
        render he posted (from R2); what needs the Mac itself is hidden
      And e2e/web passes against production with a test account
      And status 11-01: Shane signed this Mac in (GitHub device code) and it's linked to the relay with "Reach from the
        web" on. Shane couldn't run the iPad part, so it ran headless as his account (a web session minted with
        tools/sign-device.sh, revoked after): apps/app e2e/web/live.spec.ts against app.raea.io. "turn": the page lands
        on the Mac, Kimi (Kimi Code CLI over ACP, his login) is added and posts a clip through the relay (25 s); the
        host keeps it in storage. "asleep": with the Mac's host stopped, the page opens the Mac's kept renders and
        plays the clip from storage (2 s, 640 wide); no projects or agents shown. The asleep view was missing (the
        page stopped at the machine list), so it was built: GET /v1/nodes/ID/media and apps/app Kept.tsx, checked
        locally by test/web.sh's new asleep case, deployed on Shane's go: raea-api d16d565c (rollback 2f744b29),
        raea-app 062c410b. Test clips left in his Ides of March feed (two "Web card" items, a Kimi agent)

    @needs:AP2 @parked
    Scenario: AP4. raea cloud nodes live
      Then a paid test account gets its cloud node on Shane's Cloudflare Containers from the web app: signs Kimi in by
        device code, runs a turn, posts a render, sleeps after ten idle minutes, and wakes with its sign-in and project
      And awake seconds are recorded per node for the bar
      And status 11-01, parked by Shane ("just use mac as a node and not worry too much about running cloud agents"):
        built and deployed on his go (raea-api 047111fb, raea-app dcb5d650): "Use a raea cloud machine" in the web app's
        machine list; an agent that logs in only from a terminal has the host run its login and the page show the code
        (apps/app host/acp/login.ts); Kimi's login at kimi.ai (--region global); Kimi Code 2.3.3 pinned in the image
        (the registry's "kimi" is kimi-cli 1.52, which signs in at kimi.com only). test/cloud.sh passes locally with a
        kimi.ai code from the container. Left: Cloudflare was still rolling the Kimi Code image out (the app showed
        380bc…), then e2e/web/cloud.spec.ts as the Pro test account with Shane entering one code. Open before cloud
        nodes go public: Kimi's terms send "your own product" to its pay-as-you-go platform, so running a person's
        Kimi Code membership on a raea-hosted machine wants Moonshot's OK; on the person's own Mac it's their own client

    @done @history
    Scenario: AP5. The desktop window matches Chrome
      Then the feed's 12 screens pass B5c against Chrome on Bevy through Blitz (the last is the iframes of the ask
        and artifact cards: a document and a JS context per frame, by B5c's plan), and the stage (watch, play) draws in the same window; games play live
      And the feed's smoke e2e (35 cases) passes driven through the headless Blitz window, not only Chrome
      And status 11-01: the window on the feed's real host and a live game in it. raea-page-host's window feature
        (--window) draws to a window of its own, and RAEA_PAGE_HOST sends the page's /host/* and new /media/* to the
        feed's host (systems/page-net host.rs, tests/page_host.rs); Blitz gets a polled EventSource and a text DOMParser
        (apps/app blitz/globals.ts). apps/app blitz/live.sh, headless, every step through the window's input
        (blitz/drive.mjs): a Kimi agent added in a project posts a clip (28 s), then posts a game that opens from its
        Posted list and plays live on the stage (game-clock 5 -> 251, playing). The stage's live engine leaves
        WinitPlugin out in the window build (a second event loop panicked). Smoke 11-01: 35/35 on the headless Blitz
        window (apps/app pnpm e2e:blitz): e2e/smoke.spec.ts unchanged on blitz/pw.mjs, a slice of @playwright/test over
        raea-page-host's MCP server, input through the window, queries and routes through the e2e build's page actions
        (blitz/e2e.ts). A scripted iframe's JS had no geometry (layout_out read the iframe's placeholder document, not
        the frame's: runtime/dom host/elements.rs now swaps it in as step does), so the artifact frame's buttons had no
        boxes. Screens 11-01: ui-parity app, 15 of 15 pass against HeadlessChrome 152 on today's raea-page-host
        (screens.tsv has 15 now: watch-tall, listen-tracks, play-picked added), lowest frame SSIM 0.9866 (artifact),
        layout 0 boxes off on every screen

    @needs:AP5
    Scenario: AP6. raea.app
      Then raea.app is one Mac app: the Bevy window, the built page and the host bundled as a single binary (no Node
        install needed), started from Finder; settings and data in ~/.raea and the Keychain
      And in the packaged app: sign in with GitHub, add Kimi and Claude from the registry, run a brief, a project's repo
        made, "Reach from the web" on; a clean Mac account needs nothing else installed
      And it's signed with a Developer ID, notarized and stapled, updates itself from raea's release channel, and ships
        beside the CLI in tools/release.sh (raea-platform docs/release.feature)
      And status 11-01: raea.app builds, signs, notarizes and staples (tools/raea-app/build.sh VERSION RELEASE.tar.gz):
        a raea release's bin/ and share/ (canary.2's), raea-page-host with its window, Node.js v24.22.0 (the official
        build, sha256 pinned; Homebrew's links Homebrew's libraries), the feed's host bundled to host.mjs and
        feed-mcp.mjs, and the Blitz page; launch.sh starts the host on a free port, then the window. Data in ~/.raea
        (media in ~/.raea/feed/media: apps/app host/paths.ts), and the host's media work runs on raea, not ffmpeg
        (host/media.ts). 0.1.0-dev.1: notarytool Accepted (bb895a56), stapled, spctl "Notarized Developer ID", 273 MB
        zipped. tools/raea-app/check.sh unzips it and starts it headless with RAEA_NO_TREE=1: signed by the Developer
        ID, the page on the bundled host, a Kimi turn posts a clip (32 s), a posted game plays live (frames 53 -> 454).
        Clean-Mac tools 11-01: tools/ensure.sh NAME prints a working git (with git-lfs), parakeet-mlx or uv, or installs
        it once, pinned and sha256-checked, into ~/.cache/raea-tools: GitHub Desktop's portable git (dugite-native
        v2.56.0-2, git-lfs 3.8.1, 150 MB), uv 0.12.24, and parakeet-mlx 0.5.2 in a venv of uv's Python with an ffmpeg
        stand-in for the one call it makes (it reads audio through ffmpeg; what raea hands it is already a 16 kHz mono
        wav). /usr/bin/git counts only when xcode-select has a developer directory (the stub opens the CLT installer).
        Asked by the feed's host (apps/app host/tools.ts, RAEA_ENSURE: raea.app's copy) and by raea cut (native.ts);
        shipped in releases (tools/release.sh) and in raea.app. 0.1.0-dev.2 (not notarized) through check.sh: the
        clip and the live game as before, then on the app's PATH (no Homebrew) git 2.56.0 + git-lfs/3.8.1 installed and
        parakeet-mlx installed and hearing "Cut to the market at midnight." exactly; raea cut on a bare PATH
        transcribes an untranscribed take. Registry agents 11-01: the app had node but no npx, so the registry's npx agents
        (Claude, Codex, Gemini CLI) couldn't start; it now carries the official build's npm with npm/npx launchers (16
        MB, no native code), and uvx agents find uvx beside ensure.sh's uv (host/acp/registry.ts). 0.1.0-dev.3 (not
        notarized) through tools/raea-app/account.sh with RAEA_CHECK_NO_SIGNIN=1: Claude added from the registry
        ("ACP · @agentclientprotocol/claude-agent-acp") answers "PELICAN" in 30 s. New projects' ids were p-new-1.. from
        a counter each page load restarted, so the first project after a restart found the last run's repo in
        ~/films/feed/p-new-1; they carry a time now (src/store.tsx). account.sh's sign-in steps (GitHub, the repo, the
        Director's first round, Reach answered through api.raea.io) wait for a person to enter the device code: not run
        yet. Self-update 11-02 (apps/app d81ec62, host/update.ts): the app's channel is Info.plist's RaeaUpdateURL (the
        public repo's latest release's raea-app.json, which build.sh now writes per build: version, zip, sha256); the
        host checks it at start and every six hours, downloads a newer zip with macOS's curl (fetch's undici asserted
        and took the host down on a server closing mid-download), checks its sha256, unzips it into ~/.raea/update and
        checks it with codesign against raea's Developer ID team (BJJZ79J5NL) and io.raea.app; launch.sh checks it once
        more and swaps it in when the window closes (Restart to update in Settings -> General, or the next quit),
        keeping the old one as update/previous. tools/raea-app/update.sh, 0.1.0-dev.4 -> dev.5 (not notarized) on a
        local channel, headless: a wrong sha256 refused, the same build re-signed ad hoc refused ("code failed to
        satisfy specified code requirement"), then dev.5 ready, Restart to update, the same path is dev.5 started
        again ("Up to date"), signed by raea, dev.4 kept, 91 s. One binary, closed 11-05 (the integrator session's
        decision, pending Shane's word): the window is raea.app's own process (Contents/MacOS/raea-window, exec'd by
        launch.sh), and the feed's host is Node + JS beside it in Resources, not compiled into it. The Node runtime ships
        inside the bundle: 0.1.0-ob.16 carries Node v24.22.0 (pinned and sha256-checked by build.sh), signed by
        BJJZ79J5NL with the hardened runtime; the bundle passes codesign --verify --deep --strict, and spctl says
        "accepted, source=Notarized Developer ID"; launch.sh's PATH is the bundle's raea/bin and node/bin, then /usr/bin,
        /bin, /usr/sbin and /sbin, so no system node is used. AP8's clean-account run must show this on a Mac with no node
        on PATH, or this reopens. Open: GitHub sign-in and "Reach from the web" not yet run in the packaged app;
        tools/release.sh shipping the app and its raea-app.json (public: Shane's go); Finder on screen (only Shane can look)

    @needs:AP6
    Scenario: AP6w. The Windows app, experimental
      Given a raea release's Windows zip (its raea-page-host.exe built with --features window)
      When tools/raea-app/win/build.sh VERSION RELEASE.zip assembles it on the Mac: the release's raea\, Node for win-x64,
        the feed's bundled host and page, the natives for win32-x64 (natives.sh NATIVES_OS=win32), and raea.cmd, which
        starts launch.ps1 hidden
      Then on Windows, raea.cmd opens raea's window on the feed, and RAEA_APP_HEADLESS=1 mounts the page over MCP
      And its installer (win/installer.sh) asks where it goes: %LOCALAPPDATA%\Programs\raea unless the person picks
        another folder, an update defaulting to the folder the last one went to; the folder must be new, empty or
        raea's own, and writable without an administrator (checked on the page and for `setup.exe /S /D=DIR`), and the
        uninstaller removes only what was installed, then the folder if that empties it (#178, 11-18)
      And it says what it lacks: unsigned (SmartScreen warns until it's Authenticode-signed), no self-update (AP6u: it
        finds a newer build and offers it to download), no folder chooser, no fence, uv from PATH for the ACP
        registry's uvx agents (a local model's setup fetches raea's own: io/assets/src/setup.rs), Git it fetches
      # status 11-08: builds (0.1.0-canary.4-rc2's zip: 369 MB, no Mach-O or ELF inside), and on a hosted Windows runner
      #   (windows.yml probe, app=app-win-exp-1, run 42548020463) win/check.sh mounts the page headless: 109 nodes, the
      #   bundled host answering, nothing Uncaught; its frame_png shows the feed (sidebar, projects, inbox cards). Open:
      #   the cards' videos draw black there (software Vulkan, or the media not reached); the window on a real screen
      #   (cuda-box, offline since 11-01); Intl: the portable JS engine of then had none, so win/intl.js, a small en-US
      #   one, goes before the page until the engine's prelude has one. --css splits as PATH does since 121cdc7a0

    @needs:AP6
    Scenario: AP6u. A newer raea says so, once, with one step to take
      Given the desktop app on any of its three systems, and a newer full release (raea.io/download skips release
        candidates once one is out)
      Then the host checks at start and every six hours (apps/app host/update.ts; RAEA_UPDATE=0 turns it off): the Mac
        downloads raea-app.json's build, checks its sha256 and signature and holds it ready (AP6); Windows and Linux read
        raea.io/download/<os>'s redirect, whose file name says the newest build's version, and download nothing
      And one card at the bottom right of the window says so (apps/app src/shell/UpdatePrompt.tsx): "raea 0.1.2 is
        ready" with Restart now on the Mac (or it swaps in at the next quit), "raea 0.1.2 is out" with Download on Windows
        and Linux (the browser fetches the installer or tarball, which installs over this one, data kept in ~/.raea),
        What's new (raea.io/docs/whats-new/) and Later, which hides it for that version for a day
      And Settings -> General shows the same state with the same button
      And status 11-10: host/update.test.ts (the redirect's version read, available without downloading, current on the
        same version, the engine alone or no release, off outside the app) and e2e/update.spec.ts (ready restarts,
        available downloads, Later holds across a reload, up to date shows nothing) pass; the prompt is in 0.1.1, so
      # 11-17, after 0.1.7 reached a Windows 10 PC where no agent connected ("open code, chat gpt or any other") and
      #   Settings -> Debugging said "mac: NAME · darwin 10.0.26300" with 0 errors (bug_6b14a8d2; Audrey's keychain and
      #   ⌘V words before it): every agent failed as it started, and nothing said so. npx is npx.cmd, which spawn() can't
      #   find (no PATHEXT) or start (Node refuses a .cmd without a shell); Windows has no unzip; Claude's and Kimi's
      #   installers were refused; the bridge waited on a process that never started; the probe removed its folder with
      #   the agent in it (EPERM). And an npx package downloaded inside the 60 s answer timeout: a cold codex-acp is
      #   697 MB, 2 min 20 s on cuda-box, and Start again began it afresh. raea-feed #93: host/acp/command.ts starts
      #   agents as Windows needs (npx as the app's node with npm's npx-cli.js, names by PATHEXT, a .cmd through cmd.exe
      #   quoted as cross-spawn quotes it, the tree stopped with taskkill); archives unpack with tar.exe; the makers'
      #   install.ps1 runs in PowerShell; npx.ts installs a package as its own step, its bytes shown, failing only when
      #   nothing more comes for 3 min (the installers too, no fixed 10 min); Git for Windows is fetched when there's
      #   none (dugite-native 2.56.0-2, sha256 pinned); the installed app is RAEA_APP_VERSION on any system (sign-in,
      #   onboarding); Debugging names the computer by its system; an agent's error says its own words (codex-acp's
      #   "Quota exceeded. Check your plan and billing details." came as "Internal error" with them in its data, and
      #   read as raea broken). On cuda-box (Windows 11), each run with its own home
      #   and npm cache and a space in their paths (as the reporter's user name has): 0.1.7's code fails OpenCode
      #   (unzip ENOENT) and ChatGPT (npx ENOENT); #93 has OpenCode ready with a chat opened, ChatGPT ready from cold
      #   (171 s), Gemini, Kimi and Claude (380 MB installer) at their logins, and cmd.exe passing a .cmd's and an npm
      #   shim's arguments intact. win/check.sh asks the bundled host too: the computer named Windows, no Mac words in
      #   the page, a workspace made with no Git on PATH (RAEA_CHECK_NO_GIT=1), ChatGPT and Gemini installed and
      #   answering, everything under a folder with a space. (Codex reads the PC's real profile whatever USERPROFILE
      #   says, so there ChatGPT answers as the owner's account, out of quota on 11-17: the check counts an account's
      #   own refusal as reached.) A release can't skip it: apps.sh runs win/remote-check.sh on a Windows PC before it
      #   attaches the installer (RAEA_WIN_CHECK_HOST, cuda-box; it streams the zip in and wants 3 GB free), and
      #   feed-rev.sh fails a build whose apps/app lacks any of the feed's main (it sat 461 commits behind on 11-17);
      #   each app keeps its feed commit as feed/REVISION. The page's navigator says Windows too (sdk/ui dom/core.ts,
      #   lane windows-navigator): it said MacIntel and a Mac's user agent on every system, and a library that picks ⌘
      #   or Ctrl by navigator.platform (CodeMirror's and ProseMirror's Mod-) read Ctrl+Z, Ctrl+C and Ctrl+V as a Mac's.
      # 11-18: merged (raea-feed #93, raea #173, the gate here). The app built from the feed's main (3733ac5) with the
      #   navigator passed remote-check.sh on cuda-box twice, under "raea check" and under "raea chéck Müller" (a user
      #   name outside ASCII: workspace, ChatGPT and Gemini all fine), which is now the check's own folder. Excalidraw's
      #   ⌘-or-Ctrl test runs when the whiteboard first loads (await import), after dom-globals put the navigator in.
      #   Windows apps don't swap themselves: raea.io/download/windows names the newest installer and 0.1.7 offers it
      #   (302 to v0.1.7's .exe on 11-18), so a person on 0.1.7 gets the fix when a release attaches 0.1.8's.
        0.1.1's users hear about 0.1.2. Open: Windows and Linux installing the download themselves (the installer run
        silently at quit, the tarball swapped as launch.sh swaps raea.app), and a release marking an update required
      And 11-13, after 0.1.1 couldn't take 0.1.2 (Shane: "restart and nothing changed"): raea.app opened from
        Downloads with the browser's quarantine runs from a read-only copy (App Translocation), and raea-after.sh tried
        to move that copy ("Read-only file system", only in app.log). after.sh now swaps the original, which mount
        names as the copy's source, and a swap it can't do leaves ~/.raea/update/failed; the host then says "raea X
        couldn't install itself" with Download (raea.io/download/mac) instead of Restart now, and a check the person
        asks for clears the note and tries again. The sidebar's foot shows Update while one waits, even after Later,
        opening Settings -> General, where Check for updates is. The card plays the release's feature loop over its
        words when raea-app.json names one (raea-platform docs/release.feature RL7). Tests: tools/raea-app/swap.sh (in place,
        translocated, unsigned; it fails on the old after.sh), host/update.test.ts (the failure note, the loop kept
        once and MP4 only), e2e/update.spec.ts (failed offers Download, the loop plays muted and looping, the pill
        opens General, Check for updates asks). A 0.1.1 or 0.1.2 already running translocated still swaps with its own
        old after.sh, so it needs one install by hand (docs/manual/start/install.md says how)

    @needs:AP2
    Scenario: AP7. Billing in test mode
      Then nodes.feature ND6 with raea-platform docs/pricing.md's plans in Stripe test mode: checkout and the portal from Settings,
        metering past what's included, the spend limit (Pro starts at $0), the bars, a refused upload or device link at
        the limit, and adding members costing nothing; live mode waits on Shane's go
      And status 11-02: built against a Stripe stand-in, not yet in Stripe's test mode (no Stripe sign-in on this Mac
        yet: Shane signs in, then apps/site/api/stripe/setup.sh makes the products, prices and meters, and the two
        secrets go in). raea-api src/billing/: plans.ts (raea-platform docs/pricing.md's included amounts, an account a person or an
        org, a member of a live Team org billed through it), usage.ts (storage GB-months from a daily reading deduped by
        hash, awake hours, GPU hours from usage_events, device-months; spend past included at the rates; the refusals at
        the limit), stripe.ts (REST, signed webhooks, a live key refused without STRIPE_LIVE), routes.ts (/v1/billing,
        checkout, portal, limit, orgs and members, the webhook, the hourly cron's meter report: what's past included,
        sent once, never past the limit); migration 0009. test/plans.sh against test/fake-stripe.mts, every step ok:
        Free's amounts, its second device and a 2 GB upload refused; Checkout with the Pro base price once plus four
        metered prices; the signed webhook writes Pro (250 GB, 30 h, 1 GPU h, 5 devices, limit $0); the portal; the
        sixth device refused at $0, let through at $5 (bars devices 1, spend 0.4); a device-month and 60 GPU minutes
        metered once; at 7 GPU hours $9.20 spent and $5.00 billed (a report that ignored what was sent before billed
        $7: fixed); at the limit a sleeping cloud node stays asleep and an upload past 250 GB is refused; Team: a
        member joins with no call to Stripe and bills to the org (1 TB, 120 h, 4 GPU h, 20 devices); a bad webhook
        signature refused. PLANS_APP=1: in raea's headless window (apps/app 9d1336b, Settings -> Plan) Free's bars,
        Upgrade to Pro hands out Checkout's URL, paid, Pro, and a $5 limit set from the page. Before the deploy
        (11-04, read-only on production's D1): the cloud-node test account's hand-written plans row would have left it
        Free, so 0009 carries live plans rows over as Pro (sqlite: an active row became Pro 250 GB, a canceled one
        stayed Free), and mayLink exempts ADMIN_USERS as the cloud checks do (plans.sh: an admin on Free links a second
        device); plans, node, storage, auth, lfs, keep, web and project pass on a clean export of main with the fix
      And status 11-04: in Stripe itself, the sandbox "raea sandbox" (shinyobjectz; keys in ~/.config/raea/stripe-test.env and
        apps/site/api/.dev.vars, never in git). Shane chose Managed Payments (Stripe is the merchant of record: tax,
        fraud, disputes; raea-platform docs/pricing.md has its fees and limits). stripe/setup.sh made the plans there: a product per
        plan and per metered thing, each with a tax code, and the customer portal. Fixed on the way: the plan is read
        from the subscription's prices (a switch made in Stripe was missed when it came from metadata), the account
        from its Stripe customer, the API version pinned (2026-10-28.endive), integration_identifier on Checkout, and
        the customer's idempotency key carrying the email (a retry with a new email was refused). test/stripe-sandbox.sh
        passes: Stripe's Checkout paid with 4242 in headless Chrome (a Managed Payments subscription), the real
        webhook through `stripe listen` writes Pro, the portal opens, two GPU hours reported to the meter, canceled in
        Stripe back to Free, and its customers deleted. A Managed Payments subscription's metered usage reaches its
        invoice (60 GPU minutes, $1.20). test/plans.sh still passes. Not deployed: production needs a restricted key,
        a webhook endpoint for api.raea.io and Shane's go

    @needs:AP3,AP6,AP7
    Scenario: AP8. Done, on a clean machine
      Then a fresh Mac account downloads raea.app from raea.io, opens it, signs in, and makes a video with Kimi
      And the same account sees it on app.raea.io from the iPad through the Mac as its node, and with the Mac asleep
        still plays what it made (cloud nodes, AP4, parked 11-01)
      And each step above shows its proof as a command's output, recorded in its scenario's status
      And status 11-05: not run. The nearest rehearsal is onboarding.feature OB-9 (11-05): tools/raea-app/clean.sh made
        a new macOS user per way in (sudo, at Shane's go), unzipped raea.app 0.1.0-ob.4 (notarized) into it and drove it
        headless from the first screen to version 2 (desktop, web and signed-out, 138-192 s), on wrangler dev's
        accounts and the fake GitHub, with Claude as the AI. AP8 differs in what only Shane can give: the zip downloaded
        from raea.io (AP6's release, public), a real GitHub sign-in (AP6's account.sh), Kimi as the AI, the iPad
        reaching the Mac as its node on app.raea.io, and billing live (AP7). Per AP6's one-binary closure, the run also
        shows the app working with no node on the account's PATH

    @history
    Scenario: AP10. Videos in the feed and the Inbox, and the app's icon (Shane's notes 11-11)
      Given a render posted to a feed with no poster of its own (an agent's feed_post; all 51 on Shane's Mac, 11-11)
      Then its card shows a frame with something in it, never the film's opening black ("thumbnail generation needs to
        be way better its often just black"): the host looks at eight small frames across it and keeps the busiest that
        isn't dark or a white flash as NAME.poster.jpg beside it, once, two renders at a time (apps/app host/frames.ts
        posterOf); until it's made the card keeps its shape, empty, where it showed the first frame (black in raea's
        window, which draws a video over HTTP as black)
      And the pointer moving across a watch card, left to right, scrubs the film from its first frame to its last, with
        a line along the bottom and the time under the pointer; leaving the card shows the poster again ("hover and
        scrub a video from the feed or inbox"): four frames a second, up to 96, on NAME.scrub.jpg (host/frames.ts
        scrubOf; src/feed/WatchMedia.tsx)
      And the playing picture on a render's page has a 1 px edge just outside it, so a dark film shows where it ends on
        the black stage ("they have no outline or border so its hard to tell where the video edge is"; Frame.tsx)
      And a render with its composition behind it exports to CapCut from the UI ("need ways to export to capcut"): a
        right-click on its card (or its "…") has Export to -> CapCut, a submenu with room for other apps, and its page
        has To CapCut beside Export and Show in Finder; both run `raea export capcut` on the composition (host/capcut.ts,
        integrations/capcut/specs/capcut.feature CC2), say so at the bottom of the window while it works, then name the draft, and refuse
        in words a person can act on when CapCut is open or has never run here
      And the app's icon counts what's waiting in the Inbox, as the Inbox row does ("notification badges on the app when
        something hits the inbox"): the Dock's badge on the Mac, an overlay on the taskbar button on Windows (a red badge
        with the count, 9+ above nine; raea-page-window badge.rs, win.rs); posted and not yet seen, so it drops as cards
        are seen (src/feed/seen.ts)
      And status 11-11: host/frames.test.ts, host/capcut.test.ts and e2e/cards.spec.ts pass in Chrome; the scrub and the
        edge pass in raea's window too (blitz/pw-run.mjs); posters made for four of Shane's renders show the film where
        their openings were black (one), an empty sandbox (one) and a dark office (one), 15 s each, 38 s for a 2.9 GB one; the Windows overlay type-checks for x86_64-pc-windows-msvc and its badge's
        pixels are tested on the Mac. Open: the overlay seen on a real Windows taskbar, and Linux (no common badge)

    Scenario: AP11. A render's 3D opened in Blender or Godot from its card (Shane 11-11: Blender and Godot "full integrated", in v0.1.1)
      Given a render with its composition behind it, the same cards that export to CapCut (AP10)
      Then its card's Export to submenu has Open in Blender and Open in Godot beside CapCut: Blender runs `raea blender
        open` on the composition (integrations/blender/specs/blender.feature BL38), which builds its 3D there, saves it beside the composition
        and opens it in a Blender window; Godot runs `raea godot export` (integrations/godot/specs/godot.feature GD12) and opens Godot's
        editor on the project (apps/app host/engines.ts, src/lib/engines.ts)
      And the bottom of the window says so while it works, then that it's open and that the agent brings the changes
        back (`raea blender back`, `raea godot back` give the edits at their TSX lines); a composition with no 3D, or a
        computer with no Blender or Godot set up, is refused in words a person can act on
      And status 11-11: host/engines.test.ts passes and the app type-checks; the commands it runs pass on a test scene
        (integrations/blender/specs/blender.feature BL38-BL39, integrations/godot/specs/godot.feature GD12-GD13). Open: clicked through in raea's window

  Rule: Open questions for Shane
    Scenario: To decide
      Then 1. Signing: settled 11-01. "Developer ID Application: Shane Murphy (BJJZ79J5NL)" (G2, to 2027-12-01), its key
        made on the build Mac, in ~/Library/Keychains/raea-signing.keychain-db; notarization by the team's App Store
        Connect API key (~/.appstoreconnect). A test binary signed with the hardened runtime was notarized: Accepted
      And 2. Pro's starting spend limit: $0 (pause at the bar) unless Shane says otherwise
      And 3. "Cloudflare managed OAuth" is read as raea-api being the OAuth server (nodes.feature question 2) unless
        Shane says it meant Cloudflare Access
