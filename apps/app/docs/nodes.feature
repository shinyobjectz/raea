Feature: raea desktop, raea on the web, and nodes: one workspace, agents on any machine
  Shane, 10-29: fast-follow the feed as raea desktop, with GitHub sign-in through raea's own Cloudflare-hosted OAuth, a
  web version of the app, and kpop's Linux cloud work as a paid, managed place for agents. People bring their
  OpenRouter, Kimi Code, Claude or Codex subscriptions; their desktop runs as a node for their organization, or they
  rent one from us. "That kind of stuff should be simplified so non-technical people never have to think about it."
  The workspace is the point: one or many agent nodes, local or cloud, over ACP, through raea's API, with turbopuffer
  search, R2 storage and our sandboxes. Pricing comes first: raea-platform docs/pricing.md.

  Changed 11-08 (Shane): no cloud compute. "i actually want to remove cloud compute form the product i dont even want
  to promise that. instead i want to focus entirely on that that membership allows you to leverage an entire
  organization of laptops and hardware you alreayd bought and use them liek a p2p rendering derver." Storage stays;
  rendering across machines is Team's alone. So raea runs no nodes of its own: every node is a machine the person or
  the org owns, the old ND4 (raea cloud nodes) is retired, and ND4 is now the render network.

  Deployed 10-31 (Shane's go; docs/app.feature AP2): raea-api 097e4fcf on api.raea.io with the NodeRelay and CloudNode
  classes (container app raea-api-cloudnode, standard-1; the class and the container are gone since, ND4), D1
  migrations 0003-0008 applied by file and d1_migrations seeded with 0001-0008 (it was empty, so
  `wrangler d1 migrations apply --remote` now applies only new ones),
  WEB_ORIGINS, FREE_STORAGE_GB 5, and storage over the SYNC binding with BLOB_URL_KEY (no R2 token exists; blobs.ts).
  Rollback: Worker version ad4376c5 (10-24), D1 bookmark 000001ca-00000000-00005115-e4180f6793f48db51b16dd649748840c.

  What exists (checked 10-29):
    - The feed (apps/app) is a Vite page plus a Node host. The page reaches the host only by HTTP and server-sent
      events under /host/* (make, play, acp, acp/events, auth, repo, ...), served by vite.config.ts's middleware.
    - host/acp launches ACP agents from the registry (kimi, claude-acp, codex, ...) over stdio and relays their sessions.
    - Sign-in: GitHub's device flow through raea-api (apps/site/api/src/auth.ts), raea's device token and the GitHub
      token in the macOS Keychain (host/auth.ts). No web sign-in, no orgs.
    - Storage: R2 by hash with presigned URLs and an allowance per user (storage.ts, plans.ts), LFS batch API (lfs.ts).
    - kpop (apps/kpop, retired: its Worker and Sprite are gone and the folder deleted 12-13) was kimi acp in one Fly
      Sprite behind a Worker; raea cloud's boxes (Fly Machines since 12-03) do its job.

  Rule: A node is the feed's host, anywhere
    Scenario: What a node is
      Then a node is the feed's host process, the thing that today answers /host/* for the page on the same Mac
      And it runs on a Mac (raea desktop) or on a Linux or Windows machine the person or the org owns; never on a
        machine raea runs (11-08: no cloud compute)
      And it holds the agents' sign-ins, the project's working copy and the renders; the page holds nothing but the view
    Scenario: What people see
      Then the word "node" is never shown: people see "This Mac", "Studio Mac mini", "Ana's MacBook", each with a
        dot for online, asleep or offline
      And picking where an agent runs is a menu with a sensible default: this Mac when it's the desktop app and awake,
        else the person's other online machine
      And signing an agent in is a button ("Sign in to Claude") that opens the agent's own login, wherever its node is

  Rule: Sign in once, with GitHub, through raea's own OAuth
    Scenario: The desktop app
      Then it keeps GitHub's device flow through raea-api (done): no callback, no secret in the app
    Scenario: The web app
      Then app.raea.io signs in by GitHub's web flow (authorization code with PKCE) handled by raea-api, which sets
        an HttpOnly session cookie for app.raea.io; the GitHub token stays server-side for the web, encrypted in D1
      And the same users and identities rows (0003) back both, so one person is one user wherever they sign in
    Scenario: raea as the OAuth server
      Then raea-api is itself an OAuth 2.1 provider (Cloudflare's workers-oauth-provider): nodes, the CLI and other
        apps (an MCP client, jetway later) get scoped, revocable tokens from it, and nothing else mints raea tokens
      And a node's token is scoped to that node and its owner or org, revocable from settings

  Rule: The web app is the same page, reaching a node through a relay
    Scenario: The relay
      Then a node opens one outbound WebSocket to raea-api (no inbound ports, works behind any NAT), held by a
        NodeRelay Durable Object keyed by the node's id
      And the web page's /host/* requests and event streams are carried over it, framed as requests and chunks, so
        the host's code doesn't change; the Durable Object hibernates between messages
      And big media never goes through the relay: renders and takes go to R2 by presigned URL (storage.ts) and the
        page plays them from there
    Scenario: The web build
      Then the same Vite build is served as static assets from Cloudflare at app.raea.io, with a host client that
        sends /host/* to the chosen node's relay instead of localhost
      And what needs the desktop's own machine (opening a file in Finder, the Keychain) is hidden on the web

  Rule: Agents sign in on the machine they run on
    Scenario: Agents' sign-ins on a node
      Then each agent signs in on the node itself by its own login (kimi's device code, Claude Code's and Codex's
        login URLs), shown in the web app; raea never holds or proxies a model credential
      And on a node shared by an org, each member's sign-ins live in that member's own home on the node, so one
        person's subscription never serves another (account sharing breaks every provider's terms)

  Rule: On Team, the org's machines render as one (the render network)
    Scenario: What the person sees
      Then a render on Team shows "Rendering on 4 machines" with each machine's name and its share, and finishes
        sooner the more members' machines are online; on Free and Pro a render runs on the machine that asked
      And a member chooses whether their machine takes part (a toggle beside "Share with the team"), and when: only
        while plugged in, only while idle, never during their own renders
    Scenario: How a render splits
      Then the machine that asks is the coordinator: it splits the composition into frame ranges, sends each range to
        an online, idle member machine over the relay (a job, never the media), and renders a range itself
      And each machine fetches the project at the job's commit from storage (by hash, so what it has is never sent
        again), renders its range on its own GPU with the same raea version, and uploads the encoded segment
      And the coordinator joins the segments in order and mixes the audio once; a machine that drops out, or falls
        behind, has its range handed to another, so a render never waits on the slowest laptop
      And a composition is frame-pure (sdk rule), so a frame is the same whichever machine draws it; a range that
        can't be split (a game's play-through, a simulation that carries state) renders on one machine
    Scenario: What it costs raea
      Then nothing per frame: jobs and progress go over the relay, segments through the org's storage and are deleted
        once joined, and the frames are made on the members' hardware

  Rule: Organizations
    Scenario: Members and nodes
      Then an org has members with roles (owner, member), its own storage prefix and turbopuffer namespace, and its
        nodes: members' machines they choose to share and machines the org runs
      And a member's desktop joins the org's nodes by a toggle in settings, and leaves the same way
      And a GitHub org can be linked so its members join, and projects are repos in it

  Rule: Search is turbopuffer
    Scenario: The index
      Then a user's (or org's) vectors are one turbopuffer namespace; vectors are made on the nodes (SigLIP locally,
        Core ML CPU+ANE on Macs per coreml-gpu-siglip) and written through raea-api, never from the page
      And this replaces raea-platform docs/platform.feature's HDC + LanceDB-in-R2 plan for the product's search, unless Shane keeps that
        as the offline index on devices (open question)

  Rule: Built in steps, each with a gate

    @done
    Scenario: ND0. Pricing
      Then raea-platform docs/pricing.md proposes the plans, their costs and the comparison (ceffe3944)
      And it's done when Shane has answered its open questions
      And status 10-29: Shane approved Free (5 GB) / Plus $12 (250 GB) / Pro $25 (1 TB) / Team $25 per person (500 GB
        pooled); raea-api's FREE_STORAGE_GB is 5, live with the next deploy
      And status 10-31: reopened. Shane moved to usage with no seats: Free, Pro and Team only, each a base price with
        included storage, cloud agent hours, GPU hours and linked devices, then metered up to a spend limit the person
        sets (raea-platform docs/pricing.md proposes Pro $15, Team $49 per org, $25/TB, $0.10 per agent hour, $1.20 per GPU hour, $2
        per device), approved the same day ("they look right"). Open in raea-platform docs/pricing.md: Pro's starting spend limit, iOS
        billing, an enterprise tier

    @done
    Scenario: ND1. The host stands alone
      Then vite.config.ts's /host/* middleware moves into host/server.ts, run by the dev server and by `raea node`
      And the feed's e2e passes against a host started on its own
      And status 10-29: host/server.ts is the routes as one handler (vite.config.ts mounts it); host/node.ts serves it
        with the built page and public/ (byte ranges, no path out of either), on 127.0.0.1 only (`pnpm node`). The
        smoke e2e passes 35/35 both ways (`pnpm e2e`, and `pnpm e2e:node` after `pnpm build`); vitest 175/175; tsc
        clean. `raea node` in the CLI is ND2's, when a node first needs launching by raea itself

    @needs:ND1 @done
    Scenario: ND2. Nodes and the relay
      Then raea-api gets a D1 nodes table (id, owner, org, kind, name, last seen), the NodeRelay Durable Object, and
        the host its outbound link
      And test/node.sh with wrangler dev: a host with no open port answers a page's /host/acp turn (the replay agent)
        through the relay, its events streamed in order
      And status 10-29: migrations/0006_nodes.sql; src/nodes.ts (register, list, revoke, the link, and the relayed
        paths: /host/* and GET /media/* only, the caller's Authorization and cookies dropped); src/relay.ts (the
        NodeRelay Durable Object: one hibernatable WebSocket per node, requests down as frames, answers streamed up
        as head, chunks and end, in-flight requests failed when the link drops, online kept in D1). The feed's
        host/link.ts (apps/app 3457eab) is the node's side; `node host/node.ts --link`. test/node.sh passes 8/8:
        registered and online; another device of the same person reaches /host/auth; media by byte range (206, the
        same bytes); other paths, POST /media and another device taking the link refused; another person neither
        sees nor reaches it; a wrong token refused before the relay; a recorded Kimi turn (test/node-acp.mts) through
        the relay, 137 events identical to the node's own stream and in order, updates as recorded, ending end_turn;
        revoked, the link stops and nothing reaches it. test/auth.sh still passes. Not deployed: the migration and
        the Durable Object's [[migrations]] go out with the next raea-api deploy, on Shane's go

    @needs:ND2 @done
    Scenario: ND3. The web app
      Then app.raea.io serves the feed's build, signs in with GitHub's web flow and picks a node
      And headless Chrome signs in (a fake GitHub, as test/project.sh's), picks a node, and uses it through the relay
      And status 10-29: raea-api src/web.ts: GET /auth/github/web (state and a PKCE challenge in a 10-minute cookie;
        the return URL must be on WEB_ORIGINS) and /auth/github/callback (the code exchanged with its verifier, the
        same users as the device flow, a "Web" device row as the session, an HttpOnly Secure SameSite=Lax cookie);
        POST /auth/signout; GET /auth/me; CORS for WEB_ORIGINS on every answer; the cookie signs in reads, and changes
        only with an allowed Origin. GitHub's token is used once to learn who signed in and isn't kept. The feed:
        src/host.ts (the web build, gone since, pointed /host/* and /media/* at API/v1/nodes/ID through fetch, mediaUrl and
        the ACP EventSource, with credentials), src/shell/WebGate.tsx (sign in, then the person's machines by name and
        an online dot, one online machine picked for them, the choice kept), and the desktop's "Reach from the web"
        switch in Settings → Account (host/reach.ts, POST /host/node; `node host/node.ts --link` uses the same switch).
        test/web.sh passes: a sign-in returning to another site is refused, a cookie-authed change from another origin
        isn't signed in, and Chrome (apps/app e2e/web) signs in through the fake GitHub, lands on the linked node, gets
        /host/auth through the relay and plays the node's pong.mp4. test/node.sh 8/8 and test/auth.sh still pass; the
        desktop smoke e2e 35/35, vitest 175/175, tsc clean. Not deployed: app.raea.io (a static Workers site of the
        web build) and WEB_ORIGINS go out with Shane's go. Renders still stream from the node; ND3b moves them to R2

    @needs:ND3 @done
    Scenario: ND3b. Renders from R2 on the web
      Then a render a node makes uploads to the person's storage (storage.ts, by hash) and the web plays it from a
        presigned R2 URL, so a node going to sleep doesn't take its renders with it
      And a render whose node is offline still plays
      And status 10-29: migrations/0007_node_media.sql (node, media path, sha256); nodes.ts takes POST
        /v1/nodes/:id/media from the node's own device (the blob must be the owner's) and answers a kept path from
        R2, awake or not: a video, audio or image element (Sec-Fetch-Dest) is redirected to a presigned URL, a fetch
        is streamed by the Worker with its range, since a credentialed fetch can't follow a redirect to R2. The feed's
        host/keep.ts uploads each posted file while the link is on (apps/app 37ed223). relay.ts now marks a node
        offline when its link closes (the closing socket was still listed, so it never did), and node.ts exits on
        SIGTERM. test/keep.sh passes: a recorded Kimi turn posts a real clip (feed_post through the relay too), the
        node keeps it, a video element is sent to R2 with the same bytes, and with the node stopped a fetch gets the
        same bytes while a path never kept is 503. Ranges from R2 aren't checked there (rclone's S3 stand-in ignores
        Range; R2 honours it). test/node.sh, web.sh, storage.sh and auth.sh pass. Deploying also needs migration
        0007, and a free account keeps nothing while FREE_STORAGE_GB is 0 (raea-platform docs/pricing.md open question 1)

    @needs:ND5
    Scenario: ND4. The render network (Team)
      Then a render on a Team splits across the org's online member machines by frame range, as the render network
        rule says, and the joined MP4 matches the same render on one machine (frame for frame, audio once)
      And test/render-net.sh runs it with three local nodes on one Mac, one of them killed mid-range: the range moves,
        the join is whole, and a Pro account's render never leaves the machine that asked
      And the engine side is raea's own: `raea render --range A..B` writing a segment and a join step (engine/cli),
        built in the main repo with the release's version check (a mismatched version takes no jobs)

    Scenario: ND4 (retired 11-08). raea cloud nodes
      Then retired with cloud compute (Shane, 11-08): nobody gets a cloud node, and POST /v1/nodes/cloud and a cloud
        node's routes answer 410 cloud_retired (src/cloud.ts). The CloudNode class is gone (wrangler.toml's
        v4-no-cloud-nodes migration deleted it), and on 12-13 so are its Cloudflare container application
        raea-api-cloudnode with its registry images, its image's source (container/), test/cloud.sh and
        raea-api's @cloudflare/containers dependency
      And what was built, kept for the record (the code is in git history before 12-13): a cloud node per paying
        person, made on demand on Cloudflare Containers (Shane 10-29: his own Cloudflare, not kpop's Fly Sprite), its
        awake time recorded
      And a new paid test user gets a node, signs kimi in by device code, runs a turn, and the node sleeps after
      And status 10-31 (docs/app.feature AP1): built and passing on wrangler dev, not deployed. src/cloud.ts's
        CloudNode container class (sleeps after 10 idle minutes; POST /v1/nodes/cloud makes the person's one node,
        refused without a paid plan; the node's state, sleep and awake routes), migrations/0008_cloud_nodes.sql
        (node_awake), nodes.ts forwarding a cloud node's requests straight into its container, and container/
        (the feed's host on node 26, start.sh restoring and saving the home folder through storage). The image
        names each file the host imports (wrangler builds it from stdin, so the .dockerignore isn't read; a bare COPY
        took 14 GB of renders) and installs typescript, which host/write.ts imports at runtime. test/cloud.sh passes:
        no node without a plan and none a device can claim; made once; the first request starts the container; a
        recorded Kimi turn inside it through raea-api (137 events, 124 updates as recorded, end_turn); sleeping saves
        the home, waking brings it back; awake seconds counted; deleting destroys the container. node.sh, keep.sh,
        auth.sh, storage.sh and web.sh still pass. Open: the live run on Cloudflare with Kimi's real device-code
        sign-in (AP4), and the raea CLI in the image (an x86_64 Linux release, the orchestrator building it)

    @needs:ND2
    Scenario: ND5. Orgs and shared nodes
      Then orgs, members and roles in D1; a node shared by an org gives each member their own home
      And two members on one node can't read each other's agent sign-ins or working copies

    @needs:ND0
    Scenario: ND6. Plans and the bar
      Then Stripe (RevenueCat web billing) writes plans rows (one per person on Free and Pro, one per org on Team, never
        per member) with included storage and linked devices, and the person's spend limit (11-08: no agent or GPU
        hours, since raea sells no cloud compute)
      And raea-api meters each past what's included (storage GB-months, device-months) to Stripe usage records; the
        app shows a bar per thing and, past it, spend against the limit; at the limit syncing pauses and a new device
        link is refused, and nothing is billed beyond it
      And computers in the account are a strict limit, never metered (11-11): Free 1, Pro 2, Team 10 across the team,
        counted as desktop and server nodes ("Online in your account" on), never sign-ins; past the number a node is
        refused (402 at_limit, 403 team_full on Team) with the next plan named
      And test/plans.sh checks the included amounts, metering, the limit's pause and that adding members costs nothing

    @needs:ND2
    Scenario: ND7. Search on turbopuffer
      Then vectors made on nodes go through raea-api into a namespace per user or org
      And a query from the web finds a take by meaning in a library no device holds

  Rule: Open questions for Shane
    Scenario: To decide
      Then 1. raea-platform docs/pricing.md's five.
      And 2. "Cloudflare managed OAuth" read here as raea-api being the OAuth server on Cloudflare
        (workers-oauth-provider), GitHub the identity; or did you mean Cloudflare Access in front of the web app?
      And 3. turbopuffer replaces the HDC + LanceDB plan for cloud search; keep HDC for on-device offline search?
      And 4. app.raea.io for the web app (the site stays engine-only, per raea-feed-name)?
