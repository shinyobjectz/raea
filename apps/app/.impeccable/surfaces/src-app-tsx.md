---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

# raea feed: feed and detail views

Scope: the whole raea feed shell (sidebar, buckets, feed, detail views). Mode: Operate. Build path: code-led (Operate surface).
Audience and job: one person directing several agents, reviewing their posted outputs and sending pinned feedback.
Pinned by Shane (10-24): a Linear and frame.io-like design system that maps to raea.io's look; remove distractions, use icons, colour only where it carries state, information or interaction; the palette may be wide but every hue is chosen deliberately.

## Direction contract

THESIS: The work is the only bright thing on screen. Chrome is black, white ink at four strengths and hairlines, as on raea.io; every hue on screen answers a question (what state is this in, who said this, did it pass, what can I press). Refuses the category default of colour-coded type badges, gradient cards and thumbnail walls with hover playback.

OWN-WORLD: Near-black layers (sidebar 0.115, feed 0.135, raised 0.17 oklch), pure-black media stage, 1px white hairlines at 8-12%, Geist 13px UI with Geist Mono for timecode, counts and ids, Solar linear icons at 16px. Colour roles: periwinkle accent (the site's spectral first stop) for selection, focus, playhead and primary action; five status hues in Linear-style status glyphs; pass green and fail red for tests; eight equal-lightness agent hues for authorship dots and note pins only.

STORY: The person scans one newest-first feed, sees each item's type by icon and state by status glyph, opens an item into its reviewing tool, drops a note pinned to a moment or a place, and goes back without losing their place.

FIRST VIEWPORT: Left: 240px sidebar (projects > feeds and agents, live agents marked; Buckets below a hairline). Centre: the feed, a single 720px column of static cards, a sticky header with the feed name and status filter. Detail opens in place of the feed with a back control top left, the media stage filling the width, the toolbar under it, comments in a 320px right rail.

FORM: Linear-style list discipline fused with frame.io's review stage; pinned by the user, no roll. seed: none (unavailable)

SIGNATURE: the card opens into its detail view by a shared-element transition (the card's poster grows into the stage), and J/K, Enter and Esc drive the feed by keyboard.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
