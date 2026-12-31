---
title: Bars
says: How far each of a few goes, as lines to compare.
icon: M4 5v14M4 7h12M4 12h16M4 17h7
---
## Use it

```tsx
import { Bars, Meter } from "@/components/raea/bars";

<Bars
  items={[
    { id: "a", label: "Price first", value: 4.1, says: "4.1%" },
    { id: "b", label: "Taste first", value: 2.6, says: "2.6%", dim: true },
  ]}
  onOpen={open}
/>
<Meter parts={[{ value: 8, tone: "good" }, { value: 3, tone: "soon" }]} full={16} label="8 of 16 approved" />
```

`Bars` go by the longest, unless `full` says what a full line is. `Meter` is one line of several parts. `--columns` sets the three columns of `Bars`.

## Get it right

- Put the longest first, unless they have an order of their own, as days do.
- They all begin at nothing. Don't take off the beginning to make a small difference look large.
- `dim` is for what counts for less. Say why in `note`.

## Check it

The numbers line up on the right, and at 320 pixels a long name wraps and nothing sticks out.
