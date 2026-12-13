---
title: "raea/hug-text"
summary: "Text in a box that hugs each line, as TikTok draws its text, and emoji drawn in colour on any machine."
order: 45
sources: ["sdk/raea/src/hug-text.tsx"]
---

Text in a box that hugs each line, as TikTok draws its text: every line on its own fill as wide as its words, one shape round them all, its outer corners rounded and, where a wider line meets a narrower one, the corner curved in. The lines are given, so where each breaks is yours. Emoji in it are drawn in colour on any machine (`EmojiText`, which captions can use too).

<!-- generated:begin by tools/manual-ref/sdk.ts from the SDK's exports and doc comments; edit outside this block -->

```ts
import { EMOJI_FONTS, EmojiText, hugPath, HugText } from "raea/hug-text"
```

`raea/hug-text` exports 2 components, 1 function, 1 value, 1 type. Source: [sdk/raea/src/hug-text.tsx](https://github.com/shinyobjectz/raea/blob/main/sdk/raea/src/hug-text.tsx).

## Components

### `EmojiText`

text with each run of emoji in the colour emoji faces (EMOJI_FONTS), the rest in the text's own font

| Prop | Type | What it does |
| --- | --- | --- |
| `text` (required) | `string` | the text, emoji and all |

### `HugText`

| Prop | Type | What it does |
| --- | --- | --- |
| `lines` (required) | `string[]` | the lines, top to bottom |
| `fill` | `string` | the box's colour |
| `color` | `string` | the text's colour |
| `radius` | `number` | how round the corners are, in px (clamped where two lines' widths differ by less) |
| `padX` | `number` | room each side of a line's words, in px |
| `padY` | `number` | room above and below a line's words, in px |
| `align` | `"center" \| "left" \| "right"` | where the lines sit against each other |
| `className` | `string` | classes for the text (its font, size, weight): the box is sized from them |
| `style` | `CSSProperties` | the wrapper's own style, merged over its layout |

## Functions

### `hugPath`

one outline round boxes stacked top to bottom: clockwise, its convex corners rounded by r and its concave ones
filleted by r, each corner's r no more than half the step it turns on or half a line's height

```ts
function hugPath(boxes: Box[], r: number): string
```

## Values

### `EMOJI_FONTS`

the colour emoji faces, Apple's on a Mac and Noto's on Linux (the farm), named ahead of any text face: a text face
with its own outline of an emoji (DejaVu Sans has 😩) would otherwise draw it in one colour

## Types

### `HugTextProps`

The props of [`HugText`](#hugtext), tabled there.

<!-- generated:end -->
