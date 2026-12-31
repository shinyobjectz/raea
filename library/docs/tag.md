---
title: Tag
says: A word or two on a colour of its own, for how something stands.
icon: M4 4h8l8 8-8 8-8-8zM8.5 8.5h.01
---
## Use it

```tsx
import { Tag, Tags } from "@/components/raea/tag";

<Tag tone="you">To review</Tag>
<Tags items={[{ id: "a", label: "Price", tone: 0 }, { id: "b", label: "9:16", tone: 1 }]} most={3} />
```

The five words are how something stands: `bad` went wrong, `soon` is due, `you` waits for whoever is looking, `good` is done, and `calm` needs nothing. 0 to 5 are colours that tell one factor from another.

A `Tag` with an `onRemove` is held, and not a button. For something to press, use `onClick` alone.

## Get it right

- Never let the colour say it alone: the word does.
- Keep one colour for one factor wherever it's named. `tone(axes, name)` from `./arrange` gives the same one every time.

## Check it

Read it in grey: it still says how things stand.
