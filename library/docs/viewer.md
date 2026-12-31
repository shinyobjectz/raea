---
title: Viewer
says: One of a few things up close, with the others on either side.
icon: M7 4h10v16H7zM3.5 9v6M20.5 9v6
---
## Use it

```tsx
import { Button } from "@/components/raea/button";
import { Viewer } from "@/components/raea/viewer";

{open && (
  <Viewer
    label={cut.name}
    items={cuts}
    value={cut}
    onChange={setCut}
    onClose={() => setOpen(false)}
    media={(x) => <video src={x.video} controls autoPlay />}
    foot={<Button kind="main">Approve</Button>}
  >
    <h2>{cut.name}</h2>
  </Viewer>
)}
```

`media` is the thing itself. `children` is what's known of it, and `aside` a third column, as what people said.

## Get it right

- Give it the same items, in the same order, as the list it was opened from.
- Load the picture or the video of the one that is open, not of all of them.

## Check it

The arrow keys go through them and stop at the ends. In a line where something is typed they only move the cursor. At 390 pixels the words are under the picture.
