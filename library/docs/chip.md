---
title: Chip
says: One of a few things that can each be on or off, or one that is held and can be taken off.
icon: M3 8.5h8v7H3zM14 8.5h7v7h-7z
---
## Use it

```tsx
import { Chip } from "@/components/raea/chip";

<Chip value={wide} onChange={setWide}>16:9</Chip>
<Chip icon="user" onRemove={() => leave("Maya")} words={{ remove: "Take Maya off" }}>Maya</Chip>
```

With an `onRemove` it's something held, and not a button. With neither `value` nor `onRemove` it's a button like any other, such as one that opens a menu.

## Get it right

- Use chips where several can be on at once. Where only one can be, use a `Segment`.
- Give `words.remove` the name of what goes, since a screen reader reads a list of them one after another.

## Check it

Press it: `onChange` gets the other value, and it only changes once you give that back as `value`.
