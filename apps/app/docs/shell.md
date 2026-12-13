# The shell

Shane, 11-15, as it was asked for: "the simplicity of grokbot from a ui perspective but still ... a feed first approach ... reading a chat in one panel and feed in the other as a common way to watch ... source is a secondary, this could just be two tabs, a feed and source". As it took shape: "it's chat first and the feed is strictly feed items and we remove chat based components and widgets, then clicking into a feed item opens it full size and we go back"; and "reduce content as much as possible ... remove cruft, excess buttons and headers and text labels, especially ... the video editing experience."

Then, on the first pass (which had the agents' heads in the rail):

> The reason why we went with this Grokbot style of UI was purely because it simplifies the part that people are used to, which is talking to an agent in chat. ... I realistically just wanted to talk to one agent to get something done. ... There was so much drift between chat and feed ... it has to be chat first. ... That right side panel would be the feed and the source. ... I don't want it to appear like it's Grokbot in terms of having all the avatars there in the rail. I think that's a great place for projects and then having a workspace selector at the top, but then making agents really a deeper customization that you can set.

The code is `src/shell2/Shell.tsx`; what it draws is made by `src/shell/Sidebar.tsx` (`useShellParts`). `DESIGN.md` has the layout in full. The test is `e2e/shell2.spec.ts`, run in raea's window.

## What there is

Three things, left to right.

1. **The rail.** The workspace's mark (its switcher), the size of a project's, named by the rail's label; **Everything**, the workspace's own chats beside every project's work; the projects, pinned first, each a mark (its emoji or icon on a hue, kept in the workspace's `.raea/workspace` as `project.<name>.mark`) with a dot for unseen work and its menu on a right-click; a project with projects inside is a card (Shane: "feels like a card with the arrow a footer section at the bottom"): its mark on its hue across the card's whole width, an arrow in its hue as the card's footer, down while they're folded away and up while they show under it on the card's ground, the same size as their parent; only the open project, or the card holding it, wears its hue in full, and the rest a faint wash of theirs (Shane: so the open one reads at a glance); a project dragged onto another goes inside it, onto the gap above or below one goes beside it, and onto "To the top" back out; a dashed slot for each session open outside raea; New project, a plain + on a tile. At the foot: Libraries, Publish (its dot: reviewers' notes not yet read, which it then opens on), Connections, Settings, the update dot and the person. Every slot's name shows the moment the pointer is on it, in one label beside the rail that slides from slot to slot (Shane: "so we immediately know what everything is").
   A press opens the project with its panel as it was last left there; a double-click, or something new waiting in its feed, opens the panel on the feed (Shane: "since that's where they show up").
2. **The chat.** The project's chat, the one place to write, on the project's AI. A project can have several agents, one per part of the work (Shane: "in a project I might have multiple agents I want to run or multiple tabs ... that would just be me adding a new agent in that project"). The header names the project at its left; in the middle the session open, as a pill (pressed, the project's sessions, and this one's look, name, AI and Edit agent), with **+** for a new session right of it; the panel's toggle (Cmd/Ctrl+\) at the right, with the feed's unseen count on it. A new session's page shows the project's emoji large. A new agent's pill grows out of the +. Narrower, the project's name gives way first (to its mark), then the agent's name; the buttons never do. The box has no project menu: the chat is in the project the header names. One session at a time sits in the header, the open one: the rest are in its pill's list. After the +, the projects inside this one with an agent at work show as their marks (below, "Switching in the header").
3. **The panel.** Its tabs centred in a row of their own, big keys with an icon each (a narrow panel shows the unchosen ones' icons alone): **Feed**, **Source**, **Tasks** and **Review** (Shane 11-15: "feed, source, tasks"; 11-16 review links; Everything has Feed and Tasks; the Controllers tab went on 11-20: a standing decision is a rule, and an agent's MCP servers and skills are its own, in the agent editor). Under them every tab has the same bar: its search, always there ("/" focuses it, Esc clears it), and the tab's own buttons at its right (Shane: "a fixed inline search and their panel's action buttons in a header below the tabs ... so each panel is searchable"; `ui/PanelBar.tsx`). Each tab is a place of its own (`#/feed/…`, `#/compositions/<project>`, `#/tasks[/<project>]`, `#/shares/<project>`), so Back and Forward go through them.
   - **Feed:** the cards under a hairline and a pill for each day that holds at the top while its cards are on screen (Shane, after Slack: "all you really need is a badge that tells you ... when something was posted"); search and filter in the bar.
   - **Source** opens on a search (Shane: "an open search first experience ... so I could go search for assets or exports or components or compositions or 3D models"): the field in the bar, under it a chip for each kind of thing the project has with how many (All, Compositions, Components, Files and each kind of file, Exports, Apps). Nothing typed: the newest few. Words: one line each, grouped, and what the project's library pictures for the same words. A chip with nothing typed lays its kind out as cards.
   - **Tasks:** the project's to-do list (Everything's: every project's, under their names), searched by their words (and project).

An item opens full size over the chat and the panel. Back returns to both as they were. A picture in the chat (one its agent read or posted) opens the same way, in the still view an item has (the canvas, its zoom and hand, ← → and the filmstrip over several), and a comment pinned on it goes to the chat's agent with the file and the spot. The chat's running jobs fold to one line ("N running" and the newest) until it's opened.

**Libraries** is one list of the places media lives (Shane 11-15: "purely for how i manage my cloud libraries and tell my agents how they work or where things go, as well as 3rd party libraries like google drive and icloud"; `library/Libraries.tsx`): iCloud Drive, Apple Photos, Google Drive, a cloud folder an app keeps on this Mac, a drive, a folder, a raea Cloud library. Each row says how far raea has read it and one sentence of what it's for, written in place with three examples to tap; every chat's opening context carries those sentences (`library/brief.ts`). Add (the one primary key) lists the places not yet on; with none on, the page itself is that list. Under the rows: where agents save finished work (a library and a folder), then What agents read, the exact text. A search over what's in them answers with pictures and how long it took. A raea library opens its own page under "← Libraries". Review links moved to Publish (Posts | Review links); Storage to Settings; Shared with you and People to Settings → Sharing; the Index and Search pages are the list and its search. The plan and what's left is `docs/libraries.md`.

**Emoji.** A project's or workspace's emoji is picked from raea's 3D library alone (`ui/form/Emoji3dGrid.tsx`: searched by name, grouped as Unicode groups them; Shane: "remove icons and emojis and just pick from notosans emoji library"), with a switch to tint it in the project's hue where the library has tints. In the rail they turn toward the pointer only while it's on their tile; each is fitted to its tile by its measured front (`ui/emoji3dFit.ts`).

**Faces.** An agent shows its AI's icon (Claude, Codex, Kimi, Gemini; raea's mark for raea), or an emoji the person gave it with that icon on its corner (Shane 11-15: "lets remove the avatars actually"), and a lamp on it while it works or waits (`ui/AgentFace.tsx`). Projects' emoji are raea's own 3D ones where there's an atlas (`ui/Emoji3d.tsx`, `public/emoji3d/`), turned toward the pointer; the others are the font's. The emoji work itself (which are faces, recolouring, the whole library) is the emoji session's.

