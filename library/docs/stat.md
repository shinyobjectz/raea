---
title: Stat
says: A number with what it counts, in a sentence or on a card of its own.
icon: M4 19V9M10 19V5M16 19v-7M20 19H3
---
## Use it

```tsx
import { Stat, Stats } from "@/components/raea/stat";

<Stats>
  <Stat says="2.4M" label="views" icon="eye" tone="good" onOpen={open} />
  <Stat says="118" label="comments" icon="comments" />
</Stats>

<p>It reached <Stat says="2.4M" label="views" icon="eye" /> in a week.</p>
```

## Get it right

- Give `says` as people say it: "2.4M", not 2413877.
- `tone` is how it did against what's usual. Leave it out if you don't know that.
- Two to five on a line. More are a table.

## Check it

Without an `onOpen` it can't be pressed, and doesn't look as if it could.
