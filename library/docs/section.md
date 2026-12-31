---
title: Section
says: A part of a page under its own heading, with how many are in it.
icon: M4 5h10M4 10h16v9H4z
---
## Use it

```tsx
import { Section } from "@/components/raea/section";

<Section title="Waiting for you" count={waiting.length}>{list}</Section>
```

## Get it right

- Leave a section out while there's nothing in it, unless people would look for it. Then put an `Empty` in it.
- `count` is how many there are, not how many are shown.

## Check it

The headings by themselves tell what's on the page: a screen reader goes from one to the next.
