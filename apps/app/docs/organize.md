# Organizing work under a workspace: four methods

Shane, 11-04. Four candidate taxonomies, each taken from prior art that handles nesting well, walked through the
people and scenarios in docs/organize.feature. Common to all four: a workspace with members, agents and libraries; a
composer on every feed whose words go to the workspace's primary (11-12: no native orchestrator agent; docs/agents.feature A6), which files them; the fixed status list; repos
as Git plus LFS.

## Decided (Shane, 11-04)

No saved views. A workspace has three places of its own, above its channels:

> Superseded 11-05 (the workspace format's PJ1 and PJ6): the second place is **Controllers** now, agent-built settings
> that hold Workflows and Rules; the documents described below as playbooks are gone. The rest stands.

- **Inbox**: every channel's work, newest first, with what's waiting on you (it was Home).
- **Playbooks**: how the workspace works, as plain-text documents edited in a rich text editor (Tiptap).
  - **Workflows** come first. A workflow is a playbook with a `## Steps` list, one step per line, written
    "Cut — @cutter cuts the takes". An `@agent` does the step; "you" marks a person's step; "back to Cut" is where
    a failed step sends the work. The page draws the workflow as a flow of steps above its writing. Each channel
    that runs it (`runs: UGC ad`) sits at its current step, placed from its tasks: a task belongs to the step its
    agent does, a channel is at the first step with work not done, and a posted task waits at the next "you" step.
    Clicking a step finds its sentence in the writing; clicking a channel opens it. Lines the page can't read as
    steps are listed under the flow. When saving, the save bar names the steps that changed.
  - **Rules**: the workspace's own playbook, which every channel follows, and shared ones a channel names
    (`follows: UGC brand book`). The rail beside them says what raea read and which channels they reach.
  - A channel's brief opens from the channel's Playbook button. Its facts (follows, runs, due…) sit in a block
    above the writing. Its tasks aren't shown in the writing; they live on the channel's Board.
- **Chat**: the workspace's primary (11-12: once called its Director; docs/agents.feature A6), outside every channel, with the person's permissions. It reads the workspace,
  reads and writes playbooks, and makes channels. A workspace with no channels opens on Chat.

The Board is not a place of its own. The Inbox and every channel have a Feed/Board toggle in their header, and there
is no chain of views. The Inbox's Board shows one folded lane per channel, sorted with work that needs you first. A
channel's Board shows its tasks in four columns. The view composer, saved views and dragging views between channels
are gone. Rich text in raea's window arrived with P14e (`globalThis.__raea_editing`).

## Method 1: Views (Notion, Jira, Linear)

One pool of **cards** per workspace. **Project pages** hold a brief, brand, references, default agents and a status,
and cards link to one of them (Notion's relation; Linear's projects). A **view** is a scope (all, or one project) plus
a mode (feed or board, a toggle); a Jira board is the same thing, a saved filter. The orchestrator makes a project
page and pins its view when you say "new project from so-and-so".

```
[raea] [Workspace ▾]
  Home · Waiting on you
Views          (pinned; one per active project)
  Acme · Spring drop
  Pong
Agents · Libraries
```

- Unit of work: the card. Container: none. Context: the project page.
- One repo: a project. Cards with no project go to the workspace's own repo.
- Strength: any number of boards over the same work, nothing to file, the sidebar holds only what's active.
- Weakness: no notion of "part of something larger". The trailer is either a project (it loses the game) or a card
  (too small to track). Cards with no project have no context for agents.

## Method 2: Channels and threads (Slack, Discord forum channels, Basecamp)

The feed is a conversation. A workspace has **channels**: durable places for a client, a game, a series, never
finished. Typing in a channel's composer starts a **thread**, and a thread is a piece of work: agents answer in it
with their outputs, the person replies with notes, and it carries a status and tags (Discord's forum posts). The
channel's feed is its threads by latest activity; its board is the same threads by status. The channel's pinned
**canvas** (Slack's) holds the brief, brand and references. Agents are members @-mentioned into channels, and the
orchestrator is the bot in every channel.

```
[raea] [Workspace ▾]
  Home (activity, needs you)
Channels
  # acme   # pong   # weekly-show   # general
Agents (DMs) · Libraries
```

- Unit of work: the thread. Container: the channel. Context: the canvas.
- One repo: a channel.
- Strength: matches "I type and it disseminates" exactly; nothing to set up, never needs closing, guests per channel
  (Slack Connect).
- Weakness: work sinks into history; a thread is in one channel only; no due dates or cross-channel status; channels
  sprawl, and closing one is a chore nobody does.

## Method 3: Production pipeline (ShotGrid, ftrack, Ayon; agency job systems, Frame.io)

A fixed hierarchy built for delivering: **Client → Job → Deliverable → Versions**. A job has a brief, a due date and a
job number. A deliverable is a spec ("15 s, 9:16") moving through fixed steps (brief, making, internal review, client
review, approved, delivered). Versions are the feed items. Job templates make the deliverables: "three TikToks" makes
three. The feed shows versions arriving; the board shows deliverables by step.

```
[raea] [Workspace ▾]
  My queue (by due date)
Clients
  ▸ Acme      ▾ Self
                Pong · Weekly show
Agents · Libraries
```

- Unit of work: the deliverable. Containers: client and job. Context: inherited downward.
- One repo: a job, plus a client repo for brand.
- Strength: due dates, approvals, "what is late", client portals and per-person queues are native; the orchestrator
  places requests easily because the tree is explicit.
- Weakness: everything must be a delivery. A game or a channel never delivers, so the solo builder and the creator
  invent fake clients and perpetual jobs. One place per thing, so one card on two boards is impossible.

## Method 4: Areas and projects (PARA, Things 3, Basecamp's HQ and projects)

Two kinds of container, told apart by lifecycle, which is the split Shane described. An **area** is ongoing: a client,
a channel, a game. It is never done and holds the context (brand, references, default agents). A **project** is finite:
it has an outcome and an end, and sits inside an area or stands alone. The area's feed is everything happening in it;
a project's board is its cards on their way to done. Finished projects go to the **archive** and their area stays.
Tiago Forte's PARA (Projects, Areas, Resources, Archive) and Things 3 (areas holding projects) are the prior art;
resources are raea's libraries and agents.

```
[raea] [Workspace ▾]
  Today
Areas
  ▾ Pong            Trailer · Store page
  ▾ Acme            Spring drop
  ▸ Weekly show
Agents · Libraries · Archive
```

- Unit of work: the card, inside a project or straight in an area. Containers: area and project. Context: the area,
  with the project's brief on top.
- One repo: an area. A project is a folder in it.
- Strength: "ongoing" and "finite" each have a home; parts of something larger work; archiving is natural.
- Weakness: two container kinds to choose between (the orchestrator chooses, but people still see two); a card lives in
  one project, so several boards over the same work don't fit; 30 clients are 30 area rows.

## Walk-through

✓ fits · ~ strains (a workaround or an extra decision) · ✗ breaks (the person bends how they think).

| Scenario | 1 Views | 2 Channels | 3 Pipeline | 4 Areas |
|---|---|---|---|---|
| New client job from a sentence | ✓ | ✓ | ✓ due date native | ✓ |
| A part of the long game starts | ~ project loses the game, card too small | ✓ thread or channel | ~ the game isn't a job | ✓ project in the area |
| The weekly episode | ~ no format to repeat | ✓ the bot opens the thread | ✓ job template | ✓ repeating project |
| A card on a board by hand | ✓ | ✓ | ~ must sit under a job | ✓ |
| A request typed somewhere general | ✓ | ✓ | ✓ easiest to place | ✓ |
| A request that fits two places | ✓ | ✓ | ✓ | ✓ |
| A request from outside | ✓ | ✓ | ✓ | ✓ |
| The morning check | ✓ | ✓ | ✓ | ✓ |
| Something from three months ago | ✓ search over cards | ~ buried in history | ✓ the path is memorable | ✓ the archive by area |
| Status across clients | ~ one scope per view, no due dates | ✗ nothing rolls up | ✓ native | ~ due dates per project, no rollup |
| Who is on what | ✓ group by agent | ~ only by reading | ✓ assignees per step | ~ |
| Several boards on one long effort | ✓ the method's point | ✗ a thread is in one channel | ✗ one place per thing | ~ one project per card |
| One agent for several clients | ✓ the project page | ✓ the channel | ✓ the client | ✓ the area |
| The agent finds its context | ~ cards with no project have none | ✓ | ✓ | ✓ |
| A finished job | ✓ unpinned | ~ archiving a channel is manual | ✓ delivered | ✓ to the archive |
| Work that never ends | ✓ | ✓ | ✗ perpetual jobs | ✓ the area |
| A year of growth | ✓ only active ones pinned | ~ channel sprawl | ~ 30 clients | ~ 30 areas |
| Splitting something that got big | ✓ new project, relinked | ~ moving threads | ~ re-parenting | ✓ a project carved out |
| The client reviewer's view | ~ shares per project | ✓ guest channel | ✓ client portal | ✓ share an area |
| **Count** | 14 ✓ 5 ~ 0 ✗ | 12 ✓ 5 ~ 2 ✗ | 13 ✓ 4 ~ 2 ✗ | 15 ✓ 4 ~ 0 ✗ |

| Beyond the count | 1 Views | 2 Channels | 3 Pipeline | 4 Areas |
|---|---|---|---|---|
| Decisions before typing | none | which channel | which client and job | none (the orchestrator picks) |
| Sidebar after a year | short (active only) | long | long, collapsible | long, collapsible |
| Ways to start work | one: the composer or + card | one: a message | a job, then a deliverable | one: the composer or + card |
| One repo is | a project | a channel | a job | an area |

By person: the solo builder fits Areas, then Views. The producer fits Pipeline, then Areas. The creator fits Channels
and Areas. The studio lead fits Pipeline and Views.

## What it points to

No single method wins. Areas and Views fail in different places, and each fills the other's gaps:

- **Areas** give the durable home, the repo and the context, and the finite efforts inside them.
- **Views** give any number of boards and feeds over the same cards, and a sidebar that shows only what's active.

Put together: **areas hold cards; a project is a big card** (a card with sub-cards, an outcome and an optional due
date) **inside an area; a view is a scope (the workspace, an area or a big card) plus feed or board**. That is one
container, one unit of work that can nest once, and views on top. From the other two methods, take only what costs
nothing: Pipeline's optional due date and approval step on a big card (the producer's Thursday), and Channels' rule that
whatever you type in a composer starts or continues a card (Shane's "disseminate naturally").

Walked through the feature, the hybrid fits all but two scenarios, which strain. "Status across clients" needs
Home grouped by area and sorted by due date. "Splitting something that got big" means promoting a big card to its own
area, which moves its files to a new repo. Neither needs a new kind of object.

Open: the name for an area ("space" is already taken in raea for a TSX UI config, and "channel" clashes with YouTube
channels).
