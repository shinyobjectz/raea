# Product

<!-- impeccable:product-schema 1 -->

> Inferred, not interviewed: written unattended from the raea docs walkthrough (Claude Doc KzP9uzwvZHbQsrvBpjCNES, part J, rev 60, 10-24) and Shane's standing direction for the app. Confirm or correct any line.

## Platform

web

## Stack

Vite + React 19 + TypeScript + Tailwind 4 + radix + Motion, pnpm, oxlint: the same stack as raea's site (apps/site). This app is a design prototype; raea feed runs on the Blitz page inside Bevy (raea docs/feed.feature).

## Users

One person (a builder or creator, Shane first) directing several AI agents that make video, motion graphics, 3D and games with raea. They sit at a desktop for long sessions, reviewing what agents post, leaving notes, and answering agents' asks.

## Product Purpose

raea feed is raea's desktop app: the place where agents' outputs arrive and the person reviews them. Success is that the person sees what every agent made, judges it quickly with the right tool for its type, and sends precise feedback (a note pinned to a moment or a place) without leaving the feed.

## Positioning

The feed is typed by how a person interacts with an output (watch, look, listen, play, read, test, artifact), and every detail view is an opinionated reviewing tool for that type, built on raea's own renders, so a note can name the exact part of a frame it is about.

## Operating Context

- The feed is global: no workspace folder is opened. Projects own feeds and agents; buckets (asset stores) are global and linked by projects, never copied.
- Agents connect over ACP and post only into their own project's feeds; their identity comes from the connection.
- Items move through a fixed status list: planned, making, posted, seen, done.
- Retries are versions of an item, not new items; a redo is a note answered by a new version.

## Capabilities and Constraints

- Cards in the feed are static: nothing plays in the feed. Items open into a detail view inside the feed.
- Detail views are built from blocks with opinions (player, timeline, toolbar, comments) arranged by templates the agent picks.
- Undecided (see OPEN.md): bucket storage mapping, custom card registration, template format, test framework shape, data-viz library, picking for 2D.

## Brand Commitments

- Name: raea (lowercase); in public it is the raea app, and the site is about the engine, not the app. "raea feed" is the developers' name for it (repo raea-feed, raea docs/feed.feature). The old app's name is retired.
- Real media only: raea renders and stills, stock footage. No generated images or video.

## Evidence on Hand

- Video: apps/site/public/media/raea-reel-loop.mp4 (raea reel), pong.mp4 (a raea game).
- Stills: rome-strip-00..11 (a 12-shot storyboard), ides-of-march, heros-journey, rome-take, cat-music.
- Audio: engine/media/fixtures/music-bed.m4a, take-voice.m4a.
- All feed items, agents and notes in this prototype are mock data.

## Product Principles

1. The work leads; chrome recedes.
2. One way to do each thing: one toolbar, one comment system, everywhere.
3. A note always knows what it is about: a time, a place, a named part.
4. Agents propose, the person decides: agents fill slots and pick templates; people author cards.
