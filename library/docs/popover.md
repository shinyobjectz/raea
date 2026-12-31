---
title: Popover
says: What opens under a button, and closes with a press beside it.
icon: M4 4h9v4H4zM7 11h13v9H7z
---
## Use it

```tsx
import { Button } from "@/components/raea/button";
import { Popover } from "@/components/raea/popover";

<Popover button={(id) => <Button icon="share" popoverTarget={id}>Share</Button>}>
  <p>Anyone with the link can comment.</p>
</Popover>
```

It gives you the id its button has to name. The browser does the rest: opening, closing, Escape, and staying over everything.

## Get it right

- For a few things to look at or set. For a list of things to do, use a `Menu`; for something that must be answered, a `Dialog`.
- It has no width of its own. Give what's in it one.

## Check it

Open it near the right edge and near the bottom: it turns so that all of it's in sight.
