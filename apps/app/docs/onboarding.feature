Feature: Onboarding: a new person's first session, from download or sign-in to their first item, reviewed
  Shane, 11-04: "focus on the new user onboarding flow. we will need to realize what is required they need some kind
  of agent login as we dont provide it, we need upsell opportunity, and we need integration suggestions and general
  form request on knowing who they are. we also probably want to think about how their first workspace gets generated
  and if theres a specific use case we can prompt their agent to generate". Then: "how it works if they try to sign on
  web first, or download the app and try to use it, how onboarding changes on free versus others and how we are going
  to make the copy informative, clear and helpful, and how we can counteract the likely biggest friction of starting
  new in a new interface". The goal that built this was the 11-05 onboarding handoff.

  Success is activation, not finishing the steps. A person is activated when, in their first session, their own AI
  made an item for their use case, they opened it, left a note, and got a new version back. That loop (make, review,
  note, version) is all of raea; onboarding exists to get a person through it once, on their own work.
  The numbers we watch: time from first open to first posted item (target: under 10 minutes on a clean Mac), the share
  of new people activated in session one, and the share who come back the next day.

  What exists (11-04):
    - Sign-in: GitHub's device code on desktop, web and iPad (src/shell/WebGate.tsx, raea-api src/auth.ts). The person
      copies a code into a browser by hand; raea's window has no clipboard yet (settings lane's engine gaps). Google,
      Apple and email are planned (raea-platform docs/connections.feature). The users table holds only an email (0001).
    - The app works signed out (the e2e's signed-out node host; tools/raea-app/account.sh RAEA_CHECK_NO_SIGNIN=1).
    - Agents: any ACP registry agent (host/acp/registry.ts); presets Claude, Codex, Kimi, Gemini CLI
      (src/acp/protocol.ts). installed() finds an agent already on the machine. Terminal-only logins run in the host
      with the code shown in the page (host/acp/login.ts). Permission asks reach the page, or RAEA_ACP_ALLOW answers
      them (host/acp/bridge.ts). Settings -> Agents shows login state.
    - Workspaces are made by hand (WorkspaceDialog: a name and a mark). An empty workspace opens on Chat with its
      primary (docs/organize.md, docs/agents.feature A6). Controllers hold Workflows and Rules (Shane, 11-05).
    - A clean Mac needs git, git-lfs and uv, installed once by tools/ensure.sh (150 MB for git), on first need.
    - The web app with no machine says "Open raea on your Mac and turn on Reach from the web in Settings -> Account".
    - Plans: Free, Pro, Team (raea-platform docs/pricing.md); Settings -> Plan upgrades through Stripe Checkout (apps/app 9d1336b).
    - Connections: YouTube, Slack, Discord, Bluesky, Meta and others built in raea-api; no Connections screen in the app.
    - Missing: any first-run flow. A new person gets the door, then an empty workspace, and has to find the + on
      Agents, choose a preset and read a login code without being told why.

  Rule: What makes a good desktop onboarding, and what raea takes from it
    Scenario: Ten principles, each with where it comes from and what it means here
      Then 1. Value before setup. Linear opens on a sample workspace and Figma on a sample file. raea starts the
        person's first item before they finish onboarding, and the remaining steps fill the wait.
      And 2. Every question pays off, visibly, right away. Notion's "what will you use it for" changes the templates it
        shows. raea's answers pick the starter, the connections and the plan reasons, and each screen says which.
      And 3. Import, don't ask. Arc imports the browser, Cursor imports VS Code. raea finds the AI the person already
        has and is signed in to, reads their brand from their site, and indexes a folder of their footage.
      And 4. Don't demand an account for a local tool. Warp dropped required sign-in in 2024 after builders pushed back.
        raea's desktop works without one; the account is offered when it buys something (every device, the web,
        publishing, a second machine).
      And 5. Native, not a web page in a window. Opens at a sensible size, offers Move to Applications, comes back to
        the front by itself after a browser step, uses system notifications, works from the keyboard.
      And 6. Background the slow work. Tool installs, the agent's install and the first render start as early as they
        can and show real progress, never a bare spinner.
      And 7. Teach by doing, on the person's own item. No carousels or product tours. One hint at a time, triggered by
        what just happened, on the item they're looking at.
      And 8. Never a dead end. Every step can be skipped, every failure names the fix and another way, quitting resumes
        where it stopped, and a second launch says what finished while they were away.
      And 9. Ask for macOS permissions in context. Notifications when the first render starts ("Tell me when it's
        ready?"), folder access when they add footage; never a burst of prompts at launch.
      And 10. Charge after value, honestly. The plan card comes after the first item is on its way, "Start free" is
        first, and every reason to upgrade is true for that person.

  Rule: House rules
    Scenario: How the work runs
      Then onboarding is part of the app (apps/app, src/onboarding/), drawn in raea's window like every other screen;
        a browser opens only for a provider's consent page or raea's link page (OB-L)
      And no step is a paywall: Free finishes onboarding with a working agent and an item made
      And answers are used for three things only, each said on the form: the starter, the connections shown, the plan
        reasons; they're never sold or shared
      And people never see ACP, node, registry, harness, repo, token, LFS or Director in onboarding; they see "your AI",
        "your Mac", "your project", "raea"
      And existing accounts (anyone with a workspace before onboarding ships) never see it; Settings -> Help ->
        "Show me around" replays the hints, and "Start over" runs onboarding again on purpose

  Rule: Onboarding happens on raea.io, and the web is a dashboard, not the app (Shane, 11-08)
    Shane, 11-08: "make sure that onboarding always happens in the raea website ... we dont get confused between device
    flow or not ... and make sure you have to finish the onboarding flow", then "we will no longer be allowing for a web
    browser version instead we need a full management dashboard. and onboarding gets you into that". It replaces the
    in-app steps and the web-first path below (OB-E1's sign-in buttons, OB-E2's app.raea.io) where they disagree.
    Scenario: OB-W1. One way in on the Mac
      Given raea.app's first open, signed out
      Then the welcome shows one way in, "Continue on raea.io" (apps/app src/onboarding/steps/Welcome.tsx)
      And it opens raea.io/link/?code=CODE (raea-api link.ts, its page on WEB_ORIGINS' first origin, raea.io) and
        waits; no GitHub device code, no Apple or Google button in the app
    Scenario: OB-W2. Sign-in and onboarding on raea.io, finished before anything else
      Given someone on raea.io/account or /link, signed out
      Then they sign in with GitHub, Google or Apple by redirect (raea-api web.ts, connect/oauth.ts), never a code
      And onboarding runs: About you, Your AI, Your plan (Free, or Pro/Team through Checkout), Your Mac
        (apps/site src/account/onboarding.tsx); each answer is saved to /v1/onboarding as it's given, and it resumes
      And there is no Skip: raea-api refuses done without what you make and your AI (onboarding.ts "unfinished"), and
        nothing else on raea.io/account opens until it's done
      And with a Mac's code, the last step links that Mac ("Link and finish"); without one, the Mac download
    Scenario: OB-W3. The Mac sets itself up from raea.io's answers
      Given the Mac is linked and the account's onboarding is done
      Then raea.app connects the AI picked on raea.io by itself (AI.tsx auto: its download and its own sign-in) and
        makes the first project from the first starter for the answers (Project.tsx auto), then opens it
      And a Mac signed in before onboarding was finished shows "Finish setting up on raea.io" and asks until it is
        (host/onboard-account.ts setup: "web" | "mac" | null); a Mac never sends done: false
    Scenario: OB-W4. The dashboard at raea.io/account
      Then it shows Overview, Plan & billing (plan, usage meters, limit, Stripe's portal, upgrade), Computers (online,
        rename, unlink, link by code), Connections (connect, reconnect, remove; publishing is Pro's), Team (members,
        add by GitHub login, remove) and Storage (used against the plan, by project from Git LFS uploads)
        (apps/site src/account/dashboard.tsx; raea-api account.ts)
      And Free and the paid plans each have their own Overview and Plan & billing (Shane, 11-11: "free, paid plans have
        their own dashbaord view and for free or pro plans pages they cant access have an upsell opportunity"): Free's
        lead with what Pro adds and one press to Checkout, with Team beside it; Pro's and Team's show storage, the
        usage limit, computers in the account against the plan's number (Free 1, Pro 2, Team 10), the team and a
        failed payment, then Team for Pro and Enterprise for Team (src/account/upsell.tsx)
      And a page the plan doesn't reach shows what's behind it, its price and its Checkout button in place of the page
        (Storage on Free, test explorer-paid; Team on Free and Pro, team-start), the nav marks it with the plan it needs,
        and a page used only in part says what the next plan adds (Connections on Free; Computers at the plan's number)
      And Checkout comes back to raea.io/account/billing/?billing=done&plan=, which thanks them once with confetti
    Scenario: OB-W5. No app in the browser
      Then app.raea.io redirects to raea.io/account/ (its /link to raea.io/link/ with the code), and the feed's web
        build is no longer served

  Rule: How people arrive
    Scenario: OB-E1. Desktop first: downloaded raea.app from raea.io
      Then first launch: if the app runs from Downloads or a translocated path, one native-looking sheet offers
        "Move to Applications" (self-update needs it), then relaunches from there
      And the tool installs (ensure.sh: git, git-lfs, uv) and the ACP registry fetch start in the background at once
      And the welcome screen has two ways in: "Sign in" (primary) and "Use raea without an account" (secondary, local
        only); the line under them says what the account adds: "An account keeps your work on every device and the
        web. raea doesn't sell AI: you bring your own."
      And signing in is GitHub's device code with the friction taken out: the code is already on the clipboard and
        github.com/login/device opened, so it's one paste, and the app comes to the front by itself when it's done (the
        Mac gets the GitHub token its project repos need); "I started on the web" opens app.raea.io/link with the
        Mac's code in the URL instead (OB-L), where the person is already signed in and presses Link
      And "Continue with Apple" and "Continue with Google" sign in as RFC 8252 asks of native apps: the host listens
        once on 127.0.0.1, opens raea-api's /auth/P/desktop with the SHA-256 of a secret it made, and the provider's
        sign-in ends at that loopback address with a one-time code only that secret redeems (raea-api src/desktop.ts,
        apps/app host/desktop-signin.ts); no code shown, no Link to press, and a sign-in link someone else sends
        can't sign their Mac in as you. Status 11-05: built, test/apple.sh and host tests pass, proven on production
        with Google (raea-api 712f3a66, apps/app a50534d)
      And then steps OB1-OB7 run on the Mac
    Scenario: OB-E2. Web first: signed in at app.raea.io with no Mac linked
      Then steps OB1 (about you) and OB2 (your AI, as a choice only) run on the web; the AI runs on a computer, so the
        next screen says so: "Your AI works on your computer. raea for Mac connects it and keeps your work here too."
      And the screen offers "Download raea for Mac" with a 6-character link code beside it; the Mac's welcome has
        "I started on the web", which takes the code and signs in as that account with no second sign-in
      And the web page waits on "Waiting for your Mac" and moves on by itself when the Mac links; the Mac continues at
        the AI step with the web's choice already picked
      And while they wait or download, "Look around first" opens the demo workspace (OB-D) read-only
      And every signed-in account with no machine lands here, free or paid; one past onboarding (or that worked before
        it shipped) starts at the machine step, never at the cloud machine's Pro-or-Team door. Status 11-05: shipped on
        app.raea.io (e722369a), test/web-onboarding.sh 8/8; a new free account with no machine is unproven on
        production
      And a Pro account on the web is also offered "Run it in the cloud" once cloud machines are public (AP4, parked)
    Scenario: OB-E3. Not on a computer the app runs on (a Chromebook, ARM Linux, a phone, an iPad)
      Then since v0.1.1 the app runs on the Mac, Windows and Linux (x86_64), and each of those gets OB-E2's machine
        step with its own download (raea.io/download/<os>, apps/app src/onboarding/WebFirst.tsx platform())
      And anything else is told plainly, "Finish on another computer", with raea.io to send (by email or copied) and
        the demo workspace; a phone or iPad gets "Finish on your computer" with the same link
      # 11-10: the Windows waitlist and the pointer to Linux's CLI went when the Windows and Linux apps shipped
    Scenario: OB-E4. Paid first: bought Pro from the pricing page before downloading
      Then raea.io's "Get Pro" signs in on the web, goes to Checkout, and lands on the web onboarding with the plan
        known; the plan card (OB7) is replaced by one line of what Pro adds, and the rest is OB-E2
    Scenario: OB-E5. Started without an account, signs in later (dropped 11-05: raea.app is used signed in)
      Then decided 11-05 (Shane): no way past the welcome without an account; signed out, raea.app shows only the way
        in, even after a finished run, and Sign out returns to it (apps/app d8b2ba4; RAEA_SIGNIN=optional lifts it
        for a run that needs it). What follows was the plan before that
      And everything stays local and works: the AI, the workspace, the starter, renders, the library
      And the account is offered at the moment it would help, once each: opening the web app, linking a second Mac,
        connecting a place to publish, storage that should be backed up; never on a timer
      And signing in later uploads the onboarding answers and links the Mac; nothing is asked twice
    Scenario: OB-E6. A second device, or coming back
      Then test accounts (raea-api RAEA_ONBOARDING_FRESH's addresses) start from nothing at every sign-in: their
        onboarding and About you forgotten, never existing, and the Mac's own copy of the run forgotten too (11-05)
      Then an account whose onboarding is done never sees it again; a newly linked Mac gets one line, "This Mac is
        linked", and opens on the Inbox
      And a person who quit mid-way resumes at the same step on whichever device they open next

  Rule: The steps, after the way in
    Scenario: OB0. The shape
      Then steps are full-window pages with a progress row (About you, Your AI, Your project, Connect, Plan), Back and
        "Skip for now"; Return goes forward and Esc goes back
      And the first item starts at OB3, so OB4 and OB5 fill the render; the person lands in their channel with it making
      And state lives in raea-api's onboarding row (step, answers, path, done_at) when signed in, else in ~/.raea and is
        uploaded at sign-in
    Scenario: OB1. About you
      Then one page, four questions as large choices, all skippable, each saying what it changes:
        - What do you make? Ads and UGC, social clips, motion graphics, games and playables, 3D and animation,
          something else (several allowed). "We'll start you on one."
        - Who's it for? My own channels, clients, my company, a game I'm building. "So we suggest the right places to
          post."
        - Who works with you? Just me, 2-5, more. "Teams get shared machines and one bill."
        - Your site (optional): a URL. "raea reads your colours, fonts and logo from it, on this Mac."
      And "How did you hear about raea?" is a last optional line, for attribution only
    Scenario: OB2. Your AI
      Then the screen says it once, plainly: "raea uses the AI you already pay for, and runs it on your Mac. You don't
        pay raea for AI."
      And agents already on the Mac are found first (installed() for each preset, plus its login state through an ACP
        initialize with no prompt) and shown on top: "Found Claude Code on this Mac, signed in". One click picks one
      And otherwise: "Which AI do you pay for?" with names people know: Claude (Pro or Max), ChatGPT (Plus or Pro),
        Kimi, Google Gemini, "None yet", "I have an API key"
      And picking one installs it with real progress ("Getting Claude… 38 of 52 MB"), runs its login in the page (the
        link opens in the browser, a code shows with a Copy button), and waits without a terminal
      And it ends with a handshake: one fixed prompt the AI must answer, then "Claude is connected and answered in 4 s.
        It's your first agent: a helper that does one job." A failure names the part (install, login, no answer), the
        fix, and "Try a different AI"
      And an API key goes to the macOS Keychain on this Mac only, never to raea-api
      And once connected, the same screen offers pictures and clips (Shane, 11-05): a made.app key (tried against
        made.app's model list, kept in the Keychain as MADE_API_KEY for `raea gen`, whichever AI asks), or ChatGPT as
        the AI, which makes images on its own plan. Skipping it is fine. Proof: apps/app host/onboard-images.test.ts
      And OpenRouter and fal are offered beside made.app (Shane, 11-14: "maybe add openrouter and fal as other image
        options"): OpenRouter signs in in the browser and its key is Your AI's OpenRouter key, which OpenCode runs on,
        starting on a Claude model (Shane 12-13: no AI is preferred but Claude; zoo raea/claude-sonnet-5.5, raea
        apps/app host/keys.ts OPENROUTER_MODEL; it was Kimi K2 until 12-13); a fal key is tried
        against fal and kept as a Plugins account (FAL_KEY in ~/.raea/env). made.app is a key only: its OAuth tokens
        open its MCP server, never the API `raea gen` calls. With no made.app key, a picture step that names no model
        goes to fal's nano-banana-2, else OpenRouter's Gemini image model. Proof: apps/app
        host/onboard-images.test.ts, io/gen/src/tests_keys.rs
    Scenario: OB2a. No AI subscription
      Then "None yet" offers the free path if one works (Gemini CLI on a personal Google account, to verify over ACP),
        with its limits said, and links to subscribe to Claude, ChatGPT or Kimi; raea earns nothing from those
      And skipping lands in the workspace with the starter waiting in Planned, "Connect your AI to make this", and a
        "Connect your AI" row at the top of the sidebar until one is connected
    Scenario: OB3. Your project, generated
      Then the workspace is made from the answers, never an empty dialog:
        - Name and mark: the brand's name and colour from the site, else "<first name>'s studio"
        - A Rules controller: the brand kit from `raea brand` (colours, fonts, logo); with no site, rules that say so, never
          a silent placeholder kit (brand-local)
        - A workflow field (a controller) from the starter's template, one channel that runs it, the AI from OB2 named in its steps
      And a card shows what will be made in plain words: "Claude will cut a 15-second vertical ad from the sample
        footage, with captions and your logo at the end. About 4 minutes." with "Make it", "Change it" and "Pick
        another"; editing the words edits the prompt (agents propose, the person decides)
      And "Make it" posts the starter as the channel's first task and the AI starts; macOS's notification permission is
        asked here, primed: "Tell me when it's ready?"
      And the starter runs in its project folder with that folder's writes pre-allowed (RAEA_ACP_ALLOW scoped to it),
        so the first run doesn't stop on permission asks; an ask outside it shows a one-time explainer
    Scenario: OB3a. Starters, one per use case
      Then each starter is a template folder (brief, workflow, prompt, sample media) whose output a person has watched
        and approved for each preset AI before it ships (feed-quality-bar; golden-references-real); a starter that
        renders badly on one AI isn't offered for it
      And ads and UGC: a 15 s vertical ad from footage, captions and a brand end card (their folder or Drive, else a
        permissively licensed stock pack); social clips: a 20 s clip from a talking-head take cut by its words;
        motion graphics: a 10 s logo sting and lower third; games: a small brand-coloured game that plays live
        (games-always-live) plus a 15 s capture; 3D: a short scene with a MakeHuman character and a camera move;
        something else or skipped: motion graphics, which needs no footage
      And other picked use cases become suggested next tasks in the channel, not run
      And prompts name guides and controllers rather than carry craft inline (feed-is-acp)
    Scenario: OB4. Connect (while it renders)
      Then up to three suggestions from the answers, each one click (POST /v1/connections/PROVIDER/start) and "Not now":
        ads, UGC, social: YouTube, Instagram, Google Drive; clients or company: Slack, Drive; games: Discord;
        everyone: "Add a footage folder" (indexed on this Mac, docs/libraries.feature)
      And only providers live for everyone are shown (connections' status, never a hard-coded list); all of them are
        also in Settings -> Connections
      And the footage folder is quick or later (Shane, 11-05): measured for under a second, a folder of up to 40
        files and 4 GB is read now; a bigger one is added at once and read when onboarding is done, saying so
    Scenario: OB5. Plan
      Then shown once, after OB4, as a card with Free and Pro side by side; "Start free" is first; reasons come from
        the answers and are true: team -> Team (waitlist until ND5's orgs), footage -> 250 GB versus 5 GB with the
        folder's real size, web or iPad -> cloud time once AP4 ships; no answers -> only the table
      And signed out: no plan card; Pro is offered with the account (OB-E5). Paid: one line of what's included
      And Upgrade opens Checkout as Settings -> Plan does, and coming back finds the plan already changed
      And each card shows its price large ($0 for good; $15 a month), its storage as fifty 5 GB
        squares (Free lights one), what else it includes, and its own button; the reasons sit under both (Shane, 11-05:
        "a little vanilla"). Proof: apps/app e2e/onboarding.spec.ts "the plan"

  Rule: The first session after landing: the new-interface problem
    Scenario: OB6. Land on something that's already happening
      Then the person lands in their channel with Chat open beside the feed: the composer looks like the chat box
        everyone knows, and the AI's progress reads as plain lines ("Cutting the takes, 2 of 5")
      And the sidebar shows only what's in use (Inbox, the channel, Chat, Agents); Controllers, Libraries and the Board
        appear with a one-line hint the first time something lands in them
    Scenario: OB7. Teach the loop once, on their own item
      Then three hints, one at a time, each triggered by state and dismissible, never a tour:
        item posted -> "Your ad is ready. Open it."; detail open -> "Click any moment to leave a note for Claude.";
        note sent -> "Claude is making version 2. Versions stack here, so nothing is lost."
      And a Getting started list in the sidebar (Connect your AI, First item, Review it, Leave a note, Get a new
        version, then optional Connect a place to post, Add footage) ticks itself and goes away when done or dismissed
      And a system notification when the item posts, if allowed; the dock badge counts items waiting on the person
      And "How do I…?" questions in Chat are answered from a raea-help guide every chat reads
      And after the loop, one hint: "⌘K finds anything"
    Scenario: OB8. Coming back
      Then the second launch opens straight on the app, with no Welcome back card (Shane 11-14, of the card saying "2
        things finished while you were away": "remove this"); what finished while away is at the top of the Inbox
      And Pro is offered after onboarding only where earned, once each, dismissible, never as a modal over the feed,
        never during a render, at most one a day: storage at 80% of Free's 5 GB, a second Mac on Free, the Mac asleep
        while on the web (with AP4), a second person mentioned (Team)

  Rule: Free, Pro and Team, side by side
    Scenario: What changes by plan and path
      Then signed out: everything local, no plan card, account offered at the moment it helps (OB-E5)
      And Free signed in: every step, plan card at the end, one Mac, 5 GB; a big footage folder still works because
        Free's library stays on the Mac (docs/libraries.feature LB2), and the copy says so instead of warning
      And Pro: no plan card; storage and cloud lines say what's included; on the web, "Run it in the cloud" (with AP4)
      And Team: "Who works with you: 2-5 or more" gets the Team reason and a waitlist until ND5; with orgs, a step to
        name the org and invite people comes after OB3
      And admins and test accounts can skip with RAEA_ONBOARDING=skip

  Rule: Copy
    Scenario: OB-C. How every line is written
      Then each screen answers four things: what this is, why it's needed, what happens next, and what it costs in time
        or money when either isn't zero
      And titles say what you get (6 words or fewer); the body is at most two sentences; the primary button names the
        action ("Connect Claude", "Make it", never "Continue" or "Next"); the way out is "Skip for now", never a
        guilt line
      And waiting shows the real step and size; errors say what happened, the fix, and another way, in that order, and
        never blame the person
      And one name per thing: "your AI" in onboarding, "agent" introduced once at the handshake and used after; "your
        project" in onboarding, "channel" introduced with the sidebar hint
      And every string lives in src/onboarding/copy.ts; a test fails on banned words (the house rules' list), a title
        over 6 words or a body over two sentences
    Scenario: OB-C1. Draft lines (Shane reviews before ship)
      Then welcome: "Make video and games with your own AI." / "raea runs the AI you already pay for, on your Mac, and
        keeps everything it makes in one place."
      And your AI, found: "Found Claude Code on this Mac" / "It's signed in. raea will use it as it is."
      And your AI, none found: "Which AI do you pay for?" / "raea doesn't sell AI. Pick the one you have and sign in
        once; it stays signed in."
      And waiting on a login: "Finish signing in to Kimi" / "We opened kimi.ai. Enter this code there; this page moves
        on by itself."
      And the starter card: "Here's your first project" / "<agent> will <starter in words>. About <n> minutes. You can
        change the words before it starts."
      And web without a Mac: "Your AI works on your computer" / "raea for Mac connects it, and everything it makes
        shows up here too."
      And login failed: "Kimi didn't finish signing in" / "The code expired after 15 minutes. Get a new code, or try a
        different AI."

  Rule: Pieces the window needs (SDK gaps are roadmap: build them properly)
    Scenario: OB-N. Native plumbing
      Then a clipboard in raea's window (navigator.clipboard over the engine), for copy buttons on codes
      And macOS notifications and a dock badge from the page, behind a permission ask
      And a raea:// URL scheme (Info.plist, the engine's open-url event) so a browser step brings the app to the front
      And Move to Applications on first launch from Downloads or a translocated path
      And background prefetch at first launch: ensure.sh's tools and the registry, with progress the page can read
    Scenario: OB-L. raea's own link page, replacing hand-copied device codes
      Then raea-api runs a device link (RFC 8628 shape): POST /auth/link/code answers a user code and a URL with the code
        in it (app.raea.io/link?code=…); the person signs in there by any provider and presses Link; the device polls
        and gets its device token
      And the same code is the web-first handoff (OB-E2): typed into the Mac, it links the Mac to the signed-in account
      And GitHub's device code stays as a fallback while this lands

  Rule: Measured
    Scenario: OB-M. The funnel
      Then one event per step reached, skipped and finished, with the path (E1-E5), the AI picked and whether it was
        found installed, the handshake's time, time to first item, and the loop's steps (opened, noted, version 2)
      And signed-out installs count by a random install id with no personal data, said in the welcome's small print and
        switchable in Settings -> Diagnostics
      And tools/onboarding-funnel.sh prints the funnel by step, path and AI from raea-api's admin route

  Rule: Built in steps, each with a gate (run in order)
    Scenario: OB-1. Native plumbing (OB-N)
      Then clipboard, notifications, URL scheme, Move to Applications and prefetch, each driven headless by
        blitz/drive.mjs; Move to Applications checked on a built raea.app in a scratch folder
      And status 11-04: built. engine/page/window/src/native.rs (NativePlugin): host calls clipboard.write/read,
        app.open (http(s) and mailto only), notify and notify.permission (UNUserNotificationCenter), dock.badge, app.urls
        (raea:// links from kAEGetURL, the app brought to the front) and native.log; live only with --window and without
        RAEA_NO_OPEN=1, otherwise recorded, so headless runs never touch the person's clipboard, browser or notifications.
        AppKit runs on the main thread (queued, drained in an exclusive system). apps/app src/lib/native.ts wraps them
        (the browser's own APIs on the web). raea.app: the window is the bundle's own process (Contents/MacOS/raea-window,
        exec'd by launch.sh, so notifications and Apple events carry io.raea.app), raea:// in CFBundleURLTypes, and the
        update swap moved to Resources/raea-after.sh, which waits for the window's pid (Restart to update still signals
        window.pid). apps/app host/onboard.ts: Move to Applications (ditto, quarantine off, the copy opened, the old one
        trashed unless translocated, the window closed) and prefetch of git, uv and the registry from raea.app's start.
        Proof: e2e/native.spec.ts on the headless Blitz window `ok 1/1` (every call answered and read back from native.log,
        a file:// link refused); `cargo test -p raea-page-host --features window --lib native` 3/3 (a private pasteboard
        round trip, a synthesized kAEGetURL event reaching app.urls while an https one doesn't, notify outside the app
        refusing with a reason); host/onboard.test.ts 4/4; a quarantined raea.app 0.1.0-ob.1 moved into a scratch
        Applications kept raea's Developer ID signature with no quarantine and raea:// in its Info.plist;
        tools/raea-app/update.sh 0.1.0-ob.1 -> 0.1.0-ob.2 all ok (wrong sha256 and ad hoc signature refused, ready,
        restart, the new version up, the old kept; its first run flaked on the ad hoc step's wait, the rerun passed).
        tools/raea-app/check.sh stops at drive.mjs's add-p-pong: the tree's uncommitted sidebar rewrite (organize) has no
        such button; the page mounted on the bundled host first. Live notifications and a raea:// link opened from
        Finder wait for a windowed run on the clean account (OB-9): test windows never show on Shane's screen
    Scenario: OB-2. Account layer (OB-L, state, events)
      Then migration 0014 (profiles, onboarding, onboarding_events, link_codes), /auth/link, /v1/onboarding, the web
        /link page; test/onboarding.sh on wrangler dev: a Mac links by URL and by typed code, a half-done onboarding
        resumes on a second device, a signed-out install's answers upload at sign-in
      And status 11-04: built. raea-api src/link.ts (POST /auth/link/code and /auth/link/token, open; GET and POST
        /v1/link/CODE, signed in: 15 minutes, taken once, six characters with no 0/O/1/I/L), src/onboarding.ts (GET/PUT
        /v1/onboarding with `existing` for accounts that worked before RAEA_ONBOARDING_SHIPPED, events signed in and by
        install id, GET /v1/admin/onboarding), migration 0014. apps/app src/shell/Link.tsx at app.raea.io/link.
        Proof: test/onboarding.sh all ok: the code in the URL, 202 until Link, the Mac a device on the same account and
        the code refused a second time, a typed lower-case code with a dash read, Not mine reaching the Mac as 403, saved
        on the web at step ai and resumed on the Mac, answers merged into profiles with an unknown choice dropped, events
        kept (an unknown name dropped), the funnel admin-only and right by step, path and agent. test/auth.sh and
        test/web.sh still pass. Changed from the plan: desktop sign-in stays GitHub's device code, now copied and the page
        opened for the person (one paste), because a raea link gives the Mac no GitHub token for project repos; the link
        page is the web-first handoff and the way in for non-GitHub sign-ins, and a Mac linked that way makes local repos
        until GitHub is connected (OB-5)
    Scenario: OB-3. Onboarding shell, welcome, about you, copy
      Then src/onboarding/ with the steps, resume, signed-out mode, copy.ts and its lint test; the screens added to
        the UI parity suite's screens.tsv and passing against Chrome
      And status 11-04: built; parity 2 of 3, the third held by the engine (below). apps/app 99e595c, 4fefe15:
        Onboarding wraps the app (main.tsx, blitz/entry.tsx) for a first run only (host/onboard-account.ts: wanted in
        raea.app or with RAEA_ONBOARDING=1, not done; state in ~/.raea/onboarding.json with an install id, mirrored to
        the account once signed in, uploaded once at sign-in). Frame (whole window, lockup, progress, Back / Skip for
        now / the step's action; Return and Esc), Welcome (sign in, use without an account, continue from the web), Sign
        in (GitHub's device code copied and its page opened, or raea's link code, moving on by itself; failures named with
        a new code), About you (saved as picked). Steps not built yet are passed over until OB-4/5/7 add them.
        Proof: e2e/onboarding.spec.ts on the headless Blitz window 4/4 (signed out to the app with state read back, a
        quit at About you resumed with its picks, sign-in's code copied and GitHub opened per native.log then on to About
        you, a finished account straight to the app); copy.test.ts and host/onboard.test.ts 9/9; the UI parity suite's app (screens
        21-23, host stand-ins blitz/stages/onb-*.js; RAEA_PARITY_APP runs it on a copy of the app) 21-onb-welcome PASS
        ssim 0.9990, 23-onb-signin PASS 0.9999, 22-onb-about FAIL ssim 0.9982: the progress row 0.5 pt wider in Blitz
        (404.8 vs 404.3) and two choices' box SSIM 0.944 and 0.950 against 0.95, all small text. Not the page's: tabular
        digits off changes nothing, and font-kerning: none widens Chrome to 410.1 while Blitz stays at 404.8 (Blitz
        kerns but ignores font-kerning). Engine gaps found: 12 px text advances about 0.1 pt per label wider than
        Chrome's; font-kerning ignored; a fieldset's <legend> laid out as a flex item (About you uses labelled groups
        instead). Carried to the engine (blitz-bridge) rather than tuned to the bar
    Scenario: OB-4. Your AI
      Then detection, install progress, login in the page, handshake, failures, Keychain keys; drive.mjs onboard ai:
        a found, signed-in Claude in one click, Kimi from nothing with its code shown, a broken agent named
      And status 11-04: built. apps/app b2e4778: host/onboard-ai.ts (ai-find, ai-connect, ai-status, ai-key on
        /host/onboard), host/acp/probe.ts (ACP initialize and a session with no prompt; authenticate only once the
        person picks a way in), host/keys.ts (API keys in the Keychain, service raea-ai-keys, handed to every agent the
        hub starts as its provider's variable; never to raea-api), src/onboarding/steps/AI.tsx. The four presets
        answered this Mac's probe as: Kimi ready 0.4 s, Claude ready 11.8 s (through npx), Codex needs a login (ChatGPT
        or an OpenAI key), Gemini needs a login (Google or a key); each agent names its key's provider itself
        (_meta api-key). Found while building: the ACP registry's Kimi CLI 1.52.0, what a Mac with no Kimi gets, refuses
        `login --region` and signs in at kimi.com, so Kimi from nothing failed for everyone; --region global is now
        passed only when the login lists it. Open: a clean Mac's Kimi still signs in at kimi.com until the registry
        moves to Kimi Code 2.x (noted for Shane).
        Proof: blitz/onboard.sh ai on real hosts in the headless window, all ok: "Found Claude on this Mac. It's signed
        in.", one click, "Claude is connected", answered in 4 s, saved as the person's AI; on an empty HOME a broken
        Codex named ("ChatGPT is installed but didn't start…", what it said: "codex: ~/.codex/config.toml: invalid TOML
        at line 3"), no Kimi found, Kimi picked: "Getting Kimi… 8 of 65 MB" up to 65 of 65, then "Sign in to Kimi" with
        its real code (LQ12-REUC, never entered). host/onboard-ai.test.ts 4/4 (signed in, terminal code then connected,
        key-only asks for a key and connects with one, a crash named as start and a wrong answer as answer);
        host/acp tests and copy lint pass
    Scenario: OB-5. Project generation and starters
      Then templates, the generated workspace, scoped permissions, an eval per starter per preset AI; outputs posted
        to Shane to watch, and a starter ships only after he approves it
    Scenario: OB-6. Arrival paths
      Then web-first with link-code handoff, not-a-Mac, paid-first, signed-out then sign-in, coming back, and the demo
        workspace (OB-D: a read-only workspace of real, approved raea renders, served with the web app)
      And e2e/web/onboarding.spec.ts on wrangler dev covers each path
      And status 11-04: built. apps/app src/onboarding/WebFirst.tsx (WebGate's no-machine door, until onboarding is
        done): About you, the AI as a choice, "Your AI works on your computer" with the download and the Mac's code
        typed on the page or approved on its /link page; the page moves on when the Mac, signed in, saves platform
        "mac" (Onboarding.tsx: the web's machine step resumes at Your AI with the web's pick; an account done elsewhere
        gets "This Mac is linked" over the Inbox). Not a Mac and phones (by user agent), paid first (one Pro line),
        Look around first (Demo.tsx). raea-api: PUT added to CORS (the web page couldn't save onboarding at all in a
        browser; curl-only tests missed it). Proof: apps/site/api test/web-onboarding.sh, 8 passed: typed code links
        and the Mac takes its token, a wrong code says to get a new one, the waiting page moves on when the Mac links
        from its own page, the tour, Pro's line, done never shown again, resumes after reload, Windows (waitlist
        saved, path not-mac), iPhone (link first). test/web.sh still passes (its account now marked onboarded).
        Defaults taken, for Shane: "Email me the Mac download" is a mailto: link the person sends themselves (raea-api
        has no mail sender); the download is the public GitHub release (raea.io has no download page); the tour is a
        list of approved renders (public/tour/tour.json, empty until starters are approved), not yet a read-only
        workspace, which needs the web app to run with no machine; OB-E5's account offers are OB-7/OB-8's moments
    Scenario: OB-7. Connect and plan
      Then suggestions from live connection status, the plan card's reasons, post-onboarding Pro moments; checked with
        the Stripe stand-in as test/plans.sh does
      And status 11-04: Connect and the plan card built; Pro moments after onboarding not yet. apps/app
        src/onboarding/steps/Connect.tsx, PlanCard.tsx, offer.ts (suggest, reasons). raea-api GET /v1/connections gives
        each provider `live` from CONNECTIONS_LIVE (unset: none, true today, since no review has passed), so Connect
        shows only the footage folder until one does. Proof: apps/site/api test/onboarding-app.sh in raea's window,
        headless, with the Stripe stand-in, 4 of 4: Slack alone suggested of the four the answers name, a footage folder
        added, the card with the footage and Team reasons, Upgrade's Checkout URL, paid turning it to Pro, Team's list
        saved, no answers giving the table only and Start free going on. Found on the way: the window opening before
        raea's helper skipped onboarding for that launch (state.ts now asks again for a few seconds). Defaults, for
        Shane: the footage reason doesn't give the folder's size yet (it needs a size from the library host); Team's
        list shares the one waitlist field with Windows
    Scenario: OB-8. First session
      Then landing, sidebar reveal, the three hints, Getting started, notifications, raea-help guide, Welcome back;
        drive.mjs runs the loop: item posts, opened, note sent, version 2 arrives, hints shown in order
      And status 11-05: gate passed. apps/app src/onboarding/FirstSession.tsx, first-session.ts (the hints, Getting
        started, funnel events item_posted/item_opened/note_sent/version_2, the posted notification, the dock badge),
        WelcomeBack.tsx, ProMoment.tsx with moments.ts (OB-7's Pro moments: storage, a second Mac), raea-help in the
        brief (raea-help.txt, "Where you work" keeps the AI in its project folder). Proof: KEEP=1 BLITZ_OUT=DIR
        blitz/first-session.sh motion claude-acp, headless in raea's window, real Claude on this Mac:
        `ok the loop: {"hints":["open","note","versions","find"],"seconds":{"open":718,"note":718,"versions":719,
        "find":821}}`, then `ok` (13m52s). Gaps found and built properly on the way (not page workarounds): a note on an
        outside AI's item never reached it (agent/notes.ts sends it as the session's next turn, naming the item to
        replace; acp/session.ts promptSession, notes.test.ts); a note sent mid-turn was lost (sessions now hold it until
        the turn ends); a permission ask showed only inside the conversation, so an AI sat stopped while the person read
        the item (agent/Waiting.tsx brings it anywhere, also behind onboarding's steps); App moved pages with
        replaceState and no event, so neither that card nor "opened" (from a feed card) followed the person
        (lib/place.ts PLACE_EVENT); Getting started covered the sidebar's Settings button; sdk/ui clicks under a
        pointer-events-none dock (raea 0f85e6747); safe look-around commands, and output thrown to /dev/null, no
        longer ask (host/acp/hub.ts safeCommand). The host takes RAEA_AGENT_CMD_<ID> stand-ins for the whole run.
        For Shane: the first item took 12 minutes, not the card's "About 4 minutes", and Claude still stopped on 41
        asks (reading raea's guides, ~/raea/sdk, other projects' folders, its own renders); the plan wants none on a
        first run, so the copy or the allow rules need his call. Defaults taken: landing is the agent's view, not Chat
        beside the feed; the sidebar reveal waits on Sidebar.tsx's rewrite (another session's); the second-Mac moment
        waits on the host surfacing raea-api's 402; Getting started's "post" task can't tick after a relaunch; a note
        reaches an outside AI only while its session is open this launch
    Scenario: OB-9. Proven on a clean Mac
      Then the funnel and tools/onboarding-funnel.sh; tools/raea-app/account.sh extended to run E1, E2 and signed-out on
        a clean macOS account with a built raea.app, recording time to first item; deploying raea-api or app.raea.io
        waits for Shane's go
      And status 11-05: passed. tools/raea-app/clean.sh (account.sh stays AP6's check) makes a macOS user for each
        way in (sudo, at Shane's go: nothing installed or signed in, the PATH a new account gets), unzips raea.app into
        its ~/Applications, starts it headless and drives it as a person would (apps/app blitz/drive-arrive.mjs) from
        the first screen to version 2, each way with its own accounts on wrangler dev (a scratch D1, the fake GitHub),
        then deletes the user. `tools/raea-app/clean.sh dist/raea-0.1.0-ob.4-macos-arm64.app.zip desktop web
        signed-out` on raea.app 0.1.0-ob.4 (notarized), seconds from the first screen:
          desktop    {"code":17,"about":21,"ai":25,"ai-ready":48,"app":54,"open":163,"find":188} asked 0
          web        {"code":18,"about":26,"ai":30,"ai-ready":52,"app":58,"open":164,"find":192} asked 0
          signed-out {"about":13,"ai":18,"ai-ready":38,"app":41,"open":119,"find":138} asked 0
        "open" is the first item posted (time to first item: 2-3 minutes), "find" version 2 after a note; each "ok
        <way>: first open to version 2 in N s on a clean account", then `ok`. Raea downloaded Claude's ACP adapter from
        nothing each time ("Getting Claude…", "Asking Claude a test question…"). Two stand-ins, both said in the
        script: Claude's own sign-in (the one step a person does) is this Mac's Claude login handed to the app as
        CLAUDE_CODE_OAUTH_TOKEN in its environment only, and every starter is offered (RAEA_STARTERS=all) because none
        is approved yet (OB-5). Found and fixed on the way: Claude couldn't read its login inside the fence (the
        keychain is read in its own process); a next version rendered over the same file replaced the earlier one's
        video (each feed_post now gets its own copy); the sign-in code had no data-text; the open hint said "Your
        shinyobjectz's studio logo sting" (it quotes the title now); onboarding's Connect test picked into this Mac's
        real library (isolated now, and a pick without its own library home is refused). Funnel: tools/onboarding-
        funnel.sh (f09e8f846). Production deploys not done (Shane's go)

  Rule: Open questions for Shane (each has the default the goal uses until he says otherwise)
    Scenario: To decide
      Then 1. Desktop without an account: decided 11-05, no (raea.app is used signed in; OB-E5 dropped)
      And 2. Anonymous step counts for signed-out installs: on, disclosed, switchable (default yes)
      And 3. The free AI path: Gemini CLI if it works over ACP, else none, said plainly
      And 4. A Pro trial: none (default), since Free is a real product
      And 5. raea's own link page replaces GitHub's device code for sign-in (default yes, GitHub kept as fallback)
      And 6. Sample footage for the ads starter: a permissively licensed stock pack (permissive-licences), picked in OB-5
      And 7. Windows: a waitlist only (default)
      And 8. Asks on a first run (Shane 11-05: "go for whatever you need", these calls left to the goal): none. A
        starter's first run runs its AI inside a macOS sandbox profile (apps/app host/acp/fence.ts) that lets it write
        only in its project's folder, its own state and the temporary folders, and never read ~/.ssh, ~/.aws and the
        like; inside that fence its work goes ahead, and only what reaches outward (git push, uploads, ssh, sudo,
        open, a web fetch) still asks. Before it, 38 asks stopped Claude's motion starter, nearly all inside its
        folder; with it, none (blitz/first-session.sh 11-05: asked [], first item 579 s, version 2 751 s)
      And 9. The card's minutes (same go): each AI's own measured first run, rounded up to five minutes, so it never
        promises less than a run took (starter.json "minutes" by preset id; an AI not measured yet gets the slowest).
        Measured 11-04/05 by starters/eval.sh and the OB-8 loop: motion Claude 7.4-9.6 min (12 before the fence, with
        its asks), Kimi 13.8; games Claude 5.8, Kimi 11.9; 3D Claude 11.3, Kimi 26.1. The plan's target of under 10
        minutes to the first item holds for Claude on motion and games today, not yet on Kimi or for 3D
