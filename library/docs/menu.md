---
title: Menu
says: What can be done to whatever was pressed, by a button or a right-click.
icon: M5 4h14v16H5zM8.5 8.5h7M8.5 12h7M8.5 15.5h4
---
## Use it

```tsx
import { IconButton } from "@/components/raea/button";
import { Menu, menu } from "@/components/raea/menu";

// once, at the end of the page
<Menu />

// from anything
const more = (e) =>
  menu(e, [
    [
      { label: "Rename", icon: "pencil", onPick: rename },
      canShare && { label: "Copy the link", icon: "copy", hint: "⌘C", onPick: copy },
    ],
    [{ label: "Delete", icon: "trash", danger: true, onPick: remove }],
  ]);
<IconButton icon="more" label="More" onClick={more} />
<div onContextMenu={more} />
```

## Get it right

- Give everything in a right-click menu a second way in: not everybody finds it, and a phone has none.
- What can't be done now is left out: a false entry is skipped. What can't be undone is `danger`, in the last group.

## Check it

Open it and use only the keyboard: the arrows go up and down, Enter picks and Escape closes.
