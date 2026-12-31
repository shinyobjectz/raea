---
title: Segment
says: A choice between two or three things, one of which is so.
icon: M3 8h18v8H3zM12 8v8
---
## Use it

```tsx
import { Segment } from "@/components/raea/segment";

<Segment
  label="What to show"
  items={[
    { id: "open", label: "To review", count: 8 },
    { id: "done", label: "Approved", icon: "check" },
  ]}
  value={shown}
  onChange={setShown}
/>
```

## Get it right

- Two or three things with short names. For more, use a `Field` with a `<select>` in it.
- One is always so. If none may be, use chips.

## Check it

Press the other one: the raised key slides over to it. With reduced motion turned on it jumps.
