# Libraries: where your media lives, and what agents do with it

Shane, 11-15, on the Libraries home: "the right minimalist direction but still the happy flow makes no sense ... its
not just a content sink either, it helps us none to just put a project there, its already searchable in the right
panel, so this is purely for how i manage my cloud libraries and tell my agents how they work or where things go, as
well as 3rd party libraries like google drive and icloud". Earlier the same day: folders defined "and what they are for
with natural text" so agents and the feed can reference them; templates; "a system where i pick relationships";
"frame.io is really just a review platform".

Step 1 is built (11-15, `library/Libraries.tsx`), with the differences noted under it. It replaces the plan this file
held before (folders, templates, two verbs), which survives as steps 2 and 3.

## Why the old page confused

The Libraries home (`library/Home.tsx`, deleted 11-15) and the pages under it mixed five things, and only one of them is what Shane
says Libraries is for:

| On the page now | What it really is | Where it belongs |
|---|---|---|
| Out for review, Send for review | sharing a piece with people | Publish (decision below) |
| Library cards as picture mosaics, example libraries | a media gallery: the content sink | gone; a library shows where it lives and what it's for |
| Shared with you, Storage's projects, a project's library page | projects | Settings → Sharing; a project's storage in Edit project |
| Index (a separate page, from the footer) | the places raea reads: iCloud Drive, Photos, Google Drive, Dropbox-style folders, drives | **this is Libraries** |
| Search (Everything) | projects and libraries | the Libraries search covers libraries; projects are in Source |

The deepest knot: there are two lists of places. The Index's switches (`library/IndexPage.tsx`: Pictures, Desktop,
Downloads, Movies, iCloud Drive, Photos, drives plugged in, cloud folders, Google Drive files picked) and a library's
sources (`host/library/service.ts`: folder, volume, cloud, drive) both say "raea reads this place". A person can't tell
which to use, and agents get neither in their brief.

## What Libraries is

One list of places, each saying in a sentence what it is for. Three jobs:

1. **Connect** where media lives: raea Cloud (a team's own storage, the upsell), Google Drive, iCloud Drive, Photos,
   Dropbox-style folders, a folder or a drive.
2. **Tell agents** what each place is for and where things go, in plain words.
3. **Run the cloud**: who shares a cloud library, and what it uses of the plan.

Not on it: projects (Source has them), review links (Publish), pictures for their own sake (a library's files are a
search away, never the page's face).

## The happy flow

**First visit, nothing connected.** One line ("Where your media lives, and what your agents should do with it") and the
places to connect as tiles: raea Cloud, Google Drive, iCloud Drive, Photos, A folder or a drive. Nothing else.

**Connecting one** (Google Drive, say): its sign-in in the browser, the folders picked, back on the page as a card
that is already counting ("Indexing 340 of 1,200"). The card asks one question in place: **"What's it for?"**, with
three examples to tap or rewrite:

- "Client footage from Acme. Read only: never edit or move it."
- "Brand: logos, fonts, colours. Use these; never make a logo."
- "Finished work. Save each approved export here, in a folder per project."

That sentence is the point of the page: it turns storage into instructions.

**Every visit after.** Cards, each one line of where (its icon: cloud, Drive, iCloud, Photos, folder, drive), its name,
its sentence (or "Say what it's for" while it has none), and how it stands (indexed, indexing N of M, disconnected,
the drive unplugged). One setting over them: **Agents save finished work to** [a library, a folder], the rule agents
ask about most. Under them, **What agents read**: the exact text every agent gets about the libraries, so the person
sees what their words became. At the foot, raea Cloud's use against the plan.

**Opening a library.** Its sentence, editable where it is; its folders, each with its own optional sentence ("what
goes here"); who it's shared with (a cloud library) and Share; where it lives (its sources) folded away; folders an
agent asked to add, waiting for a yes, at the top. Its files are behind a search and the folders, never the first
thing shown.

**What agents get.** Every chat's opening context (`chat/useChat.ts`) carries a Libraries block, built from the cards:

```
Libraries in this workspace:
- Brand (raea Cloud): logos, fonts, colours. Use these; never make a logo.
  - logos/: final logos only, one folder per client
- Acme footage (Google Drive): client footage. Read only: never edit or move it.
- Finished work (raea Cloud): save each approved export here, in a folder per project.
Save finished work to: Finished work/<project>/
Search any of them with `raea library search`.
```

## Build order

1. **This branch, in the app.** One list: the Index's places and the libraries as cards; Add as one sheet with the
   places; a library's sentence and its folders' sentences; Agents save finished work to; What agents read; the block
   in every chat's context. Out of the page: review links, examples, mosaics, projects, the separate Index and Search
   pages (the Index's live count moves onto the cards). The sentences are kept in the workspace's `.raea/workspace`,
   keyed by library or place, so they work on this computer at once.

   **As built:** rows, not cards; Add is a popover, and with nothing on the page is that list. The sentences and the
   Save-to place are in the app's settings on this computer (`libraryNotes`, `saveTo`, keyed `ix:<root>` or `lib:<id>`), not
   yet `.raea/workspace`. Folders' own sentences and the "Opening a library" page are not done: a raea library still
   opens its old page (`HostLibraryView.tsx`). Every chat gets the block (`library/brief.ts`, read fresh as it opens).
   Review links are Publish's second tab (`#/publish/links`), and the rail's reviewers' dot moved to Publish. Shared
   with you is in Settings → Sharing. Old `#/library/<page>` links land on the new homes.
2. **raea-api** (a migration and a deploy, Shane's go): the sentences stored with a cloud library, so a teammate's
   agents read the same words; `raea library list` prints them for agents with a shell.
3. **Templates and relationships** (the earlier plan): save a library's folders and sentences as a template; "feeds"
   and "moves on approval" between folders, where approving a review link moves a draft to Finished work.

## Decisions

- Review links leave Libraries for Publish, as everything that leaves raea (posts to networks, links to people); a
  piece is shared from where it's found (an item's Share, a cloud library file's). Send for review is gone (Shane: "just
  find it in my assets or my libraries and then share it. i dont need a button in the top right"). A project's raw
  assets have no Share yet.
- A sentence guides agents (a hint), it doesn't block them (a rule). Read only can become a rule once agents write
  through raea's own tools.
- One Save-to place per workspace to start; a project can name its own later.
