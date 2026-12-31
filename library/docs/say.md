---
title: Say
says: A line to say something in, with what sends it.
icon: M4 7h16v10H4zM8 12h5M17 14v-4M15.5 11.5L17 10l1.5 1.5
---
## Use it

```tsx
import { Face } from "@/components/raea/face";
import { Say } from "@/components/raea/say";

<Say
  label="Reply"
  placeholder="Reply to Maya"
  lead={<Face photo={me.photo} />}
  onSend={async (text) => (await save(text)).ok}
/>
```

## Get it right

- Return something true from `onSend` once it was saved. Until then the words stay, so nobody loses what they wrote.
- `start` is what it begins with, as for changing something that was said. What's being typed is the line's own: `onText` hears it.
- Enter sends it. For something longer than a line, use an `Input` with `rows`.

## Check it

Let the saving fail once: the words are still there. Let it work: the line is empty.