The project is the object. An agent is what a chat runs on: a project's **Runs on** (in Edit project), one of the person's agents or a provider bare (Claude Code, Kimi); the primary when unset. Agents are made and changed in Settings → Agents. With no AI picked anywhere, the work still shows and the chat asks for one; the first one picked is the primary.

## Switching in the header (11-16)

Shane, 11-16: "make a subagent that adds a feature where i can pin up to three sessions at the top header if i want so i can switch easily back and forth. unless w ejust make that automatic when multiple are in a proejct. and in a parent project if theres children with sessions going on maybe we shoudl ahve a shorthadn version up there to show the project icon as a session and go to that so i might click a project thinking about the child project and then its easy to move inside it or from a child back out to a parent. the logic there needs to be fleshed out a bit".

HP1 is undone (Shane 11-18: "goes back to one chat being in the top header tab at a time"): from 11-16 to 11-18 a project's sessions sat side by side in the header, up to three, pins first; now the open one alone, as before 11-16, and nothing pins a chat to the header. HP2 stays. The rules are `src/shell2/pills.ts` (tested in `pills.test.ts`), drawn by `src/shell2/HeaderPills.tsx`, run in raea's window by `e2e/header.spec.ts`.

```gherkin
Rule: HP1. One session in the chat's header at a time, the open one (Shane 11-18)

  Scenario: However many sessions a project has
    Given a project with one chat or with several (a new session being written counts)
    Then the header's middle is the open one's pill and the +, nothing beside them
    And pressed, the pill lists every session of the project and of the projects inside it, and a press there opens one
    And a new session takes the open one's place, growing out of the +

  Scenario: Nothing pins a chat to the header
    Then a chat's menu (its row in the list, the open pill's right-click) has no "Pin to the header", and the open one's
      list has no pin beside Edit agent
    And a pin kept on a chat's thread from 11-16 to 11-18 is read by nothing

  Scenario: A narrow chat
    Given the chat narrower than 640 px
    Then the project's name gives way to its mark, then the open one's name shortens
    And the + and the panel's toggle never go, and the header stays one row

Rule: HP2. Moving between a project and the projects inside it is one press each way

  Scenario: Into a project inside
    Given a project with projects inside it (at any depth)
    And an agent working now in one of them
    Then past a hairline after the +, the header shows that project's mark, with a light on it
    And its tooltip names it by its chain ("Summer › 15s") and the session
    And a press opens that working session, in that project

  Scenario: Back in to the one just left
    Given the person was on a project inside this one earlier (while the app runs)
    Then its mark shows here too, without a light, and a press opens the chat that was open there
    So that going out to a parent and back in is a press each way, and a press on a parent in the rail "thinking about
      the child project" finds the child one press away

  Scenario: What "going on" means
    Then it is an agent on a turn now; a chat that is merely open, or one waiting on the person, isn't
    And the open pill's list keeps every session of every project inside, under their chains, as before

  Scenario: How many
    Then three marks at most: the working ones the most recently written to first, then the one last on if there's room
    And they show in the rail's order
    And Everything counts every project as inside it

  Scenario: Out to the parent
    Given the person in a project inside another
    Then the header's left starts with the parent's mark and a chevron, then this project's mark and name
    And a press opens the parent on the chat that was open there last (else its newest, else its feed)
    And it is the parent alone: a project two levels down goes out one level at a time (the rail has the rest)
```

