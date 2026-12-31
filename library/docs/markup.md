---
title: Markup
says: Drawing on a picture, with a line to say what it is about.
icon: M4 5h16v14H4zM8 14c2-5 3 2 5-2s2-1 3 0
---
## Use it

```tsx
import { Marks, Markup } from "@/components/raea/markup";

<div style={{ position: "relative" }}>
  <img src="/frame.jpg" alt="The frame at 0:04" />
  {drawing
    ? <Markup ratio={9 / 16} placeholder="Say what should change" onSend={save} />
    : <Marks ink={ink} />}
</div>
```

It covers whatever it is in, which has to be `position: relative`. `ink` is lines from point to point, each point `[x, y]` as a share of the picture from its top left corner, so it fits whatever size the picture is.

## Get it right

- Save `ink` with the words, and with the version and the moment it was drawn on.
- For a video, put it in a `Player`, which pauses and knows the ratio.
- Tell an agent the place in words too: "near the top right".

## Check it

Draw a box and send it: `onSend` gets the words and the lines, and `Marks` shows them in the same place at any size.
