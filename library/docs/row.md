---
title: Row
says: One thing in a list: a picture, its name, a word about it, and what can be done with it.
icon: M4 5h16v5H4zM4 14h16v5H4z
---
## Use it

```tsx
import { IconButton } from "@/components/raea/button";
import { Row, Rows } from "@/components/raea/row";
import { Thumb } from "@/components/raea/thumb";

<Rows>
  <Row lead={<Thumb src={cut.still} />} title="Summer cut" note="Added today" onOpen={open}>
    <IconButton icon="more" label="More for Summer cut" onClick={more} />
  </Row>
</Rows>
```

With `onOpen` the whole line is pressed, and what can be pressed in it still works by itself: a button, a link, an input or a switch. With `control` the line belongs to the one switch or input that is in it.

## Get it right

- `note` is the one thing that helps somebody choose. More than that belongs on the page it opens.
- It's read aloud as "Open" and its title. `words.open` says it another way, or in another language.

## Check it

Press the line, then the button on it: each does its own thing. Tab reaches both.