Left open for Shane: whether a session waiting on him (an ask posted, its light amber) should count as going on (it can wait for days, so it doesn't now); whether a child's mark should linger a while after its agent stops, rather than going as the turn ends (only the one last on stays); and whether the way out should show the whole chain of parents' marks rather than the parent's alone.

## The feed's speed (11-18)

Shane 11-18, for 0.1.8: "figuring out how we can ensure scrolling the feed and loading them is as performant as possible". Measured by `e2e/feed-perf.spec.ts` (FEEDPERF lines) in Chrome and in a headless raea window, the desktop apps' engine, where the page's script runs on V8 without its JIT, so script is what a frame pays for: scrolling itself costs what an idle frame does at 6344 nodes, and what stalled was redrawing cards. In raea's window, 200 items:

| | 0.1.7 | 0.1.8 |
|---|---|---|
| a frame scrolling, 200 cards drawn | 20.2 ms | 20.3 ms (idle: 19.7) |
| the frame that draws more cards | 141 and 211 ms (40 at once) | 21-61 ms (8 a frame) |
| J/K, a frame, median / worst | 95 / 150 ms | 37 / 56 ms |
| the first card, 200 or 2000 items | 134 / 119 ms | 118 / 122 ms |

What did it: each card memoized on what it draws (`FeedCard`), reading nothing from the store (its version a prop, its time from one clock: `lib/ago.tsx`); the list memoized (`FeedList`) and the pick told to the cards (`pickedStore`), so J/K redraws two cards; the panel's feed its own component (`ShellFeed`), so neither J/K nor the shell redraws the chat beside it; an agent's open asks read once per items (`rules.ts agentState`), not by each card's mark; cards keyed by entry, not place (`TimeRail`), so a new item at the top no longer draws every card anew; and cards past the first page drawn a slice a frame from three screens ahead. Found on the way: in Chrome an older page drawn in above a newest-at-the-bottom feed put back everything scrolled since the last one (9360 px), and with a chat open, carrying another chat's line out of the header's list carried the open one (`sessionDrag.tsx`).

```gherkin
Rule: FP1. A feed opens to its first cards in 300 ms, however long it is
  Scenario: Two hundred items or two thousand
    When the feed opens
    Then its first card is drawn within 300 ms, a first page of 24 cards
    And two thousand items open about as fast as two hundred

Rule: FP2. Scrolling never waits on cards being drawn
  Scenario: Scrolling toward older cards
    Given more cards than are drawn
    When the end of what's drawn comes within three screens
    Then the next cards are drawn eight a frame, no frame taking 100 ms
    And newest at the bottom, what's on screen doesn't move as they go in above it

Rule: FP3. A change redraws only what it changes
  Scenario: J/K, a seen mark, an agent's turn
    When the pick moves, or the store changes
    Then the cards whose drawing changed are redrawn, and no others
    And the chat beside the feed isn't redrawn by J/K
    And a card's time ("4m") keeps itself current

Rule: FP4. Scrolling costs what an idle frame does
  Scenario: One page drawn, or every page
    When the feed scrolls
    Then a frame's median is within 4 ms of an idle frame's, at 24 cards or 200
```

## The window's memory (11-18)

Shane 11-18: "i know the app runs heavy at like 3gb of memory, anything we can do to improve that?". Measured by `e2e/memory.spec.ts` in a headless raea window (`node blitz/pw-run.mjs e2e/memory.spec.ts`): its footprint, as Activity Monitor shows it, with a feed of 60 stills of 2560x1440 (MEM_ITEMS for more).

| | 0.1.8-rc3 | with the fixes |
|---|---|---|
| the feed open | 1131 MB | 757 MB |
| scrolled to its end | 2032 MB | 904 MB |
| back at its top | 2049 MB | 918 MB |
| after opening and closing 8 items | 2526 MB | 1317 MB |
| each still scrolled past | 25 MB | 4 MB, levelling off (120 stills: 1019 MB at the end) |

What did it:
- **Pictures at the card's size.** A card asks for its picture at the size it's drawn (`media.ts` `cardMedia`: `raea-w`/`raea-h` on the URL, at the screen's scale, at most 2x), and raea's window decodes it to fit (raea's blitz-dom `net.rs` `fit`). A 2560x1440 still was 14.7 MB of pixels in the window; on a card it's 4.7 MB. Chrome and the servers ignore the query.
- **Far cards let go.** A card more than two screens from the view (`NEAR`) draws a box of its picture's shape in place of the picture (`card-media-held`), so nothing moves, and the window frees the picture. Every card kept its picture before, however far it had scrolled.
- **One UI tree, not 240.** raea's page host kept the last 240 frames' UI trees for an MCP reader, in the person's app too, where nothing reads them: 315 MB with 120 cards. They're kept only while the MCP server serves now, and a run of frames that look the same is kept once.
- **The page's code, once.** The page host held the feed's bundle (21 to 26 MB) for the app's whole life after handing it to the JS engine.
- **One window.** A second window ran from `~/.raea/update/previous`, beside the person's, with its own host and page (0.6 GB). raea.app now never starts from the update folder, and never beside a window that's up (tools/raea-app/launch.sh).

```gherkin
Rule: FM1. A picture is decoded at the size it's drawn
  Scenario: A 2560x1440 still on a feed card
    When its card is drawn, 720 points wide
    Then the window holds it at 1440 pixels wide on a Retina screen, not 2560

Rule: FM2. Scrolling a long feed doesn't keep growing the window
  Scenario: Sixty stills, then a hundred and twenty
    When the feed is scrolled to its end
    Then the cards in view show their pictures
    And the cards more than two screens away hold only their place
    And each still scrolled past costs the window's heap under 8 MB

Rule: FM3. What only a reader needs is kept only for one
  Scenario: The person's app, its MCP off
    When frames go by
    Then the window keeps one UI tree, the latest, not a history of them
```

## Where each thing went

| It was | It is |
|---|---|
| The sidebar's workspace switcher | The mark at the rail's top (same menu, same right-click) |
| Inbox | Everything, under the workspace's mark: its feed is every project's, its chats the workspace's own |
| Projects as folders (open, star, nest, edit, archive) | The rail's marks: a press opens the project's chat and feed; pinned first, with a star; a project's own projects folded under it behind a row of their dots, opened by the person (and while one of them is open), never opened and shut by where they are; nest by Move into in its menu or by dragging |
| The projects' search and drag to nest | Search gone: every project is in the rail. Drag in the rail: on a mark, inside it; on the gap above or below, beside it (the rail's own order, `settings.railOrder`); on "To the top", out of its parent. Pointer events, since raea's window has no HTML drag and drop |
| The Archive pane | Settings → Projects (Open to look through, still archived; Back up; Restore). Archived chats: `is:archived` in the chats' search |
| A project's chats, under its Feed row | The project's agents: the pill in the chat's header (same rows: own mark, archive, menu); + for a new one |
| The chat's header: its head, name, AI and model, its state, the link, Edit agent, the feed it works for | The pill (head and name); the rest in the pill's list. The link shows only once the agent has stopped; the feed is beside it |
| The unseen counts on folders and the Inbox | A dot on the project's mark, the count on Feed (Everything: beside its name). Mark read: the mark's, Everything's or the tabs' right-click |
| The Agents pane, then the agents' heads in the rail | Settings → Agents (New agent, the primary, each agent's face, Edit, Open). A project's Runs on |
| The drawn heads (objects in materials, collections of your own, Settings → Agents' Looks and "Heads look at the pointer") | An agent's AI's icon, or an emoji wearing it. `src/avatars` is no longer drawn for an agent; onboarding's welcome still shows its objects |
| The to-do list behind a button in the feed's header | Tasks, a tab of the panel |
| Controllers, a sub-tab of Source, then a tab of the panel | Gone (11-20): a standing decision is a rule (`rules_read`, `rule_add`), and an agent's MCP servers and skills are its own (the agent editor) |
| The chat's pictures in a black full-window viewer | The still view an item has, where an item opens |
| Library, Publish, Fingerprint, Settings | Four doors at the rail's foot: Libraries, Publish, Connections (the plugins), Settings. Fingerprint: from Settings |
| The Library's column of libraries and pages (Search, Review links, Storage, People) | Libraries: one list of places and what each is for; Review links in Publish; Storage, Sharing in Settings |
| New chat (`#/new`) with its pick of AI and model, and of project | A new agent: the same page, in the chat's place, on the project's AI, in the project the header names. `#/new/<project>` opens it in a project |
| The feed's composer, messages in the feed, the agent's bubble, the chat panel beside a feed | Gone: the chat is beside the feed. What an agent posted in a reply is a card of its own |
| A voice note in the feed's composer | The chat's box: heard on this computer, sent as its words, played back in the chat over its waveform |
| A session outside raea, as a bubble in the feed | A dashed slot in the rail; pressed, it opens here as a chat (where it came from: the icon on the chat's line) |
| A plugin's panel beside a feed | It takes the panel's body, from the feed's header |
| Search and filter in the feed's header | The panel's bar under its tabs, always there, as every tab's search is |
| The feed's rail of dots down its left and the scrubber of days down its right | A divider for each day, its name on a pill that holds at the top |
| The mark pickers' Emoji and Icon (the font's emoji, Solar icons) | raea's 3D emoji alone |
| Getting started, in the sidebar | At the panel's foot |

## What the views lost

- **Every item's header:** the type's icon, the agent's mark (its name is in the title's tooltip), the rule under it, "of N" beside the version, and Player | Compare as a pair of words (one key that compares with the version before).
- **A film:** the second row under the picture and its second clock (the timeline is the transport: play first in its bar, the loudness and the film's menu last), the RGB histogram and "what this version answers".
- **The timeline's bar:** every tool that can't act now (undo and redo come with something to take back; Split with a clip under the playhead, a clip's other tools once one is picked). Media, text, captions, a voice, a marker, text styles and effects are one Add menu; magnet, snapping and linkage another. The bar fits one row at 900 px, where it wrapped.
- **The timeline's track heads:** lock and hide until the pointer is on the head (or they're on); the main track's name where its cover says it.
- **A sound, a scene:** the same second row. A sound: the line of help under its spectrogram, and its in-stage tracks while the timeline shows (folded behind "Edit the notes, sounds and lines").
- **A game:** a failed start's whole error over the stage ("This game couldn't start" and its short form; the whole in its tooltip).
- **Stills:** the zoom in and zoom out buttons (the wheel, + and −; Fit stays).
- **A storyboard, a test:** the footer row that repeated what is above it.
- **Source:** the project's name over it (the panel says it), its Files and Controllers sub-tabs, Add files as a labelled button (an icon; a drop anywhere still adds), the whole list before anything is typed (the newest few now), filters for groups the project hasn't got, the corner chips that repeated the group ("feed", "component", "artifact").
- **The timeline's zoom:** its − and + under the heads (Fit stays; Cmd/Ctrl and + or −, the wheel or a pinch, and the zoom bar's ends zoom), as a still's went.
- **A sound's A/B:** "Tab switches at the same moment" beside the switch (its tooltip now).
- **A storyboard (board):** its file's name over the title (the title's tooltip) and "the gate is open, so it can render" after Approved (Approved's tooltip).
- **A test:** "Runs with this result" when this run is the only one.
- **The notes rail:** the paragraph on what notes and edits are, when there are none ("No notes yet"; what an edit is stays in the Edit key's tooltip).
- **A file (a picture, a film, a sound, code, a model) and a composition or component's notes:** "Kind" (the view and the name say it), "Light copies" (a cache: Settings › Light copies), and the paragraph on what a file's notes are (the box's placeholder says how to write one: "Write a note (click a part to pin it)").
- **The timeline's bar with no changes:** "No changes" and "No manifest: captions can't move" (the dot stays, its tooltip says both).
- **A file's view, again (on real files, `e2e/file-views.spec.ts`):** the project's name and the folder beside the file's name (its path is the name's tooltip), the notes' "Notes" heading and the empty section before there is one, the "Add note" row (Enter adds, as in the chat; the send key sits in the box), a model's skeleton and empty groups in its parts (a rigged body listed sixty bones over its one mesh; the rows were buttons that did nothing; one part, no list), "Live" and "Opening…" under a model, and that bar when nothing is left in it.
- **The timeline's ruler:** every tick as mm:ss:ff (00:01:00 read as a minute): m:ss on whole seconds, the frame between (15f), as an editor's. The playhead's time keeps the whole timecode.
- **The notes rail with none:** "No notes yet" (the box under it is where one goes).
- **A sound's A/B:** "A ·" and "B ·" before each version (v1 | v2).
- **A test:** "Debugging" over a failed check's frame, part and log, and "Result" over the chart.
- **A new chat:** the line under "What should we make?" that said what the box's placeholder says.
- **The notes rail's head, with notes alone:** "Notes" beside a collapse arrow; the header's notes button (lit, N) says both. The head comes back when there are Layers or Controls to pick between.
- **A lone question's number:** the "1" before it (a form of several still counts them).
- **What an agent outside raea posts, as it comes:** a stack of up to three cards, each "X posted in p-reel" with an Open button, at the bottom right (on the note box and the timeline's end). Now one quiet card at the top, the newest post, "Claude Code · raea reel · 4 more in the feed"; a press on it opens it.
- **The film editor's resting tool:** the timeline's lit Select arrow beside the Blade (the Blade alone now, lit while it cuts; pressed again or V, it's back to selecting). The floating bar's Pointer beside a lone Comment stays: Shane 11-10, "a lone Comment at the bottom read oddly" (smoke's tools test holds it).
- **A film's scene tags:** "Scene 3", "Scene 5" over every film clip, the names its cuts get when read off it (sdk/timeline read.ts), which its frames and its place already say. A clip someone names (double-click) shows its name.
- **A board, approved:** a bar under it that held only "✓ Approved", which the header's green check says.
- **The notes rail's hide arrow:** the header's lit notes button (and N) hides it.
- **The composer's "/" button:** it only typed "/", which opens the agent's commands when typed.
- **A clip named as its track:** a sound's stems said "bass" in the head and again on the clip.
- **Second pass on the film (11-16):** the Magnet menu and the film's ⋯ beside it are one ⋯ (snapping and linkage, then To CapCut and Show in Finder); the time reads the playhead alone (the ruler ends at the length, the tooltip says it); Share is its icon (Export keeps its word); Compare is a row in the version menu, its icon on the version's button while on; Outlines left the floating tools (they show while Select is on, and the Layers tab keeps them on; its O was the timeline's mark Out).
- **Third pass, every other view (11-16):** a composition's editor (Source): its timeline's zoom out, zoom slider and zoom in (Fit stays; = and −, Cmd/Ctrl-scroll and a pinch zoom), Undo and Redo and the bin dimmed when they can't act (they come with something to take back, the bin with a clip picked), "Scene 3 0:02" on every clip, the transport's back-5 and forward-5 buttons (← and →), the total after the time. A sound: "0:00 … 0:40" under its waveform (the ruler under it says both), and a lone clip's label when it is the item's title. A still: the standing "100%" (it shows while zoomed). A file: the total after its time (Length is in its facts). A scene's board: "prop" and "model" beside each part's name (the picture says what it is).
- **The judged-by menu over the feed:** gone from the panel (Shane 11-15: "that's a project setting"): a project's fingerprint is picked in Edit project and New project (`fingerprint/FingerprintField.tsx`), which say what judges it now and why; keeping one with the workspace is the Fingerprint page's.

Every item view was gone through in raea's window on 11-15 (`e2e/zz-views.spec.ts`, a probe kept out of git: watch, a tall watch, a still, a still compared, a storyboard of stills, a sound, a sound with tracks, a game, a doc, a test, an artifact, an ask, a scene, a board, the notes rail, the feed, Source, and with the host's answers stood in: a composition, and a project's picture, film, sound, code and model). What stayed, on purpose (and on the second pass, the same day): Source's chips when there is one kind (All shows the newest few, a kind shows every one, a subproject's too), the timeline's Fit (it fits the film, and fits back), a game's key hints, Export in a film's header (Shane 11-12: "put export at the top"; it names the range marked), the track's view picker beside the poster (frames, scenes and the rest), the collapse key beside Play, a game's key hints under its stage (they are its controls), the stills' tools (each acts), an ask's "suggested" on its answers.

## What each view keeps, and why (11-16)

Every view, gone through on fresh captures in raea's window (`zz-views`, 24 captures: every item kind, the notes rail, the feed, Source, a composition and a project's five kinds of file) and on real posted items (`item-views-real`), in three passes. Every control left does something the view can't do without, or Shane asked for it:

**Shared by every item**

- **Header:** Back (Esc); the title (its tooltip has the agent and what it's about); a version picker only when there are versions, with Compare in it; the status glyph (its word in the tooltip); the notes button only when the item takes notes (lit while open, a count when shut); Share as its icon; a film's Export, the one worded button (Shane 11-12: "put export at the top", it names the range marked).
- **Floating tools:** Pointer and Comment (Shane 11-10: "a lone Comment at the bottom read oddly", so the Pointer stays beside it); Select only where the work has parts to pick (their outlines show while it's on); a view's own tools (below).
- **Notes rail:** its tabs only when there are Layers or Controls; the anchor chip (what the note pins to, with ✕ to let go); Edit | Note only when an agent takes the item's edits; attach; send. Layers' foot keeps one key: outlines kept on (the only way to keep them on now the floating button went).

**Each kind**

- **A film:** the stage; the timeline is its transport. Bar: Play (Space); the collapse key (Shane 11-14: the edge alone was the confusing way); the Blade (B); Undo/Redo once there's something to undo; a clip's tools with a clip under the playhead or picked; Add (one menu); the playhead's time; Send N edits only with edits unsent; loudness; one ⋯ (snapping, linkage, the film's file). Tracks: the poster and the view picker; Fit; a clip's name only when someone named it.
- **A still:** the picture; tools: select, move, fit; compare's divider and its v1/v2 corners only while comparing; the zoom only while zoomed.
- **A storyboard of stills:** the frames, each numbered (shots are talked about by number: "shot 4 and 5"), a note under the one it's on.
- **A sound:** the waveform (a click seeks), the spectrogram (a drag marks a part for a note: FP11c), A/B between two versions (Tab), and the timeline as its transport, as a film's; with tracks, "Edit the notes, sounds and lines" folded.
- **A game:** the stage; restart, pause, step, the clock, its key hints (they are its controls), Record a play to edit.
- **A document:** its words, and the cards it embeds (each opens its item).
- **A test:** "5 of 6 checks passed", a failed check open with its frame, part and log; the measured bars.
- **An artifact:** the agent's page, as it made it.
- **An ask:** the question, its choices ("raea's guess" on the poster's pick), your own words, Send; a number only when there are several questions.
- **A board:** the table; a note box and Approve until approved.
- **A scene:** its parts as pictures, each opening to its own view.

**Outside an item**

- **A composition (Source):** the header (Back, the name, its version, pin); the stage; Live (the bolt) where the engine can draw it; the bar: play, volume and the time, Undo/Redo once there's something to undo, Split, Delete with a clip picked, Fit, the state dot (its words in the tooltip), Discard once edited, Done; the panel's three tabs.
- **A file:** the file, its facts (size, length, on disk), a note box, and a play bar (play, scrub, the time, volume) for a film or a sound.
- **The feed's card:** title, version, status, age, the item's menu (…), who made it and what it's on.

### A chat that never held still (11-16)

After a turn, a chat long enough to scroll kept its last turn moving by a ten-thousandth of a pixel every frame, for good: smoke 30 and 37 failed "moving" in full runs and passed alone. use-stick-to-bottom's spring keeps the part of a step that hasn't moved the scroller yet; raea's window gives every offset back to a hundredth each frame, but the page's scrollTop read a write back unrounded, so the spring threw its steps away and the frame put 1074.99 back under its 1075, every frame. Fixed in raea's DOM layer (b0cd52fd85: a written offset reads back to a hundredth, as Chrome snaps one to its pixels at once): the transcript arrives in about a second and holds still. Smoke then ran 68 of 71 in one full run (3 skipped, none failed, no reruns).

## Verified in raea's window (11-15)

The port was run through the specs that cover it, in raea's own window (`blitz/pw-run.mjs`): smoke 64 of 71 (3 skipped), views 16 of 16, marks 1 of 1 (with raea's Blitz fix for a subtree shown after `display: none`: a note posted with the rail closed opened on an empty row, main too), timeline-nav 11 of 17 (17 of 17 later the same day: below). Fixed on the way: the sample sessions kept for the window's e2e build (`__RAEA_SAMPLE_SESSIONS__`), the stage's dock and pin overlays as boxes (the window measured `display: contents` ones as 0x0), Fit restoring a zoom's scroll after layout, and the runner's `unroute`, `toHaveCSS`, `toHaveAccessibleName`, `toPass`, frame attributes, a file-level `test.skip`, and answers keyed to the window that asked (a reload sent them to the old one).

Gone through again later on 11-15, the rest of what failed there:

- **The timeline's tracks and heads went round for good.** They were kept in step both ways (the tracks moved the heads, the heads the tracks), and a scroll event in raea's window carries the offset the host had at its commit, older than one written since: after a quick drag of the tracks' thumb each put the other back a step, every frame, cycling through five offsets and never stopping (timeline-nav N1, logged event by event). The heads follow the tracks now, one way; a head that takes the focus moves both itself, as raea's window scrolls nothing for a focus (N1's Tab test). raea's DOM layer no longer takes an older offset over a newer one the page wrote (raea 6d8a15ac55, sdk/ui scroll.test.tsx).
- **A picture attached to a note showed nowhere.** raea's window loads an `<img>` itself, and its loader looked for `/host/*` among the page's files: a note's picture and a library's posters on Publish drew empty boxes. They are read through fetch now (`preview/HostImg.tsx`, as the other host pictures were); raea's loader now takes the page's own `/host/*` from its host too (page-net, lane host-loads).
- **Enter while a file was still going up did nothing**, with no sign it was pressed (the window writes a file slower than a browser posts one, so smoke 12 hit it every time). The composer and a pin's box now hold the send and send it once the files are in (`useSendWhenAttached`); the key shows a spinner meanwhile, and a file that failed leaves the note unsent for the person to see.
- **Tests that measured an item while it grew open.** The item grows out of its card over more frames in raea's window, so a box read at once was mid-way (the tracks 7 to 15 px off, a clip 3 px, the collapse key 455 px after a reload): `e2e/settle.ts` waits for it to hold still (timeline-nav, timeline).
- **A note sent to an agent showed nowhere you could see** (Shane 11-15: "make sure notes when sent to the agent appear on the chat ui or any message pending but sent appears immediately so we always know that its just waiting or whatnot ... or i can immediately interrupt and send"). A note goes to the session that made its item, which was rarely the chat beside the feed, and showed there as the whole prompt (item ids, feed_post). Now: the chat beside the feed is the session a note, a sitting's edits or a feed message went to (`chat/fromItem.ts` sentTo, `shell2/Shell.tsx`); the note shows as the person's words under "Note on (the item) at (its moment)", sending, delivered, or waiting with Send now and Take back while the agent is on a turn; the note in the item's rail says "Waiting · Send now" too (`TaskBadge`); and one sent after a stopped message is a turn of its own (`acp/transcript.ts`). `e2e/note-queue.spec.ts`, in raea's window.
- **The composition's Send and the scrubber.** The window's e2e build keeps the sample's agents, so the composition Send test takes the browser's path (the item's agent put on Kimi); an init script of `localStorage` threw before raea's page had one and the page exited (scrubber, that test): the runner queues them for `blitz/e2e.ts`, which runs them once the page's globals are in and before the app.
- **The runner**, `blitz/pw.mjs`: `page.on("console")`, `setInputFiles` (raea's File, handed to the input's change), `force` on a click or a hover (it skips the enabled check, still waits for the element to hold still), `position` on a hover, `locator.frameLocator`, a frame element's `textContent`, routes matched on the whole URL as Playwright's are (`**/host/attach?*` matched nothing: the query was cut off first), a proxy in front of the test's host, so a test that routes a picture's bytes gets them where the window loads it, and a screenshot's folder made when it isn't there.

A computed colour from a `var()` read black (smoke 67): in the window's React DOM mode `getComputedStyle` was the DOM layer's own cascade. It asks the host for colours and custom properties now (raea lane computed-colour, sdk/ui dom.test.tsx), and smoke 67 passes there.

A file's views on real files through the real host (`e2e/file-views.spec.ts`: the project made in the runner's raea.root, a film, a sound, a picture, code and a rigged model put in it): each opens from its address with nothing stood in, the film plays from its file, the sound's peaks come off it, the model draws live, and a note on the picture is still there after a reload. A game's error said "Can't find variable:" and stopped: its second line (the variable's name) was cut off, because raea's window measured a box capped by `max-width` (and given no width of its own) at its words' unwrapped width, one line high, and the clamp's `overflow: hidden` hid the rest. The box has a width of its own now; the window's measuring is in Open.

### The installers and voice on a clean home (11-15)

PR #55's agents and voice, run on a home with nothing in it (HOME, TMPDIR and every cache a fresh folder, PATH only the system's), through the host's own `installOfficial` and `setupVoice`:

- **Claude Code**: its makers' script, 2.1.325 in 24 s; the bar from 0 to 347 MB of 347 (the manifest's size).
- **Kimi Code**: its makers' script, 2.5.3 in 14 to 23 s. Its bar sat at 0 MB: the script downloads into a bare `mktemp -d`, which on macOS ignores TMPDIR and makes it in the person's own temp folder. The new `tmp.*` folders there are watched now, against the tarball's size (a HEAD, as its script sizes it): 0 to 55 MB of 55.
- **Voice**: parakeet-mlx (uv and its Python, 650 MB) and its model (2.5 GB from Hugging Face), ready in 142 s. Installing went backwards on the bar (1,210 MB, then 691: uv deletes what it unpacked from); it keeps the most it has had now, as the model's download does.

### Every item view on real items (11-16)

`e2e/item-views-real.spec.ts` (run with `PW_FEED_KEEP=1`, which keeps what a spec posts in the run's own raea.root): a film, a sound, two stills, a doc, a model, a React page and a question posted by the real host from real files, as an agent outside raea posts with `raea show`, listed back from the project's folder and opened by each one's raea:// link. The film plays the host's copy with its timeline, the sound's track draws, the stills are framed at their own shape, the doc's words and the question's choices show, the model draws live as a scene, the React page is built and runs reading its own item, and a note on the film is still there after a reload. What it turned up, fixed: the stacked notices over the note box, the rail's head, two stills in a four-column board (half the grid empty), and a host race on a first launch, below.

- **A project made while its workspace was still being made.** `raea workspace init` writes `.raea/workspace` before its first commit, and `workspaceDir` waited for an init only while that file was missing, so a project asked for in the gap (the page's starter channels on a first launch) ran its `git add` and `git commit` beside the workspace's commit and failed: "cannot lock ref 'HEAD'" or "Another git process seems to be running", one run in two or three. Found with `GIT_TRACE` on the window's host: the project's add began 17 ms after the workspace's commit, whose hooks were still running. `workspaceDir` now waits for an init under way whatever is on disk.
- Two of the same kind, not seen to fail but closed with it: **Get Started's project** was made outside the workspace's turn (every other project is made in it), and the host's three **read-only `git status` calls** (a project's sync, the storage's files and LFS) took the index's lock to refresh it, which a commit beside them can't have; they pass `--no-optional-locks`, as editors' do.

### Third pass, and the volume in raea's window (11-16)

Every view's capture again (`zz-views` 24 of 24), then views 16, timeline-nav 17, timeline 57 (2 skipped), smoke 67 of 71 (3 skipped; 22, a project's backup, failed once in the full run and passed alone), chat-media 1, volume 6, and 1615 unit tests. The volume spec had never passed in raea's window: in it, the pointer leaves the speaker as it crosses into the popover (a portal) and enters nothing React counts as the speaker's, so the popover shut 150 ms later, under the pointer, in the app as well as the spec. `VolumeControl` now asks where the pointer is while it's open (over the speaker or the popover it stays), and the spec waits for a detail to finish growing from its card before it measures anything. `parts-edit` can't run in raea's window (it sets the viewport size, which the window can't).

## Open

- A sound with tracks had them twice (the in-stage tracks and the timeline under it): the in-stage ones now fold away while the timeline shows. Whether they should go altogether is Shane's call.
- The model under the feed's messages is still there (`feed/messages.ts`, `MessageKeeper`, `MessageThread`, `SessionBubble`): nothing draws a message in the feed, but `TaskRunner` (the timeline's edits to the agent) still runs on it.
- Agents archived from the old rail stay in Settings → Agents' Archived list; nothing archives an agent now.
- raea's feature docs (`docs/agents.feature` A8, `docs/organize.md`, `docs/feed.feature`) still describe the sidebar and the drawn heads.
- The 3D emoji library comes from `media.raea.io/emoji3d/v1/` (`index.json` lists them, with `"tints": true` where the eight hue tints are under `tint/a<N>/`) through the host (`host/emoji3d.ts`, cached in `~/.raea/cache/emoji3d/v1`); the app bundles four for offline and first runs. 21 were up on 11-15, 626 by the evening (540 with turnaround sheets, all with tints), the rest (about 2,500) coming from the emoji session. Each row's `front_box` in `index.json` fits it to its tile (`ui/emoji3dFit.ts`, which still holds the boxes measured before the index had them).
- An agent's look picker (Edit agent) still offers the font's whole emoji set, not the 3D library: Shane's call.
- raea's window (Blitz/Taffy) measures a shrink-to-fit box capped by `max-width`, with no width of its own, at its text's unwrapped width: one line high where the text wraps to two at the cap. With `overflow: hidden` (any `line-clamp`) the lines past the first are cut off; without it they spill. Worked around where it was seen (a game's error: `w-full max-w-md`); the fix belongs in raea's layout.
- The footage spec's drop test runs only in a browser (`page.evaluateHandle`); raea's window can't run it.
- A file's model view with no light copy shows the window's raw error ("No such file or directory (os error 2)") under the stage. (A sound's stage drew nothing in the stand-in probe, which stood in no peaks; on a real file the host reads them and they draw: file-views.)
